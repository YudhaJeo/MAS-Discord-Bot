const pool = require('../config/db');
const { logInfo, logWarn } = require('./logger');

/**
 * Record a structured security/verification audit entry to stdout and tb_vip_audit_logs
 * without failing the caller if DB logging encounters an error.
 */
async function audit(req, { action, email = null, discord_id = null, description }) {
  const ip = req ? (req.ip || req.socket?.remoteAddress || 'unknown') : 'cron';

  try {
    logInfo('AUDIT', `${action} | ip=${ip} | ${description}`);
  } catch (_) {
    // Ignore logger errors
  }

  try {
    await pool.query(
      'INSERT INTO tb_vip_audit_logs (action, email, discord_id, description, ip_address) VALUES (?, ?, ?, ?, ?)',
      [String(action).slice(0, 64), email, discord_id ? String(discord_id) : null, String(description || ''), ip]
    );
  } catch (err) {
    logWarn('AUDIT', `Gagal menyimpan audit log ke DB (${action}): ${err.message}`);
  }
}

module.exports = {
  audit
};
