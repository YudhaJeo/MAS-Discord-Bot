const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config');

const VIP_TOKEN_COOKIE = 'vip_token';
const ADMIN_TOKEN_COOKIE = 'admin_token';

/**
 * Require a valid Discord OAuth2 VIP verification JWT cookie.
 */
function vipAuthRequired(req, res, next) {
  const token = req.cookies?.[VIP_TOKEN_COOKIE];
  if (!token) {
    return res.status(401).json({ error: 'Sesi Discord berakhir, silakan login ulang.' });
  }

  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch (_) {
    return res.status(401).json({ error: 'Sesi Discord tidak valid atau kedaluwarsa, silakan login ulang.' });
  }

  if (payload?.purpose !== 'vip_verify' || !payload?.discord_id) {
    return res.status(401).json({ error: 'Sesi Discord tidak valid, silakan login ulang.' });
  }

  req.vipDiscord = {
    id: String(payload.discord_id),
    username: payload.username || '',
    global_name: payload.global_name || null,
    avatar_url: payload.avatar_url || null
  };

  return next();
}

function verifyAdminCookie(req) {
  const token = req.cookies?.[ADMIN_TOKEN_COOKIE];
  if (!token) return null;

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (payload?.purpose === 'superadmin' && payload?.role === 'superadmin') {
      return payload;
    }
    return null;
  } catch (_) {
    return null;
  }
}

/**
 * Require a valid 24-hour Superadmin JWT cookie.
 */
function adminAuthRequired(req, res, next) {
  const payload = verifyAdminCookie(req);
  if (!payload) {
    return res.status(401).json({
      error: 'ADMIN_UNAUTHORIZED',
      message: 'Sesi superadmin telah berakhir atau tidak valid. Silakan login kembali.'
    });
  }

  req.superadmin = {
    role: 'superadmin',
    exp: payload.exp
  };

  return next();
}

module.exports = {
  ADMIN_TOKEN_COOKIE,
  vipAuthRequired,
  verifyAdminCookie,
  adminAuthRequired
};
