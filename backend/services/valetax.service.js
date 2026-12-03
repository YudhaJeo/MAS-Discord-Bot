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

/**
 * Verify whether an email belongs to an IB client in the Valetax partner network.
 *
 * @param {string} email - Normalized lowercase email address
 * @returns {Promise<{ found: boolean, reason?: string, client?: object }>}
 */
async function findClientByEmail(email) {
  if (!isConfigured()) {
    const err = new Error('VALETAX_API_TOKEN is not configured');
    err.code = 'VALETAX_NOT_CONFIGURED';
    throw err;
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const params = new URLSearchParams({
    token: normalizeToken(VALETAX.apiToken),
    email: normalizedEmail
  });
  const url = `${VALETAX.apiBaseUrl}/api.external.partner.findByEmail?${params.toString()}`;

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

  const { status, data } = res;

  if (status === 200 && data && typeof data.email === 'string') {
    const returnedEmail = data.email.trim().toLowerCase();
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
          lastActivityDate: data.lastActivityDate || null
        }
      };
    }
    return { found: false, reason: 'EMAIL_MISMATCH' };
  }

  if (status === 400 || status === 404 || data?.type === 'NotFound') {
    return { found: false, reason: 'NOT_FOUND' };
  }

  if (status === 401 || status === 403) {
    const err = new Error(`Valetax API rejected token (HTTP ${status})`);
    err.code = 'VALETAX_AUTH_ERROR';
    throw err;
  }

  const err = new Error(`Unexpected Valetax API response (HTTP ${status})`);
  err.code = 'VALETAX_UNAVAILABLE';
  throw err;
}

module.exports = {
  isConfigured,
  findClientByEmail
};
