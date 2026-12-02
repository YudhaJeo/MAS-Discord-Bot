const app = require('./app');
const pool = require('./config/db');
const { PORT } = require('./config');
const { logInfo, logError } = require('./lib/logger');

async function verifyDatabase() {
  try {
    await pool.query('SELECT 1');
    logInfo('DB', 'MySQL connection verified');
  } catch (err) {
    logError('DB', `MySQL connection check failed: ${err.message}`);
  }
}

app.listen(PORT, () => {
  logInfo('SERVER', `MAS VIP Verifier running on port ${PORT}`);
  verifyDatabase();
});
