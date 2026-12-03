const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { JWT_SECRET, SUPERADMIN_PASSWORD, isProd } = require('../config');
const { audit } = require('../lib/audit');
const { logInfo, logWarn, logError } = require('../lib/logger');
const { issueCsrfCookie } = require('../middleware/csrf');
const { ADMIN_TOKEN_COOKIE, verifyAdminCookie } = require('../middleware/auth');
const valetaxVipModel = require('../models/valetaxVip.model');
const vipAuditLogModel = require('../models/vipAuditLog.model');
const discordService = require('../services/discord.service');

const ADMIN_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours (1 day)

const ADMIN_COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: isProd,
  maxAge: ADMIN_SESSION_TTL_MS
};

const CLEAR_ADMIN_COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: isProd
};

function isPasswordMatch(inputPassword, expectedPassword) {
  if (typeof inputPassword !== 'string' || typeof expectedPassword !== 'string' || !expectedPassword) {
    return false;
  }
  const inputDigest = crypto.createHash('sha256').update(inputPassword, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expectedPassword, 'utf8').digest();
  return crypto.timingSafeEqual(inputDigest, expectedDigest);
}

function login(req, res) {
  if (!SUPERADMIN_PASSWORD) {
    logError('ADMIN_AUTH', 'SUPERADMIN_PASSWORD belum dikonfigurasi di .env');
    return res.status(500).json({
      error: 'ADMIN_NOT_CONFIGURED',
      message: 'Password superadmin belum dikonfigurasi di server.'
    });
  }

  const { password } = req.body || {};
  if (!isPasswordMatch(password, SUPERADMIN_PASSWORD)) {
    logWarn('ADMIN_AUTH', `Percobaan login superadmin gagal dari IP ${req.ip}`);
    return res.status(401).json({
      error: 'INVALID_PASSWORD',
      message: 'Password superadmin salah.'
    });
  }

  const token = jwt.sign(
    { purpose: 'superadmin', role: 'superadmin' },
    JWT_SECRET,
    { expiresIn: '24h' }
  );

  res.cookie(ADMIN_TOKEN_COOKIE, token, ADMIN_COOKIE_OPTS);
  const csrfToken = issueCsrfCookie(res, ADMIN_SESSION_TTL_MS);

  logInfo('ADMIN_AUTH', `Superadmin login sukses dari IP ${req.ip}`);
  return res.json({
    success: true,
    csrfToken,
    expiresInMs: ADMIN_SESSION_TTL_MS
  });
}

function getSession(req, res) {
  const payload = verifyAdminCookie(req);
  if (!payload) {
    return res.status(401).json({ authenticated: false });
  }

  const csrfToken = req.cookies?.csrf_token || issueCsrfCookie(res, ADMIN_SESSION_TTL_MS);
  return res.json({
    authenticated: true,
    expiresAt: payload.exp * 1000,
    csrfToken
  });
}

function logout(req, res) {
  res.clearCookie(ADMIN_TOKEN_COOKIE, CLEAR_ADMIN_COOKIE_OPTS);
  return res.json({ success: true });
}

async function listMembers(req, res) {
  try {
    const members = await valetaxVipModel.listMembersForAdmin();
    return res.json({
      members,
      total: members.length
    });
  } catch (err) {
    logError('ADMIN_MEMBERS', `Gagal memuat daftar member VIP: ${err.message}`);
    return res.status(500).json({
      error: 'SERVER_ERROR',
      message: 'Gagal memuat data member VIP.'
    });
  }
}

