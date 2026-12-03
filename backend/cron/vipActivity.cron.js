const cron = require('node-cron');
const pool = require('../config/db');
const { VIP_CRON } = require('../config');
const { audit } = require('../lib/audit');
const { logInfo, logWarn, logError } = require('../lib/logger');
const valetaxVipModel = require('../models/valetaxVip.model');
const valetaxService = require('../services/valetax.service');
const discordService = require('../services/discord.service');

const MS_PER_DAY = 24 * 60 * 60 * 1000;
let isJobRunning = false;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Parse a UTC ISO-8601 timestamp safely. If timezone suffix is omitted on an ISO datetime,
 * treat it explicitly as UTC by appending `Z`.
 * @param {unknown} value
 * @returns {number | null} Epoch milliseconds or null if invalid
 */
function parseUtcIsoDate(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const hasTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed);
  const isoString = hasTime ? `${trimmed}Z` : trimmed;
  const parsed = Date.parse(isoString);

  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Check all active VIP claims against Valetax API and revoke VIP role + DB record
 * when lastActivityDate is >= VIP_CRON.inactiveDays (default 14 days).
 *
 * Accepts optional dependency overrides for deterministic unit testing.
 */
async function runVipInactivityCheck(deps = {}) {
  if (isJobRunning) {
    logWarn('VIP_CRON', 'Job sebelumnya masih berjalan, melewati eksekusi duplikat.');
    return { skippedRun: true };
  }

  const dbPool = deps.pool || pool;
  const model = deps.valetaxVipModel || valetaxVipModel;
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

  try {
    const members = await model.findAllClaims();
    summary.total = members.length;
    logInfo('VIP_CRON', `Memulai pengecekan aktivitas VIP harian untuk ${members.length} member (batas: ${inactiveDays} hari).`);

    for (let i = 0; i < members.length; i += 1) {
      const member = members[i];

      try {
        const valetaxResult = await vxService.findClientByEmail(member.email);
        summary.checked += 1;

        if (!valetaxResult.found || !valetaxResult.client) {
          summary.skipped += 1;
          logWarn(
            'VIP_CRON',
            `Data Valetax tidak ditemukan (${valetaxResult.reason || 'UNKNOWN'}) untuk ${member.email} (discord_id: ${member.discord_id}). Role tidak dicabut.`
          );
        } else {
          const lastActivityRaw = valetaxResult.client.lastActivityDate;
          const lastActivityMs = parseUtcIsoDate(lastActivityRaw);

          if (lastActivityMs === null) {
            summary.skipped += 1;
            logWarn(
              'VIP_CRON',
              `lastActivityDate tidak valid/kosong (${String(lastActivityRaw)}) untuk ${member.email} (discord_id: ${member.discord_id}). Role tidak dicabut.`
            );
          } else {
            const elapsedMs = nowMs - lastActivityMs;
            const elapsedDays = (elapsedMs / MS_PER_DAY).toFixed(2);

            if (elapsedMs >= thresholdMs) {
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
                    `Valetax inactive ${elapsedDays} days (>= ${inactiveDays} days)`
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

                if (leftGuild) {
                  summary.leftGuildCleaned += 1;
                  logWarn(
                    'VIP_CRON',
                    `User ${member.discord_id} sudah keluar dari server Discord; data ${member.email} dihapus dari DB (inaktif ${elapsedDays} hari).`
                  );
                  await auditFn(null, {
                    action: 'VALETAX_VIP_LEFT_GUILD_CLEANUP',
                    event_type: 'revoked',
                    revocation_reason: 'system_inactive_14d',
                    email: member.email,
                    phone_number: member.phone_number || null,
                    trading_account_id: member.trading_account_id || null,
                    discord_id: member.discord_id,
                    description: `Data verifikasi VIP (${member.email}) dihapus karena inaktif ${elapsedDays} hari (lastActivityDate=${lastActivityRaw}) dan user sudah keluar dari server Discord.`
                  });
                } else {
                  summary.revoked += 1;
                  logInfo(
                    'VIP_CRON',
                    `Role VIP dicabut & data dihapus: ${member.email} -> Discord ${member.discord_id} (inaktif ${elapsedDays} hari, lastActivityDate=${lastActivityRaw})`
                  );
                  await auditFn(null, {
                    action: 'VALETAX_VIP_INACTIVE_REVOKED',
                    event_type: 'revoked',
                    revocation_reason: 'system_inactive_14d',
                    email: member.email,
                    phone_number: member.phone_number || null,
                    trading_account_id: member.trading_account_id || null,
                    discord_id: member.discord_id,
                    description: `Role MAS VIP dicabut dan data (${member.email}) dihapus otomatis karena tidak aktif selama ${elapsedDays} hari (>= ${inactiveDays} hari). lastActivityDate=${lastActivityRaw}`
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
            } else {
              summary.active += 1;
            }
          }
        }
      } catch (memberErr) {
        summary.errors += 1;
        logError(
          'VIP_CRON',
          `Error saat memeriksa member ${member.email} (discord_id: ${member.discord_id}): ${memberErr.message}`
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
  parseUtcIsoDate
};
