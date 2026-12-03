const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID_PHONE_REGEX = /^08\d{8,13}$/;
const TRADING_ACCOUNT_REGEX = /^[a-zA-Z0-9_-]{3,64}$/;

function isValidEmail(value) {
  if (typeof value !== 'string') return false;
  const normalized = value.trim();
  if (!normalized || normalized.length > 190) return false;
  return EMAIL_REGEX.test(normalized);
}

/**
 * Normalize Indonesian phone numbers (e.g. +628..., 628..., 08..., 8...) into uniform `08...` format.
 * Returns normalized string if valid (10-15 digits starting with `08`), or `null` if invalid.
 * @param {string} value
 * @returns {string | null}
 */
function normalizePhoneNumber(value) {
  if (typeof value !== 'string') return null;
  const stripped = value.trim().replace(/[\s\-().]/g, '');
  if (!stripped) return null;

  const withoutPlus = stripped.startsWith('+') ? stripped.slice(1) : stripped;
  if (!/^\d+$/.test(withoutPlus)) return null;

  let normalized = withoutPlus;
  if (normalized.startsWith('6208')) {
    normalized = '0' + normalized.slice(3);
  } else if (normalized.startsWith('62')) {
    normalized = '0' + normalized.slice(2);
  } else if (normalized.startsWith('8')) {
    normalized = '0' + normalized;
  }

  if (!ID_PHONE_REGEX.test(normalized)) {
    return null;
  }

  return normalized;
}

/**
 * Normalize and validate Valetax trading account ID (e.g. "2651000320").
 * @param {string | number} value
 * @returns {string | null}
 */
function normalizeTradingAccountId(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const normalized = String(value).trim();
  if (!TRADING_ACCOUNT_REGEX.test(normalized)) return null;
  return normalized;
}

module.exports = {
  isValidEmail,
  normalizePhoneNumber,
  normalizeTradingAccountId
};
