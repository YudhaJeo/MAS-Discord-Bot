const pool = require('../config/db');

/**
 * Find an existing VIP claim by normalized email.
 * @param {string} email
 * @returns {Promise<{ id: number, email: string, discord_id: string, created_at: string } | null>}
 */
async function findByEmail(email) {
  const [rows] = await pool.query(
    'SELECT id, email, discord_id, created_at FROM tb_valetax_vip WHERE email = ? LIMIT 1',
    [email]
  );
  return rows[0] || null;
}

/**
 * Find the latest VIP claim for a Discord user ID.
 * @param {string} discordId
 * @returns {Promise<{ id: number, email: string, discord_id: string, created_at: string } | null>}
 */
async function findByDiscordId(discordId) {
  const [rows] = await pool.query(
    'SELECT id, email, discord_id, created_at FROM tb_valetax_vip WHERE discord_id = ? ORDER BY id DESC LIMIT 1',
    [discordId]
  );
  return rows[0] || null;
}

/**
 * Insert a new VIP claim record (supports passing a transaction connection).
 * @param {object} conn - MySQL connection or pool
 * @param {{ email: string, discord_id: string }} data
 * @returns {Promise<number>}
 */
async function insertClaim(conn, { email, discord_id }) {
  const db = conn || pool;
  const [result] = await db.query(
    'INSERT INTO tb_valetax_vip (email, discord_id) VALUES (?, ?)',
    [email, discord_id]
  );
  return result.insertId;
}

module.exports = {
  findByEmail,
  findByDiscordId,
  insertClaim
};
