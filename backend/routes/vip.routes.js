const express = require('express');
const { vipOAuthLimiter, vipVerifyLimiter } = require('../middleware/rateLimit');
const { vipAuthRequired } = require('../middleware/auth');
const { csrfRequired } = require('../middleware/csrf');
const vipController = require('../controllers/vip.controller');

const router = express.Router();

router.get('/discord/login', vipOAuthLimiter, vipController.discordLogin);
router.get('/discord/callback', vipOAuthLimiter, vipController.discordCallback);
router.get('/me', vipController.getVipSession);
router.post('/logout', vipAuthRequired, csrfRequired, vipController.vipLogout);
router.post('/verify', vipVerifyLimiter, vipAuthRequired, csrfRequired, vipController.verifyValetaxVip);

module.exports = router;
