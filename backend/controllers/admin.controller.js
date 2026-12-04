const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { JWT_SECRET, SUPERADMIN_PASSWORD, VIP_CRON, WHATSAPP, isProd } = require('../config');
const { audit } = require('../lib/audit');
const { normalizeTradingAccountId, parseUtcTimestamp, toMysqlUtcDatetime } = require('../lib/validation');
const { logInfo, logWarn, logError } = require('../lib/logger');
const { issueCsrfCookie } = require('../middleware/csrf');
const { ADMIN_TOKEN_COOKIE, verifyAdminCookie } = require('../middleware/auth');
const valetaxVipModel = require('../models/valetaxVip.model');
const vipTradingAccountModel = require('../models/vipTradingAccount.model');
const vipAuditLogModel = require('../models/vipAuditLog.model');
const discordService = require('../services/discord.service');
const valetaxService = require('../services/valetax.service');
const telegramService = require('../services/telegram.service');

const ADMIN_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours (1 day)
const MS_PER_DAY = 24 * 60 * 60 * 1000;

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
    const [members, accountRows, auditSummaryRows] = await Promise.all([
      valetaxVipModel.listMembersForAdmin(),
      vipTradingAccountModel.listAllForAdmin(),
      pool.query(
        `SELECT
          SUM(CASE WHEN event_type = 'joined' AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY) THEN 1 ELSE 0 END) AS joined_7d,
          SUM(CASE WHEN event_type = 'revoked' AND revocation_reason = 'admin_manual' THEN 1 ELSE 0 END) AS revoked_admin_total,
          SUM(CASE WHEN event_type = 'revoked' AND revocation_reason = 'system_inactive_14d' THEN 1 ELSE 0 END) AS revoked_cron_total,
          SUM(CASE WHEN event_type = 'recovered' THEN 1 ELSE 0 END) AS recovered_total
         FROM tb_vip_audit_logs`
      ).then(([rows]) => rows[0] || {})
    ]);

    const accountsByVip = new Map();
    for (const acc of accountRows) {
      if (!accountsByVip.has(acc.vip_id)) {
        accountsByVip.set(acc.vip_id, []);
      }
      accountsByVip.get(acc.vip_id).push(acc);
    }

    const nowMs = Date.now();
    let asliCount = 0;
    let titipanCount = 0;
    let totalAccounts = 0;
    let totalBalance = 0;
    let approachingInactiveCount = 0;
    let inactiveCount = 0;

    const enrichedMembers = members.map((m) => {
      const mType = m.member_type === 'titipan' ? 'titipan' : 'asli';
      if (mType === 'titipan') titipanCount += 1;
      else asliCount += 1;

      const accounts = accountsByVip.get(m.id) || [];
      totalAccounts += accounts.length;
      let memberBalance = 0;
      for (const acc of accounts) {
        const b = acc.balance != null ? Number(acc.balance) : 0;
        if (Number.isFinite(b)) {
          memberBalance += b;
          totalBalance += b;
        }
      }

      const lastMs = parseUtcTimestamp(m.last_activity_at);
      const inactiveDays = lastMs !== null ? Math.max(0, Math.floor((nowMs - lastMs) / MS_PER_DAY)) : null;
      if (inactiveDays !== null) {
        if (inactiveDays >= VIP_CRON.inactiveDays) inactiveCount += 1;
        else if (inactiveDays >= Math.max(1, VIP_CRON.inactiveDays - 4)) approachingInactiveCount += 1;
      }

      return {
        ...m,
        member_type: mType,
        accounts,
        accounts_count: accounts.length,
        total_balance: Number(memberBalance.toFixed(2)),
        inactive_days: inactiveDays
      };
    });

    return res.json({
      members: enrichedMembers,
      total: enrichedMembers.length,
      stats: {
        total_active: enrichedMembers.length,
        asli_count: asliCount,
        titipan_count: titipanCount,
        total_accounts: totalAccounts,
        total_balance: Number(totalBalance.toFixed(2)),
        approaching_inactive_count: approachingInactiveCount,
        inactive_count: inactiveCount,
        joined_7d: Number(auditSummaryRows.joined_7d || 0),
        revoked_admin_total: Number(auditSummaryRows.revoked_admin_total || 0),
        revoked_cron_total: Number(auditSummaryRows.revoked_cron_total || 0),
        recovered_total: Number(auditSummaryRows.recovered_total || 0)
      },
      system: {
        cron_enabled: VIP_CRON.enabled,
        cron_schedule: VIP_CRON.schedule,
        cron_timezone: VIP_CRON.timezone,
        inactive_days_limit: VIP_CRON.inactiveDays,
        discord_bot_ready: discordService.isBotConfigured(),
        valetax_ready: valetaxService.isConfigured(),
        telegram_ready: telegramService.isConfigured(),
        whatsapp_ready: Boolean(WHATSAPP.vipGroupUrl)
      }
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
  const memberId = parseInt(req.params.vipId || req.params.id, 10);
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

    const mType = member.member_type || 'asli';
    await audit(req, {
      action: 'ADMIN_VIP_REVOKED',
      event_type: 'revoked',
      revocation_reason: 'admin_manual',
      email: member.email,
      phone_number: member.phone_number || null,
      trading_account_id: member.trading_account_id || null,
      member_type: mType,
      discord_id: member.discord_id,
      description: leftGuild
        ? `Superadmin menghapus data VIP (${member.email}, ${mType}) & user sudah keluar dari server Discord (${member.discord_id}).`
        : `Superadmin menghapus data VIP (${member.email}, ${mType}) dan mencabut role MAS VIP Discord (${member.discord_id}).`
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

async function fetchAccountsForRecover(logEntry, nowUtcStr) {
  const mType = logEntry.member_type === 'titipan' ? 'titipan' : 'asli';
  const fallback = logEntry.trading_account_id
    ? [{ login: logEntry.trading_account_id, is_monitored: 1, last_activity_at: nowUtcStr }]
    : [];

  try {
    if (mType === 'asli' && valetaxService.isConfigured()) {
      const res = await valetaxService.findClientByEmail(logEntry.email);
      if (res.found && res.client && Array.isArray(res.client.tradingAccounts) && res.client.tradingAccounts.length > 0) {
        return valetaxService.enrichTradingAccountsWithMeta(res.client.tradingAccounts, {
          ownerEmailFallback: res.client.email || logEntry.email,
          lastActivityAt: nowUtcStr
        });
      }
    } else if (mType === 'titipan' && logEntry.trading_account_id && valetaxService.isConfigured()) {
      const res = await valetaxService.findMetaAccountByLogin(logEntry.trading_account_id);
      if (res.found && res.account) {
        const meta = res.account;
        return [
          {
            login: logEntry.trading_account_id,
            account_email: meta.ownerEmail || null,
            direct_partner_email: meta.directPartnerEmail || null,
            partner_level: meta.level ?? null,
            account_type: meta.accountType,
            server: meta.server,
            platform: meta.platform,
            currency: meta.currency,
            balance: meta.balance,
            equity: meta.equity,
            is_monitored: 1,
            last_activity_at: nowUtcStr
          }
        ];
      }
    }
  } catch (err) {
    logWarn('ADMIN_RECOVER', `Sync akun trading dari Valetax saat recover gagal (${err.message}); menggunakan fallback lokal.`);
  }

  return fallback;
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

    const mType = logEntry.member_type === 'titipan' ? 'titipan' : 'asli';
    const nowUtcStr = toMysqlUtcDatetime(Date.now());
    const accountsToRestore = await fetchAccountsForRecover(logEntry, nowUtcStr);

    const conn = await pool.getConnection();
    let txStarted = false;

    try {
      await conn.beginTransaction();
      txStarted = true;

      const vipId = await valetaxVipModel.insertClaim(conn, {
        email: logEntry.email,
        phone_number: logEntry.phone_number || null,
        trading_account_id: logEntry.trading_account_id || null,
        member_type: mType,
        last_activity_at: nowUtcStr,
        discord_id: logEntry.discord_id
      });

      if (accountsToRestore.length > 0) {
        await vipTradingAccountModel.upsertManyForVip(conn, vipId, accountsToRestore);
      }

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
      member_type: mType,
      discord_id: logEntry.discord_id,
      description: `Superadmin memulihkan akses VIP (${mType}) & role Discord untuk ${logEntry.email} (${logEntry.discord_id}) dari log #${logEntry.id}.`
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

async function addMemberAccount(req, res) {
  const vipId = parseInt(req.params.vipId, 10);
  if (!Number.isInteger(vipId) || vipId <= 0) {
    return res.status(400).json({
      error: 'INVALID_ID',
      message: 'ID member tidak valid.'
    });
  }

  const login = normalizeTradingAccountId(req.body?.login);
  if (!login) {
    return res.status(400).json({
      error: 'INVALID_TRADING_ACCOUNT_ID',
      message: 'Format ID Trading Account tidak valid. Masukkan nomor login akun trading Valetax (contoh: 2651000320).'
    });
  }

  if (!valetaxService.isConfigured()) {
    return res.status(500).json({
      error: 'SERVICE_NOT_CONFIGURED',
      message: 'Konfigurasi Valetax API belum lengkap.'
    });
  }

  try {
    const member = await valetaxVipModel.findById(vipId);
    if (!member) {
      return res.status(404).json({
        error: 'MEMBER_NOT_FOUND',
        message: 'Data member VIP tidak ditemukan.'
      });
    }

    const existingAcc = await vipTradingAccountModel.findByLogin(login);
    if (existingAcc) {
      const sameMember = Number(existingAcc.vip_id) === Number(vipId);
      return res.status(409).json({
        error: 'TRADING_ACCOUNT_EXISTS',
        message: sameMember
          ? `ID Trading Account ${login} sudah terdaftar pada member ini.`
          : `ID Trading Account ${login} sudah terdaftar pada member lain (VIP #${existingAcc.vip_id}).`
      });
    }

    let metaRes;
    try {
      metaRes = await valetaxService.findMetaAccountByLogin(login);
    } catch (valetaxErr) {
      logError('ADMIN_ADD_ACCOUNT', `Error API Valetax untuk login ${login}: ${valetaxErr.message}`);
      return res.status(502).json({
        error: 'VALETAX_API_ERROR',
        message: 'Gagal menghubungi server Valetax saat memvalidasi ID Trading Account.'
      });
    }

    if (!metaRes.found || !metaRes.account) {
      return res.status(404).json({
        error: 'VALETAX_ACCOUNT_NOT_FOUND',
        message: `ID Trading Account ${login} tidak ditemukan di jaringan IB Valetax.`
      });
    }

    const meta = metaRes.account;
    const parsedMetaMs = parseUtcTimestamp(meta.lastActivityDate);
    const activityMs = parsedMetaMs !== null ? parsedMetaMs : Date.now();
    const lastActivityAt = toMysqlUtcDatetime(activityMs);

    const accountRecord = {
      vip_id: vipId,
      login,
      account_email: meta.ownerEmail || null,
      direct_partner_email: meta.directPartnerEmail || null,
      partner_level: meta.level ?? null,
      account_type: meta.accountType || null,
      server: meta.server || null,
      platform: meta.platform || null,
      currency: meta.currency || null,
      balance: meta.balance,
      equity: meta.equity,
      is_monitored: 1,
      last_activity_at: lastActivityAt
    };

    await vipTradingAccountModel.upsertAccount(null, accountRecord);

    const prevMemberMs = parseUtcTimestamp(member.last_activity_at);
    if (prevMemberMs === null || activityMs > prevMemberMs) {
      await valetaxVipModel.updateLastActivityAt(null, vipId, lastActivityAt);
    }

    const mType = member.member_type || 'asli';
    await audit(req, {
      action: 'ADMIN_ADD_TRADING_ACCOUNT',
      event_type: null,
      revocation_reason: 'none',
      email: member.email,
      phone_number: member.phone_number || null,
      trading_account_id: login,
      member_type: mType,
      discord_id: member.discord_id,
      description: `Superadmin menambahkan akun trading ${login} ke member ${member.email} (${mType}) | owner=${meta.ownerEmail || '-'} | IB=${meta.directPartnerEmail || '-'} (Level ${meta.level ?? '-'}) | server=${meta.server || '-'}`
    });

    const ibLabel = meta.directPartnerEmail || 'tidak diketahui';
    return res.status(201).json({
      success: true,
      message: `Akun trading ${login} berhasil ditambahkan (IB: ${ibLabel}).`,
      account: accountRecord
    });
  } catch (err) {
    logError('ADMIN_ADD_ACCOUNT', `Gagal menambah akun ${login} untuk VIP #${vipId}: ${err.message}`);
    return res.status(500).json({
      error: 'SERVER_ERROR',
      message: 'Terjadi kesalahan saat menambahkan akun trading.'
    });
  }
}

module.exports = {
  login,
  getSession,
  logout,
  listMembers,
  addMemberAccount,
  deleteMember,
  listLogs,
  recoverLog
};
