const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { JWT_SECRET, isProd, WHATSAPP } = require('../config');
const {
  isValidEmail,
  normalizePhoneNumber,
  normalizeTradingAccountId,
  parseUtcTimestamp,
  toMysqlUtcDatetime
} = require('../lib/validation');
const { audit } = require('../lib/audit');
const { logInfo, logWarn, logError } = require('../lib/logger');
const { issueCsrfCookie } = require('../middleware/csrf');
const valetaxVipModel = require('../models/valetaxVip.model');
const vipTradingAccountModel = require('../models/vipTradingAccount.model');
const discordService = require('../services/discord.service');
const valetaxService = require('../services/valetax.service');
const telegramService = require('../services/telegram.service');

const OAUTH_STATE_COOKIE = 'vip_oauth_state';
const VIP_TOKEN_COOKIE = 'vip_token';

const VIP_COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: isProd,
  maxAge: 30 * 60 * 1000 // 30 minutes
};

const OAUTH_STATE_COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: isProd,
  maxAge: 10 * 60 * 1000 // 10 minutes
};

const CLEAR_VIP_COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: isProd
};

function discordLogin(req, res) {
  if (!discordService.isOAuthConfigured()) {
    logError('VIP_OAUTH', 'Discord OAuth2 belum dikonfigurasi di .env');
    return res.redirect('/?error=not_configured');
  }

  const state = crypto.randomBytes(24).toString('hex');
  res.cookie(OAUTH_STATE_COOKIE, state, OAUTH_STATE_COOKIE_OPTS);

  try {
    const authUrl = discordService.buildAuthorizeUrl(state);
    return res.redirect(authUrl);
  } catch (err) {
    logError('VIP_OAUTH', err.message);
    return res.redirect('/?error=oauth_failed');
  }
}

async function discordCallback(req, res) {
  const { error, code, state } = req.query || {};
  const savedState = req.cookies[OAUTH_STATE_COOKIE];

  res.clearCookie(OAUTH_STATE_COOKIE, CLEAR_VIP_COOKIE_OPTS);

  if (error) {
    logWarn('VIP_OAUTH', `Discord OAuth dibatalkan atau ditolak: ${String(error)}`);
    return res.redirect('/?error=oauth_cancelled');
  }

  const stateValid =
    typeof state === 'string' &&
    typeof savedState === 'string' &&
    state.length > 0 &&
    state.length === savedState.length &&
    crypto.timingSafeEqual(Buffer.from(state, 'utf8'), Buffer.from(savedState, 'utf8'));

  if (!code || typeof code !== 'string' || !stateValid) {
    logWarn('VIP_OAUTH', 'Callback Discord OAuth tidak valid (state mismatch atau code kosong)');
    return res.redirect('/?error=invalid_state');
  }

  try {
    const accessToken = await discordService.exchangeCodeForToken(code);
    const discordUser = await discordService.fetchCurrentUser(accessToken);

    const vipToken = jwt.sign(
      {
        purpose: 'vip_verify',
        discord_id: discordUser.id,
        username: discordUser.username,
        global_name: discordUser.global_name,
        avatar_url: discordUser.avatar_url
      },
      JWT_SECRET,
      { expiresIn: '30m' }
    );

    res.cookie(VIP_TOKEN_COOKIE, vipToken, VIP_COOKIE_OPTS);
    if (!req.cookies.csrf_token) {
      issueCsrfCookie(res);
    }

    logInfo('VIP_OAUTH', `Discord OAuth sukses: ${discordUser.username} (${discordUser.id})`);
    return res.redirect('/');
  } catch (err) {
    logError('VIP_OAUTH', `Gagal memproses callback Discord OAuth: ${err.message}`);
    return res.redirect('/?error=oauth_failed');
  }
}

