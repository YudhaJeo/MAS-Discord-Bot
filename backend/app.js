const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const fs = require('fs');
const { securityHeaders } = require('./middleware/security');
const { logError, logInfo } = require('./lib/logger');
const vipRoutes = require('./routes/vip.routes');

const app = express();

app.set('trust proxy', 1);
app.use(securityHeaders());
app.use(cookieParser());
app.use(express.json({ limit: '20kb' }));

// Static files live in repo-root /frontend
const frontendDir = path.join(__dirname, '..', 'frontend');
const vipPagePath = path.join(frontendDir, 'vip-verify.html');
if (!fs.existsSync(vipPagePath)) {
  logError('STATIC', `Frontend tidak ditemukan di: ${vipPagePath}`);
} else {
  logInfo('STATIC', `Serving frontend from ${frontendDir}`);
}
app.use(express.static(frontendDir));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'mas-vip-verify' });
});

app.use('/api/vip', vipRoutes);

app.get('/', (req, res) => {
  res.sendFile(vipPagePath);
});

app.get('/vip', (req, res) => {
  res.redirect('/');
});

app.use((req, res) => res.status(404).json({ error: 'Not found' }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  logError('UNCAUGHT', err.stack || err.message);
  res.status(500).json({ error: 'Server error' });
});

module.exports = app;
