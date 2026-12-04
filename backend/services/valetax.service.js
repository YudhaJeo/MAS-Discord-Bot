const { VALETAX } = require('../config');
const { request } = require('../lib/httpClient');

function isConfigured() {
  return Boolean(VALETAX.apiBaseUrl && VALETAX.apiToken);
}

/**
 * Normalize static token whether pasted raw (with `/`) or already URL-encoded (with `%2F`),
 * so URLSearchParams does not double-encode `%2F` into `%252F`.
 */
function normalizeToken(rawToken) {
  const token = String(rawToken || '').trim();
  if (!token) return '';
  if (/%[0-9A-Fa-f]{2}/.test(token)) {
    try {
      return decodeURIComponent(token);
    } catch (_) {
      return token;
    }
  }
  return token;
}

async function callValetaxEndpoint(endpointPath, queryParams) {
  if (!isConfigured()) {
    const err = new Error('VALETAX_API_TOKEN is not configured');
    err.code = 'VALETAX_NOT_CONFIGURED';
    throw err;
  }

  const params = new URLSearchParams({
    token: normalizeToken(VALETAX.apiToken),
    ...queryParams
  });
  const url = `${VALETAX.apiBaseUrl}/${endpointPath}?${params.toString()}`;

  let res;
  try {
    res = await request(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      timeoutMs: 12000
    });
  } catch (networkErr) {
    const err = new Error(`Valetax API network error: ${networkErr.message}`);
    err.code = 'VALETAX_UNAVAILABLE';
    throw err;
  }

  if (res.status === 401 || res.status === 403) {
    const err = new Error(`Valetax API rejected token (HTTP ${res.status})`);
    err.code = 'VALETAX_AUTH_ERROR';
    throw err;
  }

  return res;
}

/**
 * Verify whether an email belongs to an IB client in the Valetax partner network.
 *
 * @param {string} email - Normalized lowercase email address
 * @returns {Promise<{ found: boolean, reason?: string, client?: object }>}
 */
async function findClientByEmail(email) {
  const normalizedEmail = String(email).trim().toLowerCase();
  const { status, data } = await callValetaxEndpoint('api.external.partner.findByEmail', {
    email: normalizedEmail
  });

  if (status === 200 && data && typeof data === 'object' && !Array.isArray(data) && data.type !== 'NotFound') {
    const returnedEmail = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    if (returnedEmail === normalizedEmail) {
      return {
        found: true,
        client: {
          email: returnedEmail,
          verificationStatus: data.verificationStatus || null,
          kycStatus: data.kycStatus || null,
          partnerLevel: data.partnerLevel ?? null,
          hasDeposit: Boolean(data.hasDeposit),
          realTradingAccountsCount: Number(data.realTradingAccountsCount || 0),
          lastLoginDate: data.lastLoginDate || null,
          lastActivityDate: data.lastActivityDate || null,
          tradingAccounts: Array.isArray(data.tradingAccounts) ? data.tradingAccounts : []
        }
      };
    }
    return { found: false, reason: 'EMAIL_MISMATCH' };
  }

  if (status === 400 || status === 404 || data?.type === 'NotFound') {
    return { found: false, reason: 'NOT_FOUND' };
  }

  const err = new Error(`Unexpected Valetax API response (HTTP ${status})`);
  err.code = 'VALETAX_UNAVAILABLE';
  throw err;
}

/**
 * Verify whether a trading account login belongs to an affiliated client in the Valetax partner network.
 * Note: Valetax returns HTTP 200 with empty string `""` when login is not found/affiliated.
 *
 * @param {string | number} login
 * @returns {Promise<{ found: boolean, reason?: string, account?: object }>}
 */
async function findMetaAccountByLogin(login) {
  const normalizedLogin = String(login || '').trim();
  if (!normalizedLogin) {
    return { found: false, reason: 'EMPTY_LOGIN' };
  }

  const { status, data } = await callValetaxEndpoint('api.external.partner.findByMetaAccount', {
    login: normalizedLogin
  });

  if (
    status === 200 &&
    data &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    data.type !== 'NotFound' &&
    typeof data.email === 'string' &&
    data.email.trim().length > 0
  ) {
    const balanceNum = data.balance != null ? Number(data.balance) : null;
    const equityNum = data.equity != null ? Number(data.equity) : null;
    const marginNum = data.margin != null ? Number(data.margin) : 0;
    const levelNum = data.level != null && Number.isInteger(Number(data.level)) ? Number(data.level) : null;

    return {
      found: true,
      account: {
        login: normalizedLogin,
        ownerEmail: data.email.trim().toLowerCase(),
        accountType: data.accountType || null,
        server: data.server || null,
        platform: data.platform || null,
        currency: data.currency || null,
        balance: Number.isFinite(balanceNum) ? balanceNum : null,
        equity: Number.isFinite(equityNum) ? equityNum : null,
        margin: Number.isFinite(marginNum) ? marginNum : 0,
        leverage: data.leverage ?? null,
        level: levelNum,
        directPartnerEmail:
          typeof data.directPartnerEmail === 'string' && data.directPartnerEmail.trim()
            ? data.directPartnerEmail.trim().toLowerCase()
            : null,
        dateOfCreation: data.dateOfCreation || null,
        lastActivityDate: data.lastActivityDate || null
      }
    };
  }

  if (status === 200 || status === 400 || status === 404 || data?.type === 'NotFound') {
    return { found: false, reason: 'NOT_FOUND' };
  }

  const err = new Error(`Unexpected Valetax findByMetaAccount response (HTTP ${status})`);
  err.code = 'VALETAX_UNAVAILABLE';
  throw err;
}

/**
 * Enrich an array of tradingAccounts (from findByEmail) with per-account details
 * from findByMetaAccount (account_email, direct_partner_email, partner_level, server, platform, etc.).
 */
async function enrichTradingAccountsWithMeta(
  apiAccounts,
  {
    ownerEmailFallback = null,
    lastActivityAt = null,
    prefetchedMetaMap = null,
    delayMs = 0,
    metaLookupFn = null
  } = {}
) {
  const lookup = metaLookupFn || findMetaAccountByLogin;
  const enriched = [];

  for (let i = 0; i < apiAccounts.length; i += 1) {
    const acc = apiAccounts[i];
    if (!acc || acc.login == null) continue;
    const login = String(acc.login).trim();
    if (!login) continue;

    let meta = prefetchedMetaMap ? prefetchedMetaMap.get(login) || null : null;
    if (!meta) {
      try {
        const metaRes = await lookup(login);
        if (metaRes.found && metaRes.account) {
          meta = metaRes.account;
        }
      } catch (_) {
        // Keep base findByEmail info if per-account meta lookup fails transiently
      }

      if (delayMs > 0 && i < apiAccounts.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    enriched.push({
      login,
      account_email: meta?.ownerEmail || ownerEmailFallback || null,
      direct_partner_email: meta?.directPartnerEmail || null,
      partner_level: meta?.level ?? null,
      account_type: meta?.accountType || null,
      server: meta?.server || null,
      platform: meta?.platform || null,
      currency: meta?.currency || acc.currency || null,
      balance: meta?.balance != null ? meta.balance : acc.balance != null ? acc.balance : null,
      equity: meta?.equity != null ? meta.equity : acc.equity != null ? acc.equity : null,
      is_monitored: 1,
      last_activity_at: lastActivityAt,
      _meta: meta
    });
  }

  return enriched;
}

module.exports = {
  isConfigured,
  findClientByEmail,
  findMetaAccountByLogin,
  enrichTradingAccountsWithMeta
};
