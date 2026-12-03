const crypto = require('crypto');
const { isProd } = require('../config');

const CSRF_COOKIE = 'csrf_token';

function issueCsrfCookie(res, maxAgeMs = 30 * 60 * 1000) {
  const token = crypto.randomBytes(24).toString('hex');
  res.cookie(CSRF_COOKIE, token, {
    httpOnly: false,
    sameSite: 'lax',
    secure: isProd,
    maxAge: maxAgeMs
  });
  return token;
}

function csrfRequired(req, res, next) {
  const cookieToken = req.cookies?.[CSRF_COOKIE];
  const headerToken = req.get('x-csrf-token');

  const valid =
    typeof cookieToken === 'string' &&
    typeof headerToken === 'string' &&
    cookieToken.length > 0 &&
    cookieToken.length === headerToken.length &&
    crypto.timingSafeEqual(Buffer.from(cookieToken, 'utf8'), Buffer.from(headerToken, 'utf8'));

  if (!valid) {
    return res.status(403).json({
      error: 'CSRF_INVALID',
      message: 'Token keamanan tidak valid. Silakan muat ulang halaman dan coba lagi.'
    });
  }

  return next();
}

module.exports = {
  issueCsrfCookie,
  csrfRequired
};
