const app = require('./app');
const pool = require('./config/db');
const { PORT } = require('./config');
const { logInfo, logError } = require('./lib/logger');
const { initVipActivityCron } = require('./cron/vipActivity.cron');

async function verifyDatabase() {
  try {
    await pool.query('SELECT 1');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS tb_vip_audit_logs (
        id int NOT NULL AUTO_INCREMENT,
        action varchar(64) NOT NULL,
        event_type enum('joined','revoked','recovered') DEFAULT NULL,
        revocation_reason enum('none','admin_manual','system_inactive_14d') NOT NULL DEFAULT 'none',
        email varchar(190) DEFAULT NULL,
        phone_number varchar(20) DEFAULT NULL,
        trading_account_id varchar(64) DEFAULT NULL,
        member_type enum('asli','titipan') DEFAULT NULL,
        discord_id varchar(32) DEFAULT NULL,
        description text NOT NULL,
        ip_address varchar(64) DEFAULT NULL,
        is_recovered tinyint(1) NOT NULL DEFAULT 0,
        recovered_at datetime DEFAULT NULL,
        created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_action (action),
        KEY idx_discord_id (discord_id),
        KEY idx_created_at (created_at),
        KEY idx_phone_number (phone_number),
        KEY idx_event_type (event_type),
        KEY idx_revocation_reason (revocation_reason),
        KEY idx_member_type (member_type)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    logInfo('DB', 'MySQL connection & audit table verified');
  } catch (err) {
    logError('DB', `MySQL connection check failed: ${err.message}`);
  }
}

app.listen(PORT, () => {
  logInfo('SERVER', `MAS VIP Verifier running on port ${PORT}`);
  verifyDatabase();
  initVipActivityCron();
});
