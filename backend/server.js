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
        email varchar(190) DEFAULT NULL,
        discord_id varchar(32) DEFAULT NULL,
        description text NOT NULL,
        ip_address varchar(64) DEFAULT NULL,
        created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_action (action),
        KEY idx_discord_id (discord_id),
        KEY idx_created_at (created_at)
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