async function getVipSession(req, res) {
  const token = req.cookies[VIP_TOKEN_COOKIE];
  if (!token) {
    return res.status(401).json({ authenticated: false });
  }

  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch (_) {
    return res.status(401).json({ authenticated: false });
  }

  if (payload?.purpose !== 'vip_verify' || !payload?.discord_id) {
    return res.status(401).json({ authenticated: false });
  }

  const csrfToken = req.cookies.csrf_token || issueCsrfCookie(res);

  let previousClaim = null;
  try {
    previousClaim = await valetaxVipModel.findByDiscordId(String(payload.discord_id));
  } catch (err) {
    logError('VIP_SESSION', `Gagal memeriksa riwayat klaim discord_id: ${err.message}`);
  }

  return res.json({
    authenticated: true,
    csrfToken,
    discord: {
      id: String(payload.discord_id),
      username: payload.username || '',
      global_name: payload.global_name || null,
      avatar_url: payload.avatar_url || null
    },
    previous_claim: previousClaim
      ? {
          email: previousClaim.email,
          created_at: previousClaim.created_at
        }
      : null
  });
}

function vipLogout(req, res) {
  res.clearCookie(VIP_TOKEN_COOKIE, CLEAR_VIP_COOKIE_OPTS);
  return res.json({ success: true });
}

function buildMetaAccountRecord(metaAcc, login, lastActivityAt) {
  return {
    login,
    account_email: metaAcc.ownerEmail || null,
    direct_partner_email: metaAcc.directPartnerEmail || null,
    partner_level: metaAcc.level ?? null,
    account_type: metaAcc.accountType,
    server: metaAcc.server,
    platform: metaAcc.platform,
    currency: metaAcc.currency,
    balance: metaAcc.balance,
    equity: metaAcc.equity,
    is_monitored: 1,
    last_activity_at: lastActivityAt
  };
}

async function resolveAsliAccounts(client, fallbackLogin, lastActivityAt, prefetchedMetaMap = null) {
  const apiAccounts = Array.isArray(client.tradingAccounts) ? client.tradingAccounts : [];
  if (apiAccounts.length > 0) {
    return valetaxService.enrichTradingAccountsWithMeta(apiAccounts, {
      ownerEmailFallback: client.email,
      lastActivityAt,
      prefetchedMetaMap
    });
  }

  return valetaxService.enrichTradingAccountsWithMeta([{ login: fallbackLogin }], {
    ownerEmailFallback: client.email,
    lastActivityAt,
    prefetchedMetaMap
  });
}

