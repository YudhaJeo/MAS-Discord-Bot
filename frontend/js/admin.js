(() => {
  const sessionExpiryEl = document.getElementById('adminSessionExpiry');
  const logoutBtn = document.getElementById('adminLogoutBtn');

  const tabBtnMembers = document.getElementById('tabBtnMembers');
  const tabBtnLogs = document.getElementById('tabBtnLogs');
  const tabPanelMembers = document.getElementById('tabPanelMembers');
  const tabPanelLogs = document.getElementById('tabPanelLogs');

  const membersTotalCount = document.getElementById('membersTotalCount');
  const membersTableBody = document.getElementById('membersTableBody');
  const refreshMembersBtn = document.getElementById('refreshMembersBtn');

  const logsTotalCount = document.getElementById('logsTotalCount');
  const logsTableBody = document.getElementById('logsTableBody');
  const refreshLogsBtn = document.getElementById('refreshLogsBtn');
  const logSearchInput = document.getElementById('logSearchInput');
  const logDatePresetSelect = document.getElementById('logDatePresetSelect');
  const customDateRangeRow = document.getElementById('customDateRangeRow');
  const logDateFromInput = document.getElementById('logDateFromInput');
  const logDateToInput = document.getElementById('logDateToInput');
  const applyCustomDateBtn = document.getElementById('applyCustomDateBtn');
  const logEventTypeSelect = document.getElementById('logEventTypeSelect');
  const logReasonSelect = document.getElementById('logReasonSelect');
  const resetLogFiltersBtn = document.getElementById('resetLogFiltersBtn');

  const deleteModal = document.getElementById('deleteConfirmModal');
  const modalTargetEmail = document.getElementById('modalTargetEmail');
  const modalTargetTradingId = document.getElementById('modalTargetTradingId');
  const modalTargetDiscordId = document.getElementById('modalTargetDiscordId');
  const deleteConfirmEmailInput = document.getElementById('deleteConfirmEmailInput');
  const deleteModalError = document.getElementById('deleteModalError');
  const cancelDeleteBtn = document.getElementById('cancelDeleteBtn');
  const confirmDeleteBtn = document.getElementById('confirmDeleteBtn');

  let cachedCsrfToken = '';
  let pendingDeleteMember = null;
  let searchDebounceTimer = null;

  function getCsrfToken() {
    const match = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]+)/);
    return (match ? decodeURIComponent(match[1]) : '') || cachedCsrfToken;
  }

  function redirectToLogin() {
    window.location.replace('/admin/login');
  }

  function formatDateYmd(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatDateTime(val) {
    if (!val) return '-';
    return String(val).replace('T', ' ').slice(0, 19);
  }

  function createCell(text, className = '') {
    const td = document.createElement('td');
    if (className) td.className = className;
    td.textContent = text == null || text === '' ? '-' : String(text);
    return td;
  }

  function createBadge(text, className) {
    const span = document.createElement('span');
    span.className = `badge ${className}`;
    span.textContent = text;
    return span;
  }

  function setEmptyRow(tbody, colSpan, message) {
    tbody.textContent = '';
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = colSpan;
    td.className = 'muted text-center';
    td.textContent = message;
    tr.appendChild(td);
    tbody.appendChild(tr);
  }

  function switchTab(tabName) {
    const isMembers = tabName === 'members';
    tabBtnMembers.classList.toggle('active', isMembers);
    tabBtnLogs.classList.toggle('active', !isMembers);
    tabBtnMembers.setAttribute('aria-selected', isMembers ? 'true' : 'false');
    tabBtnLogs.setAttribute('aria-selected', !isMembers ? 'true' : 'false');
    tabPanelMembers.classList.toggle('hidden', !isMembers);
    tabPanelLogs.classList.toggle('hidden', isMembers);
  }

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, options);
    if (res.status === 401) {
      if (window.PthToast) PthToast.show('Sesi superadmin telah berakhir. Silakan login ulang.', 'error');
      redirectToLogin();
      throw new Error('ADMIN_UNAUTHORIZED');
    }
    return res;
  }

  async function initAdminSession() {
    try {
      const res = await fetch('/api/admin/me', { method: 'GET' });
      if (!res.ok) {
        redirectToLogin();
        return false;
      }
      const data = await res.json();
      if (!data.authenticated) {
        redirectToLogin();
        return false;
      }
      if (data.csrfToken) cachedCsrfToken = data.csrfToken;
      if (data.expiresAt && sessionExpiryEl) {
        const expStr = new Date(data.expiresAt).toLocaleString('id-ID', {
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit'
        });
        sessionExpiryEl.textContent = `Sesi s/d ${expStr}`;
      }
      return true;
    } catch (_) {
      redirectToLogin();
      return false;
    }
  }

  function openDeleteModal(member) {
    pendingDeleteMember = member;
    modalTargetEmail.textContent = member.email;
    modalTargetTradingId.textContent = member.trading_account_id || '-';
    modalTargetDiscordId.textContent = member.discord_id;
    deleteConfirmEmailInput.value = '';
    deleteModalError.textContent = '';
    deleteModalError.classList.add('hidden');
    confirmDeleteBtn.disabled = true;
    deleteModal.classList.remove('hidden');
    deleteConfirmEmailInput.focus();
  }

  function closeDeleteModal() {
    pendingDeleteMember = null;
    deleteConfirmEmailInput.value = '';
    deleteModalError.classList.add('hidden');
    deleteModal.classList.add('hidden');
  }

  function renderMembers(members) {
    membersTotalCount.textContent = String(members.length);
    if (!members.length) {
      setEmptyRow(membersTableBody, 7, 'Belum ada member VIP yang terdaftar.');
      return;
    }

    membersTableBody.textContent = '';
    for (const m of members) {
      const tr = document.createElement('tr');
      tr.appendChild(createCell(m.id, 'mono'));
      tr.appendChild(createCell(m.email, 'mono'));
      tr.appendChild(createCell(m.phone_number, 'mono'));
      tr.appendChild(createCell(m.trading_account_id, 'mono'));
      tr.appendChild(createCell(m.discord_id, 'mono'));
      tr.appendChild(createCell(formatDateTime(m.created_at), 'mono'));

      const actionTd = document.createElement('td');
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger btn-sm';
      delBtn.textContent = 'Hapus';
      delBtn.addEventListener('click', () => openDeleteModal(m));
      actionTd.appendChild(delBtn);
      tr.appendChild(actionTd);

      membersTableBody.appendChild(tr);
    }
  }

  async function loadMembers() {
    try {
      const res = await apiFetch('/api/admin/members', { method: 'GET' });
      const data = await res.json();
      if (!res.ok) {
        if (window.PthToast) PthToast.show(data.message || 'Gagal memuat member VIP.', 'error');
        return;
      }
      renderMembers(data.members || []);
    } catch (err) {
      if (err.message !== 'ADMIN_UNAUTHORIZED') {
        setEmptyRow(membersTableBody, 7, 'Gagal memuat data member VIP.');
      }
    }
  }

  function getSelectedDateRange() {
    const preset = logDatePresetSelect.value;
    const now = new Date();
    const today = formatDateYmd(now);

    if (preset === 'today') {
      return { dateFrom: today, dateTo: today };
    }
    if (preset === '7d') {
      const from = new Date(now);
      from.setDate(from.getDate() - 6);
      return { dateFrom: formatDateYmd(from), dateTo: today };
    }
    if (preset === '30d') {
      const from = new Date(now);
      from.setDate(from.getDate() - 29);
      return { dateFrom: formatDateYmd(from), dateTo: today };
    }
    if (preset === 'custom') {
      return {
        dateFrom: logDateFromInput.value || '',
        dateTo: logDateToInput.value || ''
      };
    }
    return { dateFrom: '', dateTo: '' };
  }

  async function handleRecover(logEntry, btn) {
    const confirmed = window.confirm(
      `Pulihkan role MAS VIP dan data untuk ${logEntry.email} (Discord ID: ${logEntry.discord_id})?`
    );
    if (!confirmed) return;

    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Memulihkan...';

    try {
      const res = await apiFetch(`/api/admin/logs/${encodeURIComponent(logEntry.id)}/recover`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': getCsrfToken()
        }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (window.PthToast) PthToast.show(data.message || 'Gagal memulihkan member.', 'error');
        return;
      }
      if (window.PthToast) PthToast.show(data.message || 'Member berhasil dipulihkan.', 'success');
      await Promise.all([loadLogs(), loadMembers()]);
    } catch (err) {
      if (err.message !== 'ADMIN_UNAUTHORIZED' && window.PthToast) {
        PthToast.show('Terjadi kesalahan jaringan saat recover.', 'error');
      }
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  function renderEventBadge(eventType) {
    if (eventType === 'joined') return createBadge('Masuk (joined)', 'badge-joined');
    if (eventType === 'revoked') return createBadge('Dicabut (revoked)', 'badge-revoked');
    if (eventType === 'recovered') return createBadge('Dipulihkan (recovered)', 'badge-recovered');
    return createBadge('Lainnya', 'badge-neutral');
  }

  function renderReasonBadge(reason) {
    if (reason === 'admin_manual') return createBadge('admin_manual', 'badge-revoked');
    if (reason === 'system_inactive_14d') return createBadge('system_inactive_14d', 'badge-neutral');
    return createBadge('none', 'badge-neutral');
  }

  function renderLogs(logs) {
    logsTotalCount.textContent = String(logs.length);
    if (!logs.length) {
      setEmptyRow(logsTableBody, 9, 'Tidak ada riwayat log yang sesuai dengan filter.');
      return;
    }

    logsTableBody.textContent = '';
    for (const log of logs) {
      const tr = document.createElement('tr');
      tr.appendChild(createCell(formatDateTime(log.created_at), 'mono'));

      const eventTd = document.createElement('td');
      eventTd.appendChild(renderEventBadge(log.event_type));
      tr.appendChild(eventTd);

      const reasonTd = document.createElement('td');
      reasonTd.appendChild(renderReasonBadge(log.revocation_reason));
      tr.appendChild(reasonTd);

      tr.appendChild(createCell(log.email, 'mono'));
      tr.appendChild(createCell(log.phone_number, 'mono'));
      tr.appendChild(createCell(log.trading_account_id, 'mono'));
      tr.appendChild(createCell(log.discord_id, 'mono'));
      tr.appendChild(createCell(log.description, 'desc-cell'));

      const actionTd = document.createElement('td');
      if (log.event_type === 'revoked' && log.revocation_reason === 'admin_manual') {
        if (log.is_recovered) {
          const badge = createBadge(
            log.recovered_at ? `Direcover (${formatDateTime(log.recovered_at)})` : 'Sudah Direcover',
            'badge-recovered'
          );
          actionTd.appendChild(badge);
        } else {
          const recBtn = document.createElement('button');
          recBtn.type = 'button';
          recBtn.className = 'btn btn-gold btn-sm';
          recBtn.textContent = 'Recover';
          recBtn.addEventListener('click', () => handleRecover(log, recBtn));
          actionTd.appendChild(recBtn);
        }
      } else {
        actionTd.textContent = '-';
        actionTd.className = 'muted';
      }
      tr.appendChild(actionTd);

      logsTableBody.appendChild(tr);
    }
  }

  async function loadLogs() {
    const params = new URLSearchParams();
    const search = logSearchInput.value.trim();
    if (search) params.set('search', search);

    const eventType = logEventTypeSelect.value;
    if (eventType && eventType !== 'all') params.set('event_type', eventType);

    const reason = logReasonSelect.value;
    if (reason && reason !== 'all') params.set('revocation_reason', reason);

    const { dateFrom, dateTo } = getSelectedDateRange();
    if (dateFrom) params.set('date_from', dateFrom);
    if (dateTo) params.set('date_to', dateTo);

    try {
      const res = await apiFetch(`/api/admin/logs?${params.toString()}`, { method: 'GET' });
      const data = await res.json();
      if (!res.ok) {
        if (window.PthToast) PthToast.show(data.message || 'Gagal memuat log.', 'error');
        return;
      }
      renderLogs(data.logs || []);
    } catch (err) {
      if (err.message !== 'ADMIN_UNAUTHORIZED') {
        setEmptyRow(logsTableBody, 9, 'Gagal memuat data log aktivitas.');
      }
    }
  }

  tabBtnMembers?.addEventListener('click', () => switchTab('members'));
  tabBtnLogs?.addEventListener('click', () => switchTab('logs'));

  refreshMembersBtn?.addEventListener('click', loadMembers);
  refreshLogsBtn?.addEventListener('click', loadLogs);

  logSearchInput?.addEventListener('input', () => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(loadLogs, 280);
  });

  logEventTypeSelect?.addEventListener('change', loadLogs);
  logReasonSelect?.addEventListener('change', loadLogs);

  logDatePresetSelect?.addEventListener('change', () => {
    const isCustom = logDatePresetSelect.value === 'custom';
    customDateRangeRow.classList.toggle('hidden', !isCustom);
    if (!isCustom) loadLogs();
  });

  applyCustomDateBtn?.addEventListener('click', loadLogs);

  resetLogFiltersBtn?.addEventListener('click', () => {
    logSearchInput.value = '';
    logDatePresetSelect.value = 'all';
    customDateRangeRow.classList.add('hidden');
    logDateFromInput.value = '';
    logDateToInput.value = '';
    logEventTypeSelect.value = 'all';
    logReasonSelect.value = 'all';
    loadLogs();
  });

  deleteConfirmEmailInput?.addEventListener('input', () => {
    if (!pendingDeleteMember) {
      confirmDeleteBtn.disabled = true;
      return;
    }
    const typed = deleteConfirmEmailInput.value.trim().toLowerCase();
    const target = String(pendingDeleteMember.email).trim().toLowerCase();
    confirmDeleteBtn.disabled = typed !== target;
  });

  cancelDeleteBtn?.addEventListener('click', closeDeleteModal);
  deleteModal?.addEventListener('click', (e) => {
    if (e.target === deleteModal) closeDeleteModal();
  });

  confirmDeleteBtn?.addEventListener('click', async () => {
    if (!pendingDeleteMember) return;
    deleteModalError.classList.add('hidden');

    const origText = confirmDeleteBtn.textContent;
    confirmDeleteBtn.disabled = true;
    confirmDeleteBtn.textContent = 'Menghapus...';

    try {
      const res = await apiFetch(`/api/admin/members/${encodeURIComponent(pendingDeleteMember.id)}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': getCsrfToken()
        },
        body: JSON.stringify({
          confirm_email: deleteConfirmEmailInput.value.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.message || 'Gagal menghapus member.';
        deleteModalError.textContent = msg;
        deleteModalError.classList.remove('hidden');
        confirmDeleteBtn.disabled = false;
        return;
      }

      closeDeleteModal();
      if (window.PthToast) PthToast.show(data.message || 'Member berhasil dihapus.', 'success');
      await Promise.all([loadMembers(), loadLogs()]);
    } catch (err) {
      if (err.message !== 'ADMIN_UNAUTHORIZED') {
        deleteModalError.textContent = 'Terjadi kesalahan jaringan saat menghapus member.';
        deleteModalError.classList.remove('hidden');
        confirmDeleteBtn.disabled = false;
      }
    } finally {
      confirmDeleteBtn.textContent = origText;
    }
  });

  logoutBtn?.addEventListener('click', async () => {
    try {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': getCsrfToken()
        }
      });
    } catch (_) {
      // Ignore network errors on logout
    }
    redirectToLogin();
  });

  (async () => {
    const ok = await initAdminSession();
    if (!ok) return;
    await Promise.all([loadMembers(), loadLogs()]);
  })();
})();
