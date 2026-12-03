const rateLimit = require('express-rate-limit');

const vipOAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'RATE_LIMITED',
    message: 'Terlalu banyak permintaan login Discord. Silakan tunggu beberapa menit.'
  }
});

const vipVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'RATE_LIMITED',
    message: 'Terlalu banyak percobaan verifikasi. Silakan tunggu beberapa menit.'
  }
});

const adminLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'RATE_LIMITED',
    message: 'Terlalu banyak percobaan login superadmin. Silakan tunggu beberapa menit.'
  }
});

module.exports = {
  vipOAuthLimiter,
  vipVerifyLimiter,
  adminLoginLimiter
};
