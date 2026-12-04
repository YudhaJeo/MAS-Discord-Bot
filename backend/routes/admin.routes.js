const express = require('express');
const { adminLoginLimiter } = require('../middleware/rateLimit');
const { adminAuthRequired } = require('../middleware/auth');
const { csrfRequired } = require('../middleware/csrf');
const adminController = require('../controllers/admin.controller');

const router = express.Router();

router.post('/login', adminLoginLimiter, adminController.login);
router.get('/me', adminController.getSession);
router.post('/logout', adminAuthRequired, csrfRequired, adminController.logout);

router.get('/members', adminAuthRequired, adminController.listMembers);
router.post('/members/:vipId/accounts', adminAuthRequired, csrfRequired, adminController.addMemberAccount);
router.delete('/members/:vipId', adminAuthRequired, csrfRequired, adminController.deleteMember);

router.get('/logs', adminAuthRequired, adminController.listLogs);
router.post('/logs/:id/recover', adminAuthRequired, csrfRequired, adminController.recoverLog);

module.exports = router;
