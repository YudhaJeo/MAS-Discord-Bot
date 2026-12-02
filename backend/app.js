const express = require('express');
const path = require('path');
const fs = require('fs');
const { logError, logInfo } = require('./lib/logger');

const app = express();

app.set('trust proxy', 1);
app.use(securityHeaders());
app.use(express.json({ limit: '20kb' }));

// Static files live in repo-root /frontend (not frontend/public)
const frontendDir = path.join(__dirname, '..', 'frontend');
if (!fs.existsSync(path.join(frontendDir, 'login.html'))) {
  logError('STATIC', `Frontend tidak ditemukan di: ${frontendDir}`);
} else {
  logInfo('STATIC', `Serving frontend from ${frontendDir}`);
}
app.use(express.static(frontendDir));

app.get('/', (req, res) => {
  res.redirect('/login.html');
});

app.get('/vip', (req, res) => {
  res.redirect('/vip-verify.html');
});

app.use((req, res) => res.status(404).json({ error: 'Not found' }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  logError('UNCAUGHT', err.stack || err.message);
  res.status(500).json({ error: 'Server error' });
});

module.exports = app;
