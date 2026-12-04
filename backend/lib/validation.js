const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID_PHONE_628_REGEX = /^628\d{8,13}$/;
const TRADING_ACCOUNT_REGEX = /^[a-zA-Z0-9_-]{3,64}$/;

function isValidEmail(value) {
  if (typeof value !== 'string') return false;
  const normalized = value.trim();
  if (!normalized || normalized.length > 190) return false;
  return EMAIL_REGEX.test(normalized);
}

/**
 * Normalize Indonesian phone numbers (e.g. 08..., +628..., 628..., +6208..., 8...)
 * into uniform `628...` format.
 * Returns normalized string if valid (11-16 digits starting with `628`), or `null` if invalid.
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
    normalized = '628' + normalized.slice(4);
  } else if (normalized.startsWith('08')) {
    normalized = '628' + normalized.slice(2);
  } else if (normalized.startsWith('8')) {
    normalized = '62' + normalized;
  }

  if (!ID_PHONE_628_REGEX.test(normalized)) {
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

/**
 * Parse a UTC ISO-8601 timestamp or MySQL UTC DATETIME (`YYYY-MM-DD HH:mm:ss`) safely.
 * Returns epoch milliseconds, or `null` if missing/unparseable (e.g. "Not available").
 * @param {unknown} value
 * @returns {number | null}
 */
function parseUtcTimestamp(value) {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  // MySQL dateStrings format: "YYYY-MM-DD HH:mm:ss"
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(trimmed)) {
    const ms = Date.parse(trimmed.replace(' ', 'T') + 'Z');
    return Number.isFinite(ms) ? ms : null;
  }

  // ISO-8601 datetime without timezone offset -> interpret as UTC
  const hasNoTz = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed);
  const isoString = hasNoTz ? `${trimmed}Z` : trimmed;
  const parsed = Date.parse(isoString);

  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Format epoch ms (or Date) into MySQL UTC DATETIME string `YYYY-MM-DD HH:mm:ss`.
 * @param {number | Date | null} value
 * @returns {string | null}
 */
function toMysqlUtcDatetime(value) {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(d.getTime())) return null;
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

module.exports = {
  isValidEmail,
  normalizePhoneNumber,
  normalizeTradingAccountId,
  parseUtcTimestamp,
  toMysqlUtcDatetime
};