async function verifyValetaxVip(req, res) {
  const { email, phone_number, trading_account_id } = req.body || {};
  const emailNorm = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const phoneNorm = normalizePhoneNumber(typeof phone_number === 'string' ? phone_number : '');
  const tradingAccountNorm = normalizeTradingAccountId(trading_account_id);

  if (!isValidEmail(emailNorm)) {
    return res.status(400).json({
      error: 'INVALID_EMAIL',
      message: 'Format email tidak valid. Masukkan alamat email Valetax Anda dengan benar.'
    });
  }

  if (!tradingAccountNorm) {
    return res.status(400).json({
      error: 'INVALID_TRADING_ACCOUNT_ID',
      message: 'ID Trading Account tidak valid. Masukkan nomor login akun trading Valetax Anda (contoh: 2651000320).'
    });
  }

  if (!phoneNorm) {
    return res.status(400).json({
      error: 'INVALID_PHONE_NUMBER',
      message: 'Format nomor telepon tidak valid. Gunakan nomor HP Indonesia aktif (contoh: 081234567890 atau 6281234567890).'
    });
  }

  if (!valetaxService.isConfigured() || !discordService.isBotConfigured()) {
    logError('VIP_VERIFY', 'Konfigurasi VALETAX_API_TOKEN atau DISCORD_BOT_TOKEN/GUILD_ID/VIP_ROLE_ID belum lengkap');
    return res.status(500).json({
      error: 'SERVICE_NOT_CONFIGURED',
      message: 'Layanan verifikasi VIP belum dikonfigurasi lengkap oleh administrator.'
    });
  }

  const discordUser = req.vipDiscord;

  try {
    // 1. Cek cepat duplikasi email input di tb_valetax_vip
    const existingInputClaim = await valetaxVipModel.findByEmail(emailNorm);
    if (existingInputClaim) {
      logWarn(
        'VIP_VERIFY',
        `Penolakan klaim duplikat: email ${emailNorm} sudah pernah dipakai (discord_id lama: ${existingInputClaim.discord_id}, baru: ${discordUser.id})`
      );
      return res.status(409).json({
        error: 'EMAIL_ALREADY_CLAIMED',
        message: 'Email ini sudah pernah digunakan untuk verifikasi VIP dan tidak dapat dipakai lebih dari satu kali.'
      });
    }

    // 2. Alur verifikasi dua arah + Reverse Lookup:
    //    (a) findByEmail(input_email) -> Member Asli ('asli') + lookup findByMetaAccount tiap akun
    //    (b) Jika gagal: findByMetaAccount(input_login) -> ambil real_email -> reverse lookup findByEmail(real_email):
    //        - Jika real_email lolos findByEmail -> Member Asli ('asli') dengan real_email + semua akunnya
    //        - Jika real_email tidak lolos findByEmail -> Member Titipan ('titipan') dengan real_email + 1 akun login
    let memberType = null;
    let officialEmail = null;
    let lastActivityAt = null;
    let accountsToStore = [];

    try {
      const emailResult = await valetaxService.findClientByEmail(emailNorm);
      if (emailResult.found && emailResult.client) {
        memberType = 'asli';
        officialEmail = emailResult.client.email;
        const parsedMs = parseUtcTimestamp(emailResult.client.lastActivityDate);
        lastActivityAt = parsedMs !== null ? toMysqlUtcDatetime(parsedMs) : null;
        accountsToStore = await resolveAsliAccounts(emailResult.client, tradingAccountNorm, lastActivityAt);
      } else {
        const metaResult = await valetaxService.findMetaAccountByLogin(tradingAccountNorm);
        if (metaResult.found && metaResult.account) {
          const metaAcc = metaResult.account;
          const realEmail = metaAcc.ownerEmail;
          officialEmail = realEmail;

          // Reverse lookup pemilik asli ke findByEmail
          const reverseEmailResult = await valetaxService.findClientByEmail(realEmail);
          if (reverseEmailResult.found && reverseEmailResult.client) {
            memberType = 'asli';
            officialEmail = reverseEmailResult.client.email;
            const parsedMs = parseUtcTimestamp(reverseEmailResult.client.lastActivityDate);
            lastActivityAt = parsedMs !== null ? toMysqlUtcDatetime(parsedMs) : null;

            const prefetchedMap = new Map([[tradingAccountNorm, metaAcc]]);
            accountsToStore = await resolveAsliAccounts(
              reverseEmailResult.client,
              tradingAccountNorm,
              lastActivityAt,
              prefetchedMap
            );
          } else {
            memberType = 'titipan';
            const parsedMetaMs = parseUtcTimestamp(metaAcc.lastActivityDate);
            lastActivityAt = toMysqlUtcDatetime(parsedMetaMs !== null ? parsedMetaMs : Date.now());
            accountsToStore = [buildMetaAccountRecord(metaAcc, tradingAccountNorm, lastActivityAt)];
          }
        }
      }
    } catch (valetaxErr) {
      logError('VIP_VERIFY', `Error API Valetax untuk ${emailNorm} / ${tradingAccountNorm}: ${valetaxErr.message}`);
      return res.status(502).json({
        error: 'VALETAX_API_ERROR',
        message: 'Gagal menghubungi server Valetax saat ini. Silakan coba beberapa saat lagi.'
      });
    }

    if (!memberType || !officialEmail) {
      logWarn(
        'VIP_VERIFY',
        `Email & Trading Account tidak terafiliasi di IB Valetax: ${emailNorm} / ${tradingAccountNorm} (discord_id: ${discordUser.id})`
      );
      await audit(req, {
        action: 'VALETAX_VIP_NOT_FOUND',
        event_type: null,
        revocation_reason: 'none',
        email: emailNorm,
        phone_number: phoneNorm,
        trading_account_id: tradingAccountNorm,
        member_type: null,
        discord_id: discordUser.id,
        description: `Verifikasi VIP ditolak (email maupun ID trading account tidak terdaftar di IB Valetax): ${emailNorm} | Acc: ${tradingAccountNorm} | Discord: ${discordUser.username} (${discordUser.id})`
      });
      return res.status(404).json({
        error: 'VALETAX_EMAIL_NOT_FOUND',
        message: 'Email maupun ID Trading Account tidak ditemukan di jaringan IB Valetax. Pastikan akun Anda terdaftar di Valetax di bawah jaringan IB kami.'
      });
    }

    // Pastikan officialEmail (hasil reverse lookup) juga belum pernah diklaim
    if (officialEmail !== emailNorm) {
      const existingOfficialClaim = await valetaxVipModel.findByEmail(officialEmail);
      if (existingOfficialClaim) {
        logWarn(
          'VIP_VERIFY',
          `Penolakan klaim duplikat via reverse lookup: email resmi ${officialEmail} (input: ${emailNorm}) sudah pernah dipakai (discord_id lama: ${existingOfficialClaim.discord_id}, baru: ${discordUser.id})`
        );
        return res.status(409).json({
          error: 'EMAIL_ALREADY_CLAIMED',
          message: 'Akun Valetax pemilik ID Trading ini sudah pernah digunakan untuk verifikasi VIP dan tidak dapat dipakai lebih dari satu kali.'
        });
      }
    }

    // 3. Simpan ke tb_valetax_vip, tb_vip_trading_accounts, & assign role Discord MAS VIP secara atomik
    const conn = await pool.getConnection();
    let txStarted = false;
    try {
      await conn.beginTransaction();
      txStarted = true;

      const vipId = await valetaxVipModel.insertClaim(conn, {
        email: officialEmail,
        phone_number: phoneNorm,
        trading_account_id: tradingAccountNorm,
        member_type: memberType,
        last_activity_at: lastActivityAt,
        discord_id: discordUser.id
      });

      await vipTradingAccountModel.upsertManyForVip(conn, vipId, accountsToStore);

      await discordService.assignVipRole(
        discordUser.id,
        `MAS VIP Valetax verified (${memberType}: ${officialEmail})`
      );

      await conn.commit();
      txStarted = false;
    } catch (txErr) {
      if (txStarted) {
        await conn.rollback().catch(() => {});
      }

      if (txErr.code === 'ER_DUP_ENTRY') {
        logWarn('VIP_VERIFY', `Race condition duplikat email ${officialEmail} ditolak oleh unique key`);
        return res.status(409).json({
          error: 'EMAIL_ALREADY_CLAIMED',
          message: 'Email ini sudah pernah digunakan untuk verifikasi VIP dan tidak dapat dipakai lebih dari satu kali.'
        });
      }

      if (txErr.code === 'DISCORD_NOT_IN_GUILD') {
        logWarn('VIP_VERIFY', `Discord user ${discordUser.id} belum join server guild`);
        return res.status(400).json({
          error: 'DISCORD_NOT_IN_GUILD',
          message: 'Akun Discord Anda belum bergabung di server Modern Analyst Society. Silakan masuk ke server Discord terlebih dahulu, lalu coba verifikasi ulang.'
        });
      }

      if (txErr.code === 'DISCORD_MISSING_PERMISSIONS' || txErr.code === 'DISCORD_BOT_UNAUTHORIZED') {
        logError('VIP_VERIFY', txErr.message);
        return res.status(500).json({
          error: 'DISCORD_ROLE_FAILED',
          message: 'Gagal memberikan role MAS VIP di Discord karena izin bot belum sesuai. Silakan hubungi admin.'
        });
      }

      if (txErr.code === 'DISCORD_RATE_LIMITED' || txErr.code === 'DISCORD_UNAVAILABLE') {
        logError('VIP_VERIFY', txErr.message);
        return res.status(503).json({
          error: 'DISCORD_UNAVAILABLE',
          message: 'Server Discord sedang sibuk atau tidak dapat dihubungi. Silakan coba beberapa saat lagi.'
        });
      }

      throw txErr;
    } finally {
      conn.release();
    }

    logInfo(
      'VIP_VERIFY',
      `Verifikasi MAS VIP berhasil (member_type=${memberType}): ${officialEmail} (input=${emailNorm}) | Acc: ${tradingAccountNorm} (${accountsToStore.length} akun) | ${phoneNorm} -> Discord ${discordUser.username} (${discordUser.id})`
    );
    await audit(req, {
      action: 'VALETAX_VIP_CLAIMED',
      event_type: 'joined',
      revocation_reason: 'none',
      email: officialEmail,
      phone_number: phoneNorm,
      trading_account_id: tradingAccountNorm,
      member_type: memberType,
      discord_id: discordUser.id,
      description: `Role MAS VIP diberikan (member_type=${memberType}) untuk ${officialEmail} (input: ${emailNorm}) | Trading ID: ${tradingAccountNorm} (${accountsToStore.length} akun) | Telp: ${phoneNorm} -> Discord ${discordUser.username} (${discordUser.id})`
    });

    // 4. Buat single-use invite link Telegram & kirim DM Discord berisi Link Button (non-blocking)
    let dmSent = false;
    let dmNote = '';
    try {
      let telegramInviteUrl = null;
      if (telegramService.isConfigured()) {
        try {
          telegramInviteUrl = await telegramService.createSingleUseInviteLink(discordUser.id);
        } catch (tgErr) {
          logError('VIP_TELEGRAM', `Gagal membuat invite link Telegram untuk Discord ${discordUser.id}: ${tgErr.message}`);
        }
      } else {
        logWarn('VIP_TELEGRAM', 'TELEGRAM_BOT_API_TOKEN atau TELEGRAM_VIP_CHAT_ID belum dikonfigurasi');
      }

      const whatsappGroupUrl = WHATSAPP.vipGroupUrl || null;
      if (telegramInviteUrl || whatsappGroupUrl) {
        await discordService.sendVipWelcomeDm(discordUser.id, {
          username: discordUser.username || discordUser.global_name || 'Member',
          telegramInviteUrl,
          whatsappGroupUrl
        });
        dmSent = true;
        logInfo('VIP_DM', `DM undangan Telegram/WhatsApp terkirim ke Discord ${discordUser.username} (${discordUser.id})`);
      } else {
        dmNote = 'Link undangan grup Telegram/WhatsApp belum tersedia saat ini.';
        logWarn('VIP_DM', `Tidak ada link undangan grup yang tersedia untuk dikirim ke ${discordUser.id}`);
      }
    } catch (dmErr) {
      if (dmErr.code === 'DISCORD_DM_CLOSED') {
        dmNote = 'DM Discord Anda sedang tertutup. Aktifkan Direct Messages dari anggota server agar bot dapat mengirimkan undangan grup.';
        logWarn('VIP_DM', `User ${discordUser.username} (${discordUser.id}) menutup DM: ${dmErr.message}`);
      } else {
        dmNote = 'Gagal mengirim DM undangan grup secara otomatis. Silakan hubungi admin untuk mendapatkan akses grup Telegram & WhatsApp.';
        logError('VIP_DM', `Error mengirim DM ke ${discordUser.id}: ${dmErr.message}`);
      }
      await audit(req, {
        action: 'VALETAX_VIP_DM_FAILED',
        event_type: null,
        revocation_reason: 'none',
        email: officialEmail,
        phone_number: phoneNorm,
        trading_account_id: tradingAccountNorm,
        member_type: memberType,
        discord_id: discordUser.id,
        description: `Verifikasi & role VIP berhasil, tetapi DM undangan gagal (${dmErr.code || 'ERR'}): ${dmErr.message}`
      });
    }

    return res.json({
      success: true,
      message: 'Verifikasi berhasil! Role MAS VIP telah diberikan ke akun Discord Anda.',
      email: officialEmail,
      phone_number: phoneNorm,
      trading_account_id: tradingAccountNorm,
      member_type: memberType,
      accounts_count: accountsToStore.length,
      discord_id: discordUser.id,
      dm_sent: dmSent,
      dm_note: dmNote || null
    });
  } catch (err) {
    logError('VIP_VERIFY', `Server error saat verifikasi VIP (${emailNorm}): ${err.message}`);
    return res.status(500).json({
      error: 'SERVER_ERROR',
      message: 'Terjadi kesalahan pada server. Silakan coba lagi nanti.'
    });
  }
}

module.exports = {
  discordLogin,
  discordCallback,
  getVipSession,
  vipLogout,
  verifyValetaxVip
};
