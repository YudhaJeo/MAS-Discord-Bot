const pool = require('../config/db');

/**
 * Find an existing VIP claim by normalized email.
 * @param {string} email
 * @returns {Promise<{ id: number, email: string, phone_number: string | null, discord_id: string, created_at: string } | null>}
 */
async function findByEmail(email) {
  const [rows] = await pool.query(
    'SELECT id, email, phone_number, discord_id, created_at FROM tb_valetax_vip WHERE email = ? LIMIT 1',
    [email]
  );
  return rows[0] || null;
}

/**
 * Find the latest VIP claim for a Discord user ID.
 * @param {string} discordId
 * @returns {Promise<{ id: number, email: string, phone_number: string | null, discord_id: string, created_at: string } | null>}
 */
async function findByDiscordId(discordId) {
  const [rows] = await pool.query(
    'SELECT id, email, phone_number, discord_id, created_at FROM tb_valetax_vip WHERE discord_id = ? ORDER BY id DESC LIMIT 1',
    [discordId]
  );
  return rows[0] || null;
}

/**
 * Fetch all active VIP claims ordered from oldest to newest.
 * @returns {Promise<Array<{ id: number, email: string, phone_number: string | null, discord_id: string, created_at: string }>>}
 */
async function findAllClaims() {
  const [rows] = await pool.query(
    'SELECT id, email, phone_number, discord_id, created_at FROM tb_valetax_vip ORDER BY id ASC'
  );
  return rows;
}

/**
 * Insert a new VIP claim record (supports passing a transaction connection).
 * @param {object} conn - MySQL connection or pool
 * @param {{ email: string, phone_number: string, discord_id: string }} data
 * @returns {Promise<number>}
 */
async function insertClaim(conn, { email, phone_number, discord_id }) {
  const db = conn || pool;
  const [result] = await db.query(
    'INSERT INTO tb_valetax_vip (email, phone_number, discord_id) VALUES (?, ?, ?)',
    [email, phone_number || null, discord_id]
  );
  return result.insertId;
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
  findByEmail,
  findByDiscordId,
  findAllClaims,
  insertClaim,
  deleteClaimById
};
