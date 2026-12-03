(() => {
  const form = document.getElementById('adminLoginForm');
  const passwordInput = document.getElementById('adminPasswordInput');
  const errorBox = document.getElementById('adminLoginError');
  const submitBtn = document.getElementById('adminLoginBtn');

  async function checkExistingSession() {
    try {
      const res = await fetch('/api/admin/me', { method: 'GET' });
      if (res.ok) {
        const data = await res.json();
        if (data.authenticated) {
          window.location.replace('/admin');
        }
      }
    } catch (_) {
      // Ignore check failure on login page
    }
  }

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.classList.add('hidden');
    errorBox.textContent = '';

    const password = passwordInput.value;
    if (!password) {
      errorBox.textContent = 'Password superadmin wajib diisi.';
      errorBox.classList.remove('hidden');
      passwordInput.focus();
      return;
    }

    const origText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Memeriksa...';

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.message || data.error || 'Login gagal.';
        errorBox.textContent = msg;
        errorBox.classList.remove('hidden');
        if (window.PthToast) PthToast.show(msg, 'error');
        passwordInput.select();
        return;
      }

      if (window.PthToast) PthToast.show('Login superadmin berhasil.', 'success');
      window.location.replace('/admin');
    } catch (_) {
      const msg = 'Gagal terhubung ke server. Silakan coba lagi.';
      errorBox.textContent = msg;
      errorBox.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = origText;
    }
  });

  checkExistingSession();
})();
