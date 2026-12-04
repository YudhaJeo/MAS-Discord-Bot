const pool = require('../config/db');

const SELECT_COLS =
  'id, vip_id, login, account_email, direct_partner_email, partner_level, account_type, server, platform, currency, balance, equity, is_monitored, last_activity_at, created_at, updated_at';

async function findByVipId(vipId) {
  const [rows] = await pool.query(
    `SELECT ${SELECT_COLS} FROM tb_vip_trading_accounts WHERE vip_id = ? ORDER BY id ASC`,
    [vipId]
  );
  return rows;
}

async function findMonitoredByVipId(vipId) {
  const [rows] = await pool.query(
    `SELECT ${SELECT_COLS} FROM tb_vip_trading_accounts WHERE vip_id = ? AND is_monitored = 1 ORDER BY id ASC`,
    [vipId]
  );
  return rows;
}

async function findByLogin(login) {
  const [rows] = await pool.query(
    `SELECT ${SELECT_COLS} FROM tb_vip_trading_accounts WHERE login = ? LIMIT 1`,
    [String(login).trim()]
  );
  return rows[0] || null;
}

async function listAllForAdmin() {
  const [rows] = await pool.query(
    `SELECT ${SELECT_COLS} FROM tb_vip_trading_accounts ORDER BY id ASC`
  );
  return rows;
}

async function upsertAccount(
  conn,
  {
    vip_id,
    login,
    account_email = null,
    direct_partner_email = null,
    partner_level = null,
    account_type = null,
    server = null,
    platform = null,
    currency = null,
    balance = null,
    equity = null,
    is_monitored = 1,
    last_activity_at = null
  }
) {
  const db = conn || pool;
  const parsedLevel =
    partner_level != null && Number.isInteger(Number(partner_level)) ? Number(partner_level) : null;

  await db.query(
    `INSERT INTO tb_vip_trading_accounts
      (vip_id, login, account_email, direct_partner_email, partner_level, account_type, server, platform, currency, balance, equity, is_monitored, last_activity_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
      account_email = COALESCE(VALUES(account_email), account_email),
      direct_partner_email = COALESCE(VALUES(direct_partner_email), direct_partner_email),
      partner_level = COALESCE(VALUES(partner_level), partner_level),
      account_type = COALESCE(VALUES(account_type), account_type),
      server = COALESCE(VALUES(server), server),
      platform = COALESCE(VALUES(platform), platform),
      currency = COALESCE(VALUES(currency), currency),
      balance = COALESCE(VALUES(balance), balance),
      equity = COALESCE(VALUES(equity), equity),
      is_monitored = VALUES(is_monitored),
      last_activity_at = COALESCE(VALUES(last_activity_at), last_activity_at)`,
    [
      vip_id,
      String(login).trim(),
      account_email ? String(account_email).trim().toLowerCase() : null,
      direct_partner_email ? String(direct_partner_email).trim().toLowerCase() : null,
      parsedLevel,
      account_type || null,
      server || null,
      platform || null,
      currency || null,
      balance != null && Number.isFinite(Number(balance)) ? Number(balance) : null,
      equity != null && Number.isFinite(Number(equity)) ? Number(equity) : null,
      is_monitored ? 1 : 0,
      last_activity_at || null
    ]
  );
}

async function upsertManyForVip(conn, vipId, accounts = []) {
  for (const acc of accounts) {
    if (!acc || acc.login == null) continue;
    await upsertAccount(conn, {
      vip_id: vipId,
      login: String(acc.login).trim(),
      account_email: acc.account_email || null,
      direct_partner_email: acc.direct_partner_email || null,
      partner_level: acc.partner_level ?? null,
      account_type: acc.account_type || acc.accountType || null,
      server: acc.server || null,
      platform: acc.platform || null,
      currency: acc.currency || null,
      balance: acc.balance != null ? acc.balance : null,
      equity: acc.equity != null ? acc.equity : null,
      is_monitored: acc.is_monitored != null ? acc.is_monitored : 1,
      last_activity_at: acc.last_activity_at || null
    });
  }
}

module.exports = {
  findByVipId,
  findMonitoredByVipId,
  findByLogin,
  listAllForAdmin,
  upsertAccount,
  upsertManyForVip
};
