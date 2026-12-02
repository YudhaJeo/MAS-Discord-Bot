const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmail(value) {
  if (typeof value !== 'string') return false;
  const normalized = value.trim();
  if (!normalized || normalized.length > 190) return false;
  return EMAIL_REGEX.test(normalized);
}

module.exports = {
  isValidEmail
};
