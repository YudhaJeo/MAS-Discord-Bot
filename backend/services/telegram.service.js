const { TELEGRAM } = require('../config');
const { request } = require('../lib/httpClient');

const TELEGRAM_API_BASE = 'https://api.telegram.org';

function isConfigured() {
  return Boolean(TELEGRAM.botToken && TELEGRAM.vipChatId);
}

/**
 * Create a single-use invite link for the private VIP Telegram group.
 * @param {string} [discordUserId]
 * @returns {Promise<string>}
 */
async function createSingleUseInviteLink(discordUserId) {
  if (!isConfigured()) {
    const err = new Error('Telegram Bot environment variables (TELEGRAM_BOT_API_TOKEN, TELEGRAM_VIP_CHAT_ID) are incomplete');
    err.code = 'TELEGRAM_NOT_CONFIGURED';
    throw err;
  }

  const url = `${TELEGRAM_API_BASE}/bot${TELEGRAM.botToken}/createChatInviteLink`;
  const payload = {
    chat_id: TELEGRAM.vipChatId,
    member_limit: 1,
    creates_join_request: false
  };
  if (discordUserId) {
    payload.name = `VIP-${String(discordUserId)}`.slice(0, 32);
  }

  let res;
  try {
    res = await request(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify(payload),
      timeoutMs: 12000
    });
  } catch (networkErr) {
    const err = new Error(`Telegram Bot API network error: ${networkErr.message}`);
    err.code = 'TELEGRAM_UNAVAILABLE';
    throw err;
  }

  if (res.status === 200 && res.data?.ok === true && res.data?.result?.invite_link) {
    return res.data.result.invite_link;
  }

  const tgDesc = res.data?.description || res.rawBody || `HTTP ${res.status}`;
  const err = new Error(`Telegram createChatInviteLink failed: ${tgDesc}`);
  err.code = 'TELEGRAM_API_ERROR';
  throw err;
}

module.exports = {
  isConfigured,
  createSingleUseInviteLink
};
