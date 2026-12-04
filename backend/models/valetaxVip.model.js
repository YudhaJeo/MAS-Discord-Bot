const pool = require('../config/db');

const SELECT_COLS =
  'id, email, phone_number, trading_account_id, member_type, last_activity_at, discord_id, created_at, updated_at';

/**
 * Find a VIP claim by primary key ID.
 * @param {number} id
 */
async function findById(id) {
  const [rows] = await pool.query(
    `SELECT ${SELECT_COLS} FROM tb_valetax_vip WHERE id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

/**
 * Find an existing VIP claim by normalized email.
 * @param {string} email
 */
async function findByEmail(email) {
  const [rows] = await pool.query(
    `SELECT ${SELECT_COLS} FROM tb_valetax_vip WHERE email = ? LIMIT 1`,
    [email]
  );
  return rows[0] || null;
}

/**
 * Find the latest VIP claim for a Discord user ID.
 * @param {string} discordId
 */
async function findByDiscordId(discordId) {
  const [rows] = await pool.query(
    `SELECT ${SELECT_COLS} FROM tb_valetax_vip WHERE discord_id = ? ORDER BY id DESC LIMIT 1`,
    [discordId]
  );
  return rows[0] || null;
}

/**
 * Fetch all active VIP claims ordered from oldest to newest (for cron sync).
 */
async function findAllClaims() {
  const [rows] = await pool.query(
    `SELECT ${SELECT_COLS} FROM tb_valetax_vip ORDER BY id ASC`
  );
  return rows;
}

/**
 * Fetch all active VIP claims ordered newest first (for admin dashboard).
 */
async function listMembersForAdmin() {
  const [rows] = await pool.query(
    `SELECT ${SELECT_COLS} FROM tb_valetax_vip ORDER BY id DESC`
  );
  return rows;
}

/**
 * Insert a new VIP claim record (supports passing a transaction connection).
 * @param {object} conn - MySQL connection or pool
 * @param {{ email: string, phone_number: string | null, trading_account_id?: string | null, member_type?: 'asli' | 'titipan', last_activity_at?: string | null, discord_id: string }} data
 * @returns {Promise<number>}
 */
async function insertClaim(
  conn,
  { email, phone_number, trading_account_id = null, member_type = 'asli', last_activity_at = null, discord_id }
) {
  const db = conn || pool;
  const [result] = await db.query(
    `INSERT INTO tb_valetax_vip
      (email, phone_number, trading_account_id, member_type, last_activity_at, discord_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      email,
      phone_number || null,
      trading_account_id || null,
      member_type === 'titipan' ? 'titipan' : 'asli',
      last_activity_at || null,
      discord_id
    ]
  );
  return result.insertId;
}

/**
 * Update last_activity_at timestamp on tb_valetax_vip.
 */
async function updateLastActivityAt(conn, id, lastActivityAt) {
  const db = conn || pool;
  await db.query(
    'UPDATE tb_valetax_vip SET last_activity_at = ? WHERE id = ?',
    [lastActivityAt || null, id]
  );
}

/**
 * Delete a VIP claim record by primary key ID (supports passing a transaction connection).
 * @param {object} conn - MySQL connection or pool
 * @param {number} id
 * @returns {Promise<number>} affectedRows
 */
async function deleteClaimById(conn, id) {
  const db = conn || pool;
  const [result] = await db.query(
    'DELETE FROM tb_valetax_vip WHERE id = ?',
    [id]
  );
  return result.affectedRows;
}

module.exports = {
  findById,
  findByEmail,
  findByDiscordId,
  findAllClaims,
  listMembersForAdmin,
  insertClaim,
  updateLastActivityAt,
  deleteClaimById
};
