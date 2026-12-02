const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config');

const VIP_TOKEN_COOKIE = 'vip_token';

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

module.exports = {
  vipAuthRequired
};