async function deleteMember(req, res) {
  const memberId = parseInt(req.params.id, 10);
  if (!Number.isInteger(memberId) || memberId <= 0) {
    return res.status(400).json({
      error: 'INVALID_ID',
      message: 'ID member tidak valid.'
    });
  }

  const { confirm_email } = req.body || {};
  const confirmNorm = typeof confirm_email === 'string' ? confirm_email.trim().toLowerCase() : '';

  try {
    const member = await valetaxVipModel.findById(memberId);
    if (!member) {
      return res.status(404).json({
        error: 'MEMBER_NOT_FOUND',
        message: 'Data member VIP tidak ditemukan.'
      });
    }

    if (!confirmNorm || confirmNorm !== String(member.email).trim().toLowerCase()) {
      return res.status(400).json({
        error: 'EMAIL_CONFIRM_MISMATCH',
        message: 'Email konfirmasi tidak cocok. Ketikkan email member dengan tepat untuk menghapus.'
      });
    }

    const conn = await pool.getConnection();
    let txStarted = false;
    let leftGuild = false;

    try {
      await conn.beginTransaction();
      txStarted = true;

      await valetaxVipModel.deleteClaimById(conn, member.id);

      try {
        await discordService.revokeVipRole(
          member.discord_id,
          `Removed manually by Superadmin (${member.email})`
        );
      } catch (discordErr) {
        if (discordErr.code === 'DISCORD_NOT_IN_GUILD') {
          leftGuild = true;
        } else {
          throw discordErr;
        }
      }

      await conn.commit();
      txStarted = false;
    } catch (txErr) {
      if (txStarted) {
        await conn.rollback().catch(() => {});
      }

      if (txErr.code === 'DISCORD_MISSING_PERMISSIONS' || txErr.code === 'DISCORD_BOT_UNAUTHORIZED') {
        logError('ADMIN_DELETE', txErr.message);
        return res.status(500).json({
          error: 'DISCORD_ROLE_FAILED',
          message: 'Gagal mencabut role MAS VIP di Discord karena izin bot belum sesuai.'
        });
      }

      if (txErr.code === 'DISCORD_RATE_LIMITED' || txErr.code === 'DISCORD_UNAVAILABLE') {
        logError('ADMIN_DELETE', txErr.message);
        return res.status(503).json({
          error: 'DISCORD_UNAVAILABLE',
          message: 'Server Discord sedang sibuk atau tidak dapat dihubungi. Silakan coba lagi.'
        });
      }

      throw txErr;
    } finally {
      conn.release();
    }

    await audit(req, {
      action: 'ADMIN_VIP_REVOKED',
      event_type: 'revoked',
      revocation_reason: 'admin_manual',
      email: member.email,
      phone_number: member.phone_number || null,
      trading_account_id: member.trading_account_id || null,
      discord_id: member.discord_id,
      description: leftGuild
        ? `Superadmin menghapus data VIP (${member.email}) & user sudah keluar dari server Discord (${member.discord_id}).`
        : `Superadmin menghapus data VIP (${member.email}) dan mencabut role MAS VIP Discord (${member.discord_id}).`
    });

    return res.json({
      success: true,
      message: leftGuild
        ? `Data ${member.email} berhasil dihapus (user sudah tidak berada di server Discord).`
        : `Data ${member.email} berhasil dihapus dan role MAS VIP di Discord telah dicabut.`
    });
  } catch (err) {
    logError('ADMIN_DELETE', `Gagal menghapus member #${memberId}: ${err.message}`);
    return res.status(500).json({
      error: 'SERVER_ERROR',
      message: 'Terjadi kesalahan saat menghapus member VIP.'
    });
  }
}

async function listLogs(req, res) {
  try {
    const {
      search = '',
      event_type = 'all',
      revocation_reason = 'all',
      date_from = '',
      date_to = '',
      limit = '250'
    } = req.query || {};

    const logs = await vipAuditLogModel.searchLogs({
      search,
      eventType: event_type,
      revocationReason: revocation_reason,
      dateFrom: date_from,
      dateTo: date_to,
      limit
    });

    return res.json({
      logs,
      total: logs.length
    });
  } catch (err) {
    logError('ADMIN_LOGS', `Gagal memuat audit logs: ${err.message}`);
    return res.status(500).json({
      error: 'SERVER_ERROR',
      message: 'Gagal memuat riwayat log VIP.'
    });
  }
}

