function formatLine(level, scope, message) {
  const ts = new Date().toISOString();
  return `[${ts}] [${level}] [${scope}] ${message}`;
}

function logInfo(scope, message) {
  console.log(formatLine('INFO', scope, message));
}

function logWarn(scope, message) {
  console.warn(formatLine('WARN', scope, message));
}

function logError(scope, message) {
  console.error(formatLine('ERROR', scope, message));
}

module.exports = {
  logInfo,
  logWarn,
  logError
};
