(() => {
  const OAUTH_ERROR_MESSAGES = {
    oauth_cancelled: 'Login Discord dibatalkan. Silakan klik tombol Login with Discord untuk mencoba lagi.',
    invalid_state: 'Sesi otentikasi Discord tidak valid atau kedaluwarsa. Silakan klik Login with Discord lagi.',
    oauth_failed: 'Gagal terhubung ke Discord OAuth2. Silakan coba lagi beberapa saat lagi.',
    not_configured: 'Integrasi Discord OAuth2 belum dikonfigurasi di server. Silakan hubungi admin.'
  };

  const loadingSection = document.getElementById('vipLoadingSection');
  const loginSection = document.getElementById('vipLoginSection');
  const formSection = document.getElementById('vipFormSection');
  const successSection = document.getElementById('vipSuccessSection');

  const stepBadge1 = document.getElementById('stepBadge1');
  const stepBadge2 = document.getElementById('stepBadge2');
  const stepBadge3 = document.getElementById('stepBadge3');

  const oauthErrorBox = document.getElementById('oauthErrorBox');
  const previousClaimBox = document.getElementById('previousClaimBox');
  const verifyErrorBox = document.getElementById('verifyErrorBox');

  const discordAvatar = document.getElementById('discordAvatar');
  const discordDisplayName = document.getElementById('discordDisplayName');
  const discordMeta = document.getElementById('discordMeta');
  const switchAccountBtn = document.getElementById('vipSwitchAccountBtn');

  const verifyForm = document.getElementById('vipVerifyForm');
  const emailInput = document.getElementById('valetaxEmailInput');
  const tradingAccountInput = document.getElementById('tradingAccountInput');
  const phoneInput = document.getElementById('phoneNumberInput');
  const submitBtn = document.getElementById('vipSubmitBtn');

  const successMessageEl = document.getElementById('vipSuccessMessage');
  const successDiscordUserEl = document.getElementById('successDiscordUser');
  const successDiscordIdEl = document.getElementById('successDiscordId');
  const successEmailEl = document.getElementById('successEmail');
  const successTradingAccountEl = document.getElementById('successTradingAccount');
  const successPhoneEl = document.getElementById('successPhoneNumber');
  const dmStatusAlertEl = document.getElementById('dmStatusAlert');

  let cachedCsrfToken = '';
  let currentDiscord = null;

  function getCsrfToken() {
    const match = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]+)/);
    return (match ? decodeURIComponent(match[1]) : '') || cachedCsrfToken;
  }

  function showSection(name) {
    loadingSection.classList.toggle('hidden', name !== 'loading');
    loginSection.classList.toggle('hidden', name !== 'login');
    formSection.classList.toggle('hidden', name !== 'form');
    successSection.classList.toggle('hidden', name !== 'success');

    stepBadge1.classList.remove('active', 'done');
    stepBadge2.classList.remove('active', 'done');
    stepBadge3.classList.remove('active', 'done');

    if (name === 'login') {
      stepBadge1.classList.add('active');
    } else if (name === 'form') {
      stepBadge1.classList.add('done');
      stepBadge2.classList.add('active');
    } else if (name === 'success') {
      stepBadge1.classList.add('done');
      stepBadge2.classList.add('done');
      stepBadge3.classList.add('done');
    }
  }

  function showOAuthErrorFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const errCode = params.get('error');
    if (errCode && OAUTH_ERROR_MESSAGES[errCode]) {
      oauthErrorBox.textContent = OAUTH_ERROR_MESSAGES[errCode];
      oauthErrorBox.classList.remove('hidden');
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (errCode) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }

  function renderDiscordProfile(discord, previousClaim) {
    currentDiscord = discord;
    const displayName = discord.global_name || discord.username || 'Discord User';
    discordDisplayName.textContent = displayName;
    discordMeta.textContent = `@${discord.username} • ID: ${discord.id}`;

    if (discord.avatar_url) {
      discordAvatar.src = discord.avatar_url;
    } else {
      discordAvatar.src = '/assets/logo.png';
    }

    if (previousClaim && previousClaim.email) {
      previousClaimBox.textContent =
        `Catatan: Akun Discord ini sebelumnya sudah pernah melakukan verifikasi VIP menggunakan email ${previousClaim.email}.`;
      previousClaimBox.classList.remove('hidden');
    } else {
      previousClaimBox.classList.add('hidden');
    }
  }

  async function initSession() {
    showOAuthErrorFromUrl();
    showSection('loading');

    try {
      const res = await fetch('/api/vip/me', { method: 'GET' });
      if (!res.ok) {
        showSection('login');
        return;
      }
      const data = await res.json();
      if (!data.authenticated || !data.discord) {
        showSection('login');
        return;
      }
      if (data.csrfToken) {
        cachedCsrfToken = data.csrfToken;
      }
      renderDiscordProfile(data.discord, data.previous_claim);
      showSection('form');
    } catch (_) {
      oauthErrorBox.textContent = 'Tidak dapat terhubung ke server. Muat ulang halaman ini.';
      oauthErrorBox.classList.remove('hidden');
      showSection('login');
    }
  }

  switchAccountBtn?.addEventListener('click', async () => {
    switchAccountBtn.disabled = true;
    try {
      await fetch('/api/vip/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': getCsrfToken()
        }
      });
    } catch (_) {
      // Ignore network error on logout and reset UI
    } finally {
      switchAccountBtn.disabled = false;
      currentDiscord = null;
      verifyErrorBox.classList.add('hidden');
      oauthErrorBox.classList.add('hidden');
      showSection('login');
    }
  });

  verifyForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    verifyErrorBox.classList.add('hidden');
    verifyErrorBox.textContent = '';

    const email = emailInput.value.trim().toLowerCase();
    const tradingAccountId = tradingAccountInput ? tradingAccountInput.value.trim() : '';
    const phoneNumber = phoneInput ? phoneInput.value.trim() : '';
    if (!email) {
      verifyErrorBox.textContent = 'Masukkan alamat email akun Valetax Anda.';
      verifyErrorBox.classList.remove('hidden');
      emailInput.focus();
      return;
    }

    if (!tradingAccountId) {
      verifyErrorBox.textContent = 'Masukkan ID Trading Account Valetax Anda.';
      verifyErrorBox.classList.remove('hidden');
      tradingAccountInput?.focus();
      return;
    }

    if (!phoneNumber) {
      verifyErrorBox.textContent = 'Masukkan nomor WhatsApp / telepon aktif Anda.';
      verifyErrorBox.classList.remove('hidden');
      phoneInput?.focus();
      return;
    }

    const origBtnText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Memverifikasi...';

    try {
      const res = await fetch('/api/vip/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': getCsrfToken()
        },
        body: JSON.stringify({
          email,
          trading_account_id: tradingAccountId,
          phone_number: phoneNumber
        })
      });

      const data = await res.json().catch(() => ({}));

      if (res.status === 401) {
        if (window.PthToast) {
          PthToast.show(data.error || 'Sesi Discord berakhir, silakan login ulang.', 'error');
        }
        oauthErrorBox.textContent = data.error || 'Sesi Discord berakhir. Silakan Login with Discord ulang.';
        oauthErrorBox.classList.remove('hidden');
        showSection('login');
        return;
      }

      if (!res.ok) {
        const msg = data.message || data.error || 'Verifikasi gagal. Silakan periksa kembali email Anda.';
        verifyErrorBox.textContent = msg;
        verifyErrorBox.classList.remove('hidden');
        if (window.PthToast) {
          PthToast.show(msg, 'error');
        }
        return;
      }

      const displayUser = currentDiscord
        ? `${currentDiscord.global_name || currentDiscord.username} (@${currentDiscord.username})`
        : '-';
      successMessageEl.textContent =
        data.message || 'Verifikasi berhasil! Role MAS VIP telah diberikan ke akun Discord Anda.';
      successDiscordUserEl.textContent = displayUser;
      successDiscordIdEl.textContent = data.discord_id || currentDiscord?.id || '-';
      successEmailEl.textContent = data.email || email;
      if (successTradingAccountEl) {
        successTradingAccountEl.textContent = data.trading_account_id || tradingAccountId;
      }
      if (successPhoneEl) {
        successPhoneEl.textContent = data.phone_number || phoneNumber;
      }
      if (dmStatusAlertEl) {
        if (data.dm_sent) {
          dmStatusAlertEl.className = 'vip-alert vip-alert-info';
          dmStatusAlertEl.innerHTML =
            'Cek <strong>Direct Message (DM) Discord</strong> Anda — bot telah mengirimkan tombol akses grup Telegram (sekali pakai) dan WhatsApp VIP.';
        } else {
          dmStatusAlertEl.className = 'vip-alert vip-alert-error';
          dmStatusAlertEl.textContent =
            data.dm_note ||
            'Role VIP sudah aktif, tetapi bot tidak dapat mengirim DM ke akun Discord Anda (pastikan DM dari anggota server aktif).';
        }
      }

      if (window.PthToast) {
        PthToast.show('Verifikasi berhasil! Role MAS VIP telah aktif.', 'success');
      }

      showSection('success');
    } catch (_) {
      const errText = 'Terjadi kesalahan jaringan saat menghubungi server. Silakan coba lagi.';
      verifyErrorBox.textContent = errText;
      verifyErrorBox.classList.remove('hidden');
      if (window.PthToast) {
        PthToast.show(errText, 'error');
      }
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = origBtnText;
    }
  });

  initSession();
})();
