const { DISCORD } = require('../config');
const { request } = require('../lib/httpClient');

const DISCORD_API_BASE = 'https://discord.com/api/v10';
const DISCORD_OAUTH_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
const USER_AGENT = 'MAS-VIP-Verifier (https://psychotrader.online, 1.0)';

function isOAuthConfigured() {
  return Boolean(
    DISCORD.clientId &&
    DISCORD.clientSecret &&
    DISCORD.redirectUri
  );
}

function isBotConfigured() {
  return Boolean(
    DISCORD.botToken &&
    DISCORD.guildId &&
    DISCORD.vipRoleId
  );
}

/**
 * Build the Discord OAuth2 authorization URL (scope: identify).
 * @param {string} state
 * @returns {string}
 */
function buildAuthorizeUrl(state) {
  if (!isOAuthConfigured()) {
    const err = new Error('Discord OAuth2 environment variables are incomplete');
    err.code = 'DISCORD_NOT_CONFIGURED';
    throw err;
  }

  const params = new URLSearchParams({
    client_id: DISCORD.clientId,
    response_type: 'code',
    redirect_uri: DISCORD.redirectUri,
    scope: 'identify',
    state,
    prompt: 'consent'
  });

  return `${DISCORD_OAUTH_AUTHORIZE_URL}?${params.toString()}`;
}

/**
 * Exchange OAuth2 authorization code for an access token.
 * @param {string} code
 * @returns {Promise<string>} Discord OAuth2 access_token
 */
async function exchangeCodeForToken(code) {
  if (!isOAuthConfigured()) {
    const err = new Error('Discord OAuth2 environment variables are incomplete');
    err.code = 'DISCORD_NOT_CONFIGURED';
    throw err;
  }

  const body = new URLSearchParams({
    client_id: DISCORD.clientId,
    client_secret: DISCORD.clientSecret,
    grant_type: 'authorization_code',
    code,
    redirect_uri: DISCORD.redirectUri
  }).toString();

  const res = await request(`${DISCORD_API_BASE}/oauth2/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      'User-Agent': USER_AGENT
    },
    body,
    timeoutMs: 12000
  });

  if (res.status !== 200 || !res.data || !res.data.access_token) {
    const err = new Error(`Discord token exchange failed (HTTP ${res.status})`);
    err.code = 'DISCORD_OAUTH_FAILED';
    throw err;
  }

  return res.data.access_token;
}

function buildAvatarUrl(user) {
  if (user.avatar) {
    const ext = user.avatar.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=128`;
  }
  try {
    const index = Number((BigInt(user.id) >> 22n) % 6n);
    return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
  } catch (_) {
    return 'https://cdn.discordapp.com/embed/avatars/0.png';
  }
}

/**
 * Fetch the authenticated Discord user profile via /users/@me.
 * @param {string} accessToken
 * @returns {Promise<{ id: string, username: string, global_name: string | null, avatar_url: string }>}
 */
async function fetchCurrentUser(accessToken) {
  const res = await request(`${DISCORD_API_BASE}/users/@me`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      'User-Agent': USER_AGENT
    },
    timeoutMs: 12000
  });

  if (res.status !== 200 || !res.data || !res.data.id) {
    const err = new Error(`Discord /users/@me failed (HTTP ${res.status})`);
    err.code = 'DISCORD_OAUTH_FAILED';
    throw err;
  }

  return {
    id: String(res.data.id),
    username: res.data.username || '',
    global_name: res.data.global_name || null,
    avatar_url: buildAvatarUrl(res.data)
  };
}

/**
 * Execute a guild member role mutation (PUT to add, DELETE to remove) against Discord REST API.
 * @param {'PUT' | 'DELETE'} method
 * @param {string} discordUserId
 * @param {string} reason
 * @returns {Promise<void>}
 */
async function mutateVipRole(method, discordUserId, reason) {
  if (!isBotConfigured()) {
    const err = new Error('Discord Bot environment variables (BOT_TOKEN, GUILD_ID, VIP_ROLE_ID) are incomplete');
    err.code = 'DISCORD_NOT_CONFIGURED';
    throw err;
  }

  const guildId = encodeURIComponent(DISCORD.guildId);
  const userId = encodeURIComponent(discordUserId);
  const roleId = encodeURIComponent(DISCORD.vipRoleId);
  const url = `${DISCORD_API_BASE}/guilds/${guildId}/members/${userId}/roles/${roleId}`;

  let res;
  try {
    res = await request(url, {
      method,
      headers: {
        Authorization: `Bot ${DISCORD.botToken}`,
        'User-Agent': USER_AGENT,
        'X-Audit-Log-Reason': encodeURIComponent(reason)
      },
      timeoutMs: 12000
    });
  } catch (networkErr) {
    const err = new Error(`Discord REST API network error: ${networkErr.message}`);
    err.code = 'DISCORD_UNAVAILABLE';
    throw err;
  }

  if (res.status === 204 || res.status === 200 || res.status === 201) {
    return;
  }

  const discordCode = res.data?.code;
  const discordMsg = res.data?.message || res.rawBody || '';

  if (discordCode === 10011) {
    const err = new Error(`Discord VIP role ${DISCORD.vipRoleId} was not found in guild ${DISCORD.guildId}`);
    err.code = 'DISCORD_ROLE_NOT_FOUND';
    throw err;
  }

  if (res.status === 404 || discordCode === 10007) {
    const err = new Error(`Discord user ${discordUserId} is not a member of guild ${DISCORD.guildId}`);
    err.code = 'DISCORD_NOT_IN_GUILD';
    throw err;
  }

  if (res.status === 403 || discordCode === 50013) {
    const err = new Error(`Discord bot missing permissions for role ${DISCORD.vipRoleId}: ${discordMsg}`);
    err.code = 'DISCORD_MISSING_PERMISSIONS';
    throw err;
  }

  if (res.status === 401) {
    const err = new Error('Discord bot token rejected (HTTP 401)');
    err.code = 'DISCORD_BOT_UNAUTHORIZED';
    throw err;
  }

  if (res.status === 429) {
    const retryAfterSec = Number(res.data?.retry_after || res.headers?.get?.('retry-after') || 2);
    const err = new Error(`Discord API rate limited (HTTP 429, retry_after=${retryAfterSec}s)`);
    err.code = 'DISCORD_RATE_LIMITED';
    err.retryAfterMs = Math.max(500, Math.ceil(retryAfterSec * 1000));
    throw err;
  }

  const err = new Error(`Discord API error (HTTP ${res.status}): ${discordMsg}`);
  err.code = 'DISCORD_UNAVAILABLE';
  throw err;
}

/**
 * Assign the configured MAS VIP role to a Discord user in the configured guild.
 * @param {string} discordUserId
 * @param {string} [reason]
 * @returns {Promise<void>}
 */
async function assignVipRole(discordUserId, reason = 'Valetax VIP verification') {
  return mutateVipRole('PUT', discordUserId, reason);
}

/**
 * Revoke the configured MAS VIP role from a Discord user in the configured guild.
 * @param {string} discordUserId
 * @param {string} [reason]
 * @returns {Promise<void>}
 */
async function revokeVipRole(discordUserId, reason = 'Valetax account inactive >= 14 days') {
  return mutateVipRole('DELETE', discordUserId, reason);
}

module.exports = {
  isOAuthConfigured,
  isBotConfigured,
  buildAuthorizeUrl,
  exchangeCodeForToken,
  fetchCurrentUser,
  assignVipRole,
  revokeVipRole
};
