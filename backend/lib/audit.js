const { logInfo } = require('./logger');

/**
 * Record a structured security/verification audit entry without failing the caller.
 */
async function audit(req, { action, description }) {
  try {
    const ip = req?.ip || req?.socket?.remoteAddress || 'unknown';
    logInfo('AUDIT', `${action} | ip=${ip} | ${description}`);
  } catch (_) {
    // Never let audit logging break application flow
  }
}

module.exports = {
  audit
};