async function recoverLog(req, res) {
  const logId = parseInt(req.params.id, 10);
  if (!Number.isInteger(logId) || logId <= 0) {
    return res.status(400).json({
      error: 'INVALID_ID',
      message: 'ID log tidak valid.'
    });
  }

  try {
    const logEntry = await vipAuditLogModel.findById(logId);
    if (!logEntry) {
      return res.status(404).json({
        error: 'LOG_NOT_FOUND',
        message: 'Data log tidak ditemukan.'
      });
    }

    if (logEntry.event_type !== 'revoked' || logEntry.revocation_reason !== 'admin_manual') {
      return res.status(400).json({
        error: 'NOT_RECOVERABLE',
        message: 'Hanya riwayat pencabutan manual oleh admin yang dapat di-recover.'
      });
    }

    if (logEntry.is_recovered) {
      return res.status(409).json({
        error: 'ALREADY_RECOVERED',
        message: 'Data pencabutan ini sudah pernah di-recover sebelumnya.'
      });
    }

    if (!logEntry.email || !logEntry.discord_id) {
      return res.status(400).json({
        error: 'INCOMPLETE_LOG_DATA',
        message: 'Data email atau Discord ID pada log ini tidak lengkap untuk proses recover.'
      });
    }

    const existing = await valetaxVipModel.findByEmail(logEntry.email);
    if (existing) {
      return res.status(409).json({
        error: 'ALREADY_ACTIVE',
        message: `Member dengan email ${logEntry.email} sudah aktif di database VIP.`
      });
    }

    const conn = await pool.getConnection();
    let txStarted = false;

    try {
      await conn.beginTransaction();
      txStarted = true;

      await valetaxVipModel.insertClaim(conn, {
        email: logEntry.email,
        phone_number: logEntry.phone_number || null,
        trading_account_id: logEntry.trading_account_id || null,
        discord_id: logEntry.discord_id
      });

      await discordService.assignVipRole(
        logEntry.discord_id,
        `Recovered manually by Superadmin (log #${logEntry.id})`
      );

      await vipAuditLogModel.markRecovered(conn, logEntry.id);

      await conn.commit();
      txStarted = false;
    } catch (txErr) {
      if (txStarted) {
        await conn.rollback().catch(() => {});
      }

      if (txErr.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({
          error: 'ALREADY_ACTIVE',
          message: `Email ${logEntry.email} sudah aktif kembali di database VIP.`
        });
      }

      if (txErr.code === 'DISCORD_NOT_IN_GUILD') {
        return res.status(400).json({
          error: 'DISCORD_NOT_IN_GUILD',
          message: 'User Discord tersebut saat ini tidak berada di dalam server guild.'
        });
      }

      if (txErr.code === 'DISCORD_MISSING_PERMISSIONS' || txErr.code === 'DISCORD_BOT_UNAUTHORIZED') {
        logError('ADMIN_RECOVER', txErr.message);
        return res.status(500).json({
          error: 'DISCORD_ROLE_FAILED',
          message: 'Gagal mengembalikan role MAS VIP di Discord karena izin bot belum sesuai.'
        });
      }

      if (txErr.code === 'DISCORD_RATE_LIMITED' || txErr.code === 'DISCORD_UNAVAILABLE') {
        logError('ADMIN_RECOVER', txErr.message);
        return res.status(503).json({
          error: 'DISCORD_UNAVAILABLE',
          message: 'Server Discord sedang sibuk atau tidak dapat dihubungi. Silakan coba lagi.'
        });
      }

      throw txErr;
    } finally {
      conn.release();
    }

    await audit(req, {
      action: 'ADMIN_VIP_RECOVERED',
      event_type: 'recovered',
      revocation_reason: 'none',
      email: logEntry.email,
      phone_number: logEntry.phone_number || null,
      trading_account_id: logEntry.trading_account_id || null,
      discord_id: logEntry.discord_id,
      description: `Superadmin memulihkan akses VIP & role Discord untuk ${logEntry.email} (${logEntry.discord_id}) dari log #${logEntry.id}.`
    });

    return res.json({
      success: true,
      message: `Akses VIP & role Discord untuk ${logEntry.email} berhasil dipulihkan.`
    });
  } catch (err) {
    logError('ADMIN_RECOVER', `Gagal recover log #${logId}: ${err.message}`);
    return res.status(500).json({
      error: 'SERVER_ERROR',
      message: 'Terjadi kesalahan saat memulihkan data member VIP.'
    });
  }
}

module.exports = {
  login,
  getSession,
  logout,
  listMembers,
  deleteMember,
  listLogs,
  recoverLog
};
