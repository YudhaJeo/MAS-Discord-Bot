const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { JWT_SECRET, isProd } = require('../config');
const { isValidEmail } = require('../lib/validation');
const { audit } = require('../lib/audit');
const { logInfo, logWarn, logError } = require('../lib/logger');
const { issueCsrfCookie } = require('../middleware/csrf');
const valetaxVipModel = require('../models/valetaxVip.model');
const discordService = require('../services/discord.service');
const valetaxService = require('../services/valetax.service');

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
    return res.redirect('/vip-verify.html?error=not_configured');
  }

  const state = crypto.randomBytes(24).toString('hex');
  res.cookie(OAUTH_STATE_COOKIE, state, OAUTH_STATE_COOKIE_OPTS);

  try {
    const authUrl = discordService.buildAuthorizeUrl(state);
    return res.redirect(authUrl);
  } catch (err) {
    logError('VIP_OAUTH', err.message);
    return res.redirect('/vip-verify.html?error=oauth_failed');
  }
}

async function discordCallback(req, res) {
  const { error, code, state } = req.query || {};
  const savedState = req.cookies[OAUTH_STATE_COOKIE];

  res.clearCookie(OAUTH_STATE_COOKIE, CLEAR_VIP_COOKIE_OPTS);

  if (error) {
    logWarn('VIP_OAUTH', `Discord OAuth dibatalkan atau ditolak: ${String(error)}`);
    return res.redirect('/vip-verify.html?error=oauth_cancelled');
  }

  const stateValid =
    typeof state === 'string' &&
    typeof savedState === 'string' &&
    state.length > 0 &&
    state.length === savedState.length &&
    crypto.timingSafeEqual(Buffer.from(state, 'utf8'), Buffer.from(savedState, 'utf8'));

  if (!code || typeof code !== 'string' || !stateValid) {
    logWarn('VIP_OAUTH', 'Callback Discord OAuth tidak valid (state mismatch atau code kosong)');
    return res.redirect('/vip-verify.html?error=invalid_state');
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
    return res.redirect('/vip-verify.html');
  } catch (err) {
    logError('VIP_OAUTH', `Gagal memproses callback Discord OAuth: ${err.message}`);
    return res.redirect('/vip-verify.html?error=oauth_failed');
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

async function verifyValetaxVip(req, res) {
  const { email } = req.body || {};
  const emailNorm = typeof email === 'string' ? email.trim().toLowerCase() : '';

  if (!isValidEmail(emailNorm)) {
    return res.status(400).json({
      error: 'INVALID_EMAIL',
      message: 'Format email tidak valid. Masukkan alamat email Valetax Anda dengan benar.'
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
    // 1. Cek terlebih dahulu di tb_valetax_vip apakah email sudah pernah diklaim
    const existingClaim = await valetaxVipModel.findByEmail(emailNorm);
    if (existingClaim) {
      logWarn(
        'VIP_VERIFY',
        `Penolakan klaim duplikat: email ${emailNorm} sudah pernah dipakai (discord_id lama: ${existingClaim.discord_id}, baru: ${discordUser.id})`
      );
      return res.status(409).json({
        error: 'EMAIL_ALREADY_CLAIMED',
        message: 'Email ini sudah pernah digunakan untuk verifikasi VIP dan tidak dapat dipakai lebih dari satu kali.'
      });
    }

    // 2. Cek ke API Partner Valetax
    let valetaxResult;
    try {
      valetaxResult = await valetaxService.findClientByEmail(emailNorm);
    } catch (valetaxErr) {
      logError('VIP_VERIFY', `Error API Valetax untuk ${emailNorm}: ${valetaxErr.message}`);
      return res.status(502).json({
        error: 'VALETAX_API_ERROR',
        message: 'Gagal menghubungi server Valetax saat ini. Silakan coba beberapa saat lagi.'
      });
    }

    if (!valetaxResult.found) {
      logWarn('VIP_VERIFY', `Email tidak ditemukan di IB Valetax: ${emailNorm} (discord_id: ${discordUser.id})`);
      await audit(req, {
        id_user: null,
        action: 'VALETAX_VIP_NOT_FOUND',
        description: `Verifikasi VIP ditolak (email tidak terdaftar di IB Valetax): ${emailNorm} | Discord: ${discordUser.username} (${discordUser.id})`
      });
      return res.status(404).json({
        error: 'VALETAX_EMAIL_NOT_FOUND',
        message: 'Email tidak ditemukan di jaringan IB Valetax. Pastikan email tersebut terdaftar di Valetax di bawah jaringan IB kami.'
      });
    }

    // 3. Simpan ke tb_valetax_vip & assign role Discord MAS VIP secara atomik via transaksi
    const conn = await pool.getConnection();
    let txStarted = false;
    try {
      await conn.beginTransaction();
      txStarted = true;

      await valetaxVipModel.insertClaim(conn, {
        email: emailNorm,
        discord_id: discordUser.id
      });

      await discordService.assignVipRole(
        discordUser.id,
        `MAS VIP Valetax verified (${emailNorm})`
      );

      await conn.commit();
      txStarted = false;
    } catch (txErr) {
      if (txStarted) {
        await conn.rollback().catch(() => {});
      }

      if (txErr.code === 'ER_DUP_ENTRY') {
        logWarn('VIP_VERIFY', `Race condition duplikat email ${emailNorm} ditolak oleh unique key`);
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
      `Verifikasi MAS VIP berhasil: ${emailNorm} -> Discord ${discordUser.username} (${discordUser.id})`
    );
    await audit(req, {
      id_user: null,
      action: 'VALETAX_VIP_CLAIMED',
      description: `Role MAS VIP diberikan untuk email ${emailNorm} -> Discord ${discordUser.username} (${discordUser.id})`
    });

    return res.json({
      success: true,
      message: 'Verifikasi berhasil! Role MAS VIP telah diberikan ke akun Discord Anda.',
      email: emailNorm,
      discord_id: discordUser.id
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
