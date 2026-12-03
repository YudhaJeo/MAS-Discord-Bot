const pool = require('../config/db');

const VALID_EVENT_TYPES = new Set(['joined', 'revoked', 'recovered']);
const VALID_REVOCATION_REASONS = new Set(['none', 'admin_manual', 'system_inactive_14d']);
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

async function findById(id) {
  const [rows] = await pool.query(
    `SELECT id, action, event_type, revocation_reason, email, phone_number, trading_account_id,
            discord_id, description, ip_address, is_recovered, recovered_at, created_at
     FROM tb_vip_audit_logs
     WHERE id = ?
     LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

async function markRecovered(conn, id) {
  const db = conn || pool;
  const [result] = await db.query(
    'UPDATE tb_vip_audit_logs SET is_recovered = 1, recovered_at = NOW() WHERE id = ? AND is_recovered = 0',
    [id]
  );
  return result.affectedRows;
}

async function searchLogs({ search = '', eventType = 'all', revocationReason = 'all', dateFrom = '', dateTo = '', limit = 250 } = {}) {
  const conditions = [];
  const params = [];

  const q = typeof search === 'string' ? search.trim() : '';
  if (q) {
    const pattern = `%${q}%`;
    conditions.push('(email LIKE ? OR discord_id LIKE ? OR phone_number LIKE ? OR trading_account_id LIKE ?)');
    params.push(pattern, pattern, pattern, pattern);
  }

  if (VALID_EVENT_TYPES.has(eventType)) {
    conditions.push('event_type = ?');
    params.push(eventType);
  }

  if (VALID_REVOCATION_REASONS.has(revocationReason)) {
    conditions.push('revocation_reason = ?');
    params.push(revocationReason);
  }

  if (typeof dateFrom === 'string' && DATE_REGEX.test(dateFrom.trim())) {
    conditions.push('created_at >= ?');
    params.push(`${dateFrom.trim()} 00:00:00`);
  }

  if (typeof dateTo === 'string' && DATE_REGEX.test(dateTo.trim())) {
    conditions.push('created_at <= ?');
    params.push(`${dateTo.trim()} 23:59:59`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const safeLimit = Math.min(Math.max(1, parseInt(limit, 10) || 250), 500);

  const [rows] = await pool.query(
    `SELECT id, action, event_type, revocation_reason, email, phone_number, trading_account_id,
            discord_id, description, ip_address, is_recovered, recovered_at, created_at
     FROM tb_vip_audit_logs
     ${whereClause}
     ORDER BY id DESC
     LIMIT ?`,
    [...params, safeLimit]
  );

  return rows;
}

module.exports = {
  findById,
  markRecovered,
  searchLogs
};
