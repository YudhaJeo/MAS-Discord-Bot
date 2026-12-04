const cron = require('node-cron');
const pool = require('../config/db');
const { VIP_CRON } = require('../config');
const { audit } = require('../lib/audit');
const { parseUtcTimestamp, toMysqlUtcDatetime } = require('../lib/validation');
const { logInfo, logWarn, logError } = require('../lib/logger');
const valetaxVipModel = require('../models/valetaxVip.model');
const vipTradingAccountModel = require('../models/vipTradingAccount.model');
const valetaxService = require('../services/valetax.service');
const discordService = require('../services/discord.service');

const MS_PER_DAY = 24 * 60 * 60 * 1000;
let isJobRunning = false;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function numbersDiffer(a, b) {
  if (a == null || b == null) return false;
  const na = Number(a);
  const nb = Number(b);
  if (!Number.isFinite(na) || !Number.isFinite(nb)) return false;
  return Math.abs(na - nb) > 0.0001;
}

async function revokeInactiveMember(member, elapsedDays, lastActivityDisplay, context) {
  const { dbPool, model, dcService, auditFn, inactiveDays, summary } = context;
  const conn = await dbPool.getConnection();
  let txStarted = false;

  try {
    await conn.beginTransaction();
    txStarted = true;

    await model.deleteClaimById(conn, member.id);

    let leftGuild = false;
    try {
      await dcService.revokeVipRole(
        member.discord_id,
        `Valetax inactive ${elapsedDays} days (>= ${inactiveDays} days, type=${member.member_type || 'asli'})`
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

    const mType = member.member_type || 'asli';
    if (leftGuild) {
      summary.leftGuildCleaned += 1;
      logWarn(
        'VIP_CRON',
        `User ${member.discord_id} sudah keluar dari server Discord; data ${member.email} (${mType}) dihapus dari DB (inaktif ${elapsedDays} hari).`
      );
      await auditFn(null, {
        action: 'VALETAX_VIP_LEFT_GUILD_CLEANUP',
        event_type: 'revoked',
        revocation_reason: 'system_inactive_14d',
        email: member.email,
        phone_number: member.phone_number || null,
        trading_account_id: member.trading_account_id || null,
        member_type: mType,
        discord_id: member.discord_id,
        description: `Data verifikasi VIP (${member.email}, ${mType}) dihapus karena inaktif ${elapsedDays} hari (${lastActivityDisplay}) dan user sudah keluar dari server Discord.`
      });
    } else {
      summary.revoked += 1;
      logInfo(
        'VIP_CRON',
        `Role VIP dicabut & data dihapus: ${member.email} (${mType}) -> Discord ${member.discord_id} (inaktif ${elapsedDays} hari, ${lastActivityDisplay})`
      );
      await auditFn(null, {
        action: 'VALETAX_VIP_INACTIVE_REVOKED',
        event_type: 'revoked',
        revocation_reason: 'system_inactive_14d',
        email: member.email,
        phone_number: member.phone_number || null,
        trading_account_id: member.trading_account_id || null,
        member_type: mType,
        discord_id: member.discord_id,
        description: `Role MAS VIP dicabut dan data (${member.email}, ${mType}) dihapus otomatis karena tidak aktif selama ${elapsedDays} hari (>= ${inactiveDays} hari). ${lastActivityDisplay}`
      });
    }
  } catch (revokeErr) {
    if (txStarted) {
      await conn.rollback().catch(() => {});
    }
    summary.errors += 1;
    logError(
      'VIP_CRON',
      `Gagal mencabut role/hapus data untuk ${member.email} (discord_id: ${member.discord_id}): ${revokeErr.message}`
    );
    if (revokeErr.code === 'DISCORD_RATE_LIMITED' && revokeErr.retryAfterMs) {
      await sleep(revokeErr.retryAfterMs);
    }
  } finally {
    conn.release();
  }
}

async function evaluateAsliMember(member, context) {
  const { vxService, model, accountModel, nowMs, requestDelayMs } = context;
  const valetaxResult = await vxService.findClientByEmail(member.email);

  if (!valetaxResult.found || !valetaxResult.client) {
    return { status: 'skip', reason: `Data Valetax tidak ditemukan (${valetaxResult.reason || 'UNKNOWN'})` };
  }

  const client = valetaxResult.client;
  const apiLastActivityMs = parseUtcTimestamp(client.lastActivityDate);
  const existingDbAccounts = await accountModel.findMonitoredByVipId(member.id);
  const dbMap = new Map(existingDbAccounts.map((a) => [String(a.login), a]));

  const apiAccounts = Array.isArray(client.tradingAccounts) ? client.tradingAccounts : [];
  let latestMs = apiLastActivityMs;

  if (apiAccounts.length > 0) {
    const enrichFn = vxService.enrichTradingAccountsWithMeta || valetaxService.enrichTradingAccountsWithMeta;
    const enrichedAccounts = await enrichFn(apiAccounts, {
      ownerEmailFallback: member.email,
      delayMs: requestDelayMs > 0 ? Math.min(requestDelayMs, 500) : 0,
      metaLookupFn: vxService.findMetaAccountByLogin
    });

    const accountsToUpsert = [];
    for (const acc of enrichedAccounts) {
      const prev = dbMap.get(acc.login);
      const prevMs = prev ? parseUtcTimestamp(prev.last_activity_at) : null;
      const metaApiMs = parseUtcTimestamp(acc._meta?.lastActivityDate);
      const changed =
        (prev ? numbersDiffer(prev.balance, acc.balance) || numbersDiffer(prev.equity, acc.equity) : false) ||
        Number(acc._meta?.margin || 0) > 0;

      let accMs = apiLastActivityMs;
      if (metaApiMs !== null) {
        accMs = accMs !== null ? Math.max(accMs, metaApiMs) : metaApiMs;
      }
      if (changed) {
        accMs = accMs !== null ? Math.max(accMs, nowMs) : nowMs;
      } else if (prevMs !== null) {
        accMs = accMs !== null ? Math.max(accMs, prevMs) : prevMs;
      }

      if (accMs !== null) {
        latestMs = latestMs !== null ? Math.max(latestMs, accMs) : accMs;
      }

      accountsToUpsert.push({
        login: acc.login,
        account_email: acc.account_email,
        direct_partner_email: acc.direct_partner_email,
        partner_level: acc.partner_level,
        account_type: acc.account_type,
        server: acc.server,
        platform: acc.platform,
        currency: acc.currency,
        balance: acc.balance,
        equity: acc.equity,
        is_monitored: 1,
        last_activity_at: accMs !== null ? toMysqlUtcDatetime(accMs) : null
      });
    }

    if (accountsToUpsert.length > 0) {
      await accountModel.upsertManyForVip(null, member.id, accountsToUpsert);
    }
  } else {
    for (const dbAcc of existingDbAccounts) {
      const dbAccMs = parseUtcTimestamp(dbAcc.last_activity_at);
      if (dbAccMs !== null) {
        latestMs = latestMs !== null ? Math.max(latestMs, dbAccMs) : dbAccMs;
      }
    }
  }

  if (latestMs === null) {
    return {
      status: 'skip',
      reason: `lastActivityDate tidak tersedia (${String(client.lastActivityDate)})`
    };
  }

  await model.updateLastActivityAt(null, member.id, toMysqlUtcDatetime(latestMs));
  return {
    status: 'ok',
    lastActivityMs: latestMs,
    display: `lastActivityDate=${new Date(latestMs).toISOString()}`
  };
}

async function evaluateTitipanMember(member, context) {
  const { vxService, model, accountModel, nowMs, requestDelayMs } = context;
  const monitoredAccounts = await accountModel.findMonitoredByVipId(member.id);
  const targets =
    monitoredAccounts.length > 0
      ? monitoredAccounts
      : member.trading_account_id
        ? [{ login: member.trading_account_id, balance: null, equity: null, last_activity_at: member.last_activity_at }]
        : [];

  if (targets.length === 0) {
    return { status: 'skip', reason: 'Tidak ada akun trading titipan yang dipantau' };
  }

  let latestMs = null;
  let checkedAny = false;

  for (let i = 0; i < targets.length; i += 1) {
    const dbAcc = targets[i];
    const metaResult = await vxService.findMetaAccountByLogin(dbAcc.login);

    if (metaResult.found && metaResult.account) {
      checkedAny = true;
      const meta = metaResult.account;
      const apiMs = parseUtcTimestamp(meta.lastActivityDate);
      const changed =
        numbersDiffer(dbAcc.balance, meta.balance) ||
        numbersDiffer(dbAcc.equity, meta.equity) ||
        Number(meta.margin || 0) > 0;

      let accMs = apiMs;
      if (accMs === null) {
        if (changed) {
          accMs = nowMs;
        } else {
          accMs =
            parseUtcTimestamp(dbAcc.last_activity_at) ??
            parseUtcTimestamp(member.last_activity_at) ??
            parseUtcTimestamp(member.created_at);
        }
      }

      if (accMs !== null) {
        latestMs = latestMs !== null ? Math.max(latestMs, accMs) : accMs;
      }

      await accountModel.upsertAccount(null, {
        vip_id: member.id,
        login: dbAcc.login,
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
        last_activity_at: accMs !== null ? toMysqlUtcDatetime(accMs) : null
      });
    }

    if (i < targets.length - 1 && requestDelayMs > 0) {
      await sleep(requestDelayMs);
    }
  }

  if (!checkedAny) {
    return { status: 'skip', reason: 'Akun titipan tidak ditemukan/tidak terafiliasi di findByMetaAccount' };
  }

  if (latestMs === null) {
    return { status: 'skip', reason: 'Timestamp aktivitas akun titipan tidak tersedia' };
  }

  await model.updateLastActivityAt(null, member.id, toMysqlUtcDatetime(latestMs));
  return {
    status: 'ok',
    lastActivityMs: latestMs,
    display: `monitoredLogin=${targets.map((t) => t.login).join(',')}, lastActivity=${new Date(latestMs).toISOString()}`
  };
}

/**
 * Check all active VIP claims against Valetax API and revoke VIP role + DB record
 * when lastActivity >= VIP_CRON.inactiveDays (default 14 days).
 *
 * - member_type='asli': checks all trading accounts via findByEmail; keep if ANY account active < 14d.
 * - member_type='titipan': checks ONLY monitored account(s) via findByMetaAccount; revoke if inactive >= 14d.
 */
async function runVipInactivityCheck(deps = {}) {
  if (isJobRunning) {
    logWarn('VIP_CRON', 'Job sebelumnya masih berjalan, melewati eksekusi duplikat.');
    return { skippedRun: true };
  }

  const dbPool = deps.pool || pool;
  const model = deps.valetaxVipModel || valetaxVipModel;
  const accountModel = deps.vipTradingAccountModel || vipTradingAccountModel;
  const vxService = deps.valetaxService || valetaxService;
  const dcService = deps.discordService || discordService;
  const auditFn = deps.audit || audit;
  const nowMs = typeof deps.nowMs === 'number' ? deps.nowMs : Date.now();
  const inactiveDays = typeof deps.inactiveDays === 'number' ? deps.inactiveDays : VIP_CRON.inactiveDays;
  const requestDelayMs = typeof deps.requestDelayMs === 'number' ? deps.requestDelayMs : VIP_CRON.requestDelayMs;
  const thresholdMs = inactiveDays * MS_PER_DAY;

  if (!vxService.isConfigured() || !dcService.isBotConfigured()) {
    logWarn('VIP_CRON', 'Konfigurasi Valetax atau Discord Bot belum lengkap, cron check dilewati.');
    return { skippedRun: true };
  }

  isJobRunning = true;
  const summary = {
    total: 0,
    checked: 0,
    active: 0,
    revoked: 0,
    leftGuildCleaned: 0,
    skipped: 0,
    errors: 0
  };

  const context = {
    dbPool,
    model,
    accountModel,
    vxService,
    dcService,
    auditFn,
    nowMs,
    inactiveDays,
    requestDelayMs,
    summary
  };

  try {
    const members = await model.findAllClaims();
    summary.total = members.length;
    logInfo('VIP_CRON', `Memulai pengecekan aktivitas VIP harian untuk ${members.length} member (batas: ${inactiveDays} hari).`);

    for (let i = 0; i < members.length; i += 1) {
      const member = members[i];

      try {
        const evaluation =
          member.member_type === 'titipan'
            ? await evaluateTitipanMember(member, context)
            : await evaluateAsliMember(member, context);

        summary.checked += 1;

        if (evaluation.status !== 'ok') {
          summary.skipped += 1;
          logWarn(
            'VIP_CRON',
            `Dilewati untuk ${member.email} (type=${member.member_type || 'asli'}, discord_id=${member.discord_id}): ${evaluation.reason}. Role tidak dicabut.`
          );
        } else {
          const elapsedMs = nowMs - evaluation.lastActivityMs;
          const elapsedDays = (elapsedMs / MS_PER_DAY).toFixed(2);

          if (elapsedMs >= thresholdMs) {
            await revokeInactiveMember(member, elapsedDays, evaluation.display, context);
          } else {
            summary.active += 1;
          }
        }
      } catch (memberErr) {
        summary.errors += 1;
        logError(
          'VIP_CRON',
          `Error saat memeriksa member ${member.email} (type=${member.member_type || 'asli'}, discord_id=${member.discord_id}): ${memberErr.message}`
        );
      }

      if (i < members.length - 1 && requestDelayMs > 0) {
        await sleep(requestDelayMs);
      }
    }

    logInfo(
      'VIP_CRON',
      `Selesai: total=${summary.total}, checked=${summary.checked}, active=${summary.active}, revoked=${summary.revoked}, leftGuildCleaned=${summary.leftGuildCleaned}, skipped=${summary.skipped}, errors=${summary.errors}`
    );
    return summary;
  } catch (fatalErr) {
    logError('VIP_CRON', `Gagal menjalankan batch pengecekan VIP: ${fatalErr.message}`);
    throw fatalErr;
  } finally {
    isJobRunning = false;
  }
}

function initVipActivityCron() {
  if (!VIP_CRON.enabled) {
    logInfo('VIP_CRON', 'Daily VIP inactivity cron dinonaktifkan via VIP_CRON_ENABLED=false.');
    return null;
  }

  if (!cron.validate(VIP_CRON.schedule)) {
    logError('VIP_CRON', `Ekspresi cron tidak valid: "${VIP_CRON.schedule}". Cron tidak dijadwalkan.`);
    return null;
  }

  const task = cron.schedule(
    VIP_CRON.schedule,
    () => {
      runVipInactivityCheck().catch((err) => {
        logError('VIP_CRON', `Unhandled cron error: ${err.message}`);
      });
    },
    {
      timezone: VIP_CRON.timezone
    }
  );

  logInfo(
    'VIP_CRON',
    `Daily VIP inactivity cron aktif: schedule="${VIP_CRON.schedule}" tz="${VIP_CRON.timezone}" threshold=${VIP_CRON.inactiveDays}d delay=${VIP_CRON.requestDelayMs}ms`
  );
  return task;
}

module.exports = {
  initVipActivityCron,
  runVipInactivityCheck,
  parseUtcIsoDate: parseUtcTimestamp
};
