(() => {
  const sessionExpiryEl = document.getElementById('adminSessionExpiry');
  const logoutBtn = document.getElementById('adminLogoutBtn');
  const systemHealthStrip = document.getElementById('systemHealthStrip');

  const kpiTotalActive = document.getElementById('kpiTotalActive');
  const kpiMemberBreakdown = document.getElementById('kpiMemberBreakdown');
  const kpiTotalBalance = document.getElementById('kpiTotalBalance');
  const kpiAccountsSub = document.getElementById('kpiAccountsSub');
  const kpiAtRisk = document.getElementById('kpiAtRisk');
  const kpiActivitySub = document.getElementById('kpiActivitySub');
  const kpiJoined7d = document.getElementById('kpiJoined7d');
  const kpiAuditSub = document.getElementById('kpiAuditSub');

  const tabBtnMembers = document.getElementById('tabBtnMembers');
  const tabBtnLogs = document.getElementById('tabBtnLogs');
  const tabPanelMembers = document.getElementById('tabPanelMembers');
  const tabPanelLogs = document.getElementById('tabPanelLogs');

  const membersTotalCount = document.getElementById('membersTotalCount');
  const membersTableBody = document.getElementById('membersTableBody');
  const refreshMembersBtn = document.getElementById('refreshMembersBtn');
  const toggleAllAccountsBtn = document.getElementById('toggleAllAccountsBtn');
  const memberSearchInput = document.getElementById('memberSearchInput');
  const memberTypeFilterSelect = document.getElementById('memberTypeFilterSelect');
  const resetMemberFiltersBtn = document.getElementById('resetMemberFiltersBtn');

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
  const modalTargetType = document.getElementById('modalTargetType');
  const modalTargetTradingId = document.getElementById('modalTargetTradingId');
  const modalTargetDiscordId = document.getElementById('modalTargetDiscordId');
  const deleteConfirmEmailInput = document.getElementById('deleteConfirmEmailInput');
  const deleteModalError = document.getElementById('deleteModalError');
  const cancelDeleteBtn = document.getElementById('cancelDeleteBtn');
  const confirmDeleteBtn = document.getElementById('confirmDeleteBtn');

  let cachedCsrfToken = '';
  let allMembers = [];
  let expandedMemberIds = new Set();
  let addFormMemberIds = new Set();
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

  function formatUsd(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '$0.00';
    return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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

  function renderHealthStrip(sys) {
    if (!systemHealthStrip || !sys) return;
    systemHealthStrip.textContent = '';

    const items = [
      {
        label: sys.cron_enabled
          ? `Cron Sync: ${sys.cron_schedule} (${sys.cron_timezone}) • Batas ${sys.inactive_days_limit}h`
          : 'Cron Sync: Nonaktif',
        state: sys.cron_enabled ? 'ok' : 'warn'
      },
      { label: sys.valetax_ready ? 'Valetax Partner API: Ready' : 'Valetax API: Missing', state: sys.valetax_ready ? 'ok' : 'err' },
      { label: sys.discord_bot_ready ? 'Discord Bot: Ready' : 'Discord Bot: Incomplete', state: sys.discord_bot_ready ? 'ok' : 'err' },
      { label: sys.telegram_ready ? 'Telegram Invite: Ready' : 'Telegram: Incomplete', state: sys.telegram_ready ? 'ok' : 'warn' },
      { label: sys.whatsapp_ready ? 'WhatsApp VIP: Ready' : 'WhatsApp: Missing', state: sys.whatsapp_ready ? 'ok' : 'warn' }
    ];

    for (const item of items) {
      const pill = document.createElement('span');
      pill.className = `health-pill ${item.state}`;
      const dot = document.createElement('span');
      dot.className = 'health-dot';
      const txt = document.createElement('span');
      txt.textContent = item.label;
      pill.appendChild(dot);
      pill.appendChild(txt);
      systemHealthStrip.appendChild(pill);
    }
  }

  function renderKpis(stats) {
    if (!stats) return;
    kpiTotalActive.textContent = String(stats.total_active ?? 0);
    kpiMemberBreakdown.textContent = `Asli: ${stats.asli_count ?? 0}  •  Titipan: ${stats.titipan_count ?? 0}`;

    kpiTotalBalance.textContent = formatUsd(stats.total_balance ?? 0);
    kpiAccountsSub.textContent = `${stats.total_accounts ?? 0} akun trading terpantau`;

    const riskTotal = (stats.approaching_inactive_count ?? 0) + (stats.inactive_count ?? 0);
    kpiAtRisk.textContent = String(riskTotal);
    kpiActivitySub.textContent = `Hampir pasif (10-13h): ${stats.approaching_inactive_count ?? 0}  •  >=14h: ${stats.inactive_count ?? 0}`;

    kpiJoined7d.textContent = `+${stats.joined_7d ?? 0} (7h)`;
    kpiAuditSub.textContent = `Admin: ${stats.revoked_admin_total ?? 0}  •  Auto-14h: ${stats.revoked_cron_total ?? 0}  •  Recover: ${stats.recovered_total ?? 0}`;
  }

  function openDeleteModal(member) {
    pendingDeleteMember = member;
    modalTargetEmail.textContent = member.email;
    modalTargetType.textContent = member.member_type || 'asli';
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

  function renderMemberTypeBadge(memberType) {
    if (memberType === 'titipan') {
      return createBadge('Titipan', 'badge-titipan');
    }
    return createBadge('Asli', 'badge-asli');
  }

  function renderActivityStatus(m) {
    const td = document.createElement('td');
    if (m.inactive_days == null) {
      td.appendChild(createBadge('Belum tersedia', 'badge-neutral'));
      if (m.last_activity_at) {
        const sub = document.createElement('div');
        sub.className = 'sub-meta mono';
        sub.textContent = formatDateTime(m.last_activity_at);
        td.appendChild(sub);
      }
      return td;
    }

    let badgeClass = 'badge-joined';
    if (m.inactive_days >= 14) badgeClass = 'badge-revoked';
    else if (m.inactive_days >= 10) badgeClass = 'badge-warn';

    const label = m.inactive_days === 0 ? 'Aktif hari ini' : `${m.inactive_days} hari lalu`;
    td.appendChild(createBadge(label, badgeClass));

    const sub = document.createElement('div');
    sub.className = 'sub-meta mono';
    sub.textContent = `${formatDateTime(m.last_activity_at)} UTC`;
    td.appendChild(sub);
    return td;
  }

  function buildAccountDetailRow(member) {
    const detailTr = document.createElement('tr');
    detailTr.className = 'account-detail-row';

    const detailTd = document.createElement('td');
    detailTd.colSpan = 7;

    const wrap = document.createElement('div');
    wrap.className = 'account-detail-wrap';

    const hdr = document.createElement('div');
    hdr.className = 'account-detail-header';
    const hdrTitle = document.createElement('span');
    const accList = Array.isArray(member.accounts) ? member.accounts : [];
    hdrTitle.textContent = `Rincian Akun Trading Terpantau — ${member.email} (${accList.length} akun)`;

    const hdrRight = document.createElement('div');
    hdrRight.className = 'account-detail-header-right';
    const hdrMeta = document.createElement('span');
    hdrMeta.textContent = `Total Balance: ${formatUsd(member.total_balance ?? 0)}`;

    const toggleAddBtn = document.createElement('button');
    toggleAddBtn.type = 'button';
    toggleAddBtn.className = 'btn btn-gold btn-sm';
    const isAddOpen = addFormMemberIds.has(member.id);
    toggleAddBtn.textContent = isAddOpen ? 'Tutup Form' : '+ Tambah Akun';

    hdrRight.appendChild(hdrMeta);
    hdrRight.appendChild(toggleAddBtn);
    hdr.appendChild(hdrTitle);
    hdr.appendChild(hdrRight);
    wrap.appendChild(hdr);

    // Inline form for adding a new trading account
    const addForm = document.createElement('form');
    addForm.className = isAddOpen ? 'add-account-bar' : 'add-account-bar hidden';

    const loginInput = document.createElement('input');
    loginInput.type = 'text';
    loginInput.className = 'field';
    loginInput.placeholder = 'ID Trading (cth: 2651000320)';
    loginInput.autocomplete = 'off';
    loginInput.spellcheck = false;

    const saveBtn = document.createElement('button');
    saveBtn.type = 'submit';
    saveBtn.className = 'btn btn-gold btn-sm';
    saveBtn.textContent = 'Simpan';

    const cancelAddBtn = document.createElement('button');
    cancelAddBtn.type = 'button';
    cancelAddBtn.className = 'btn btn-ghost btn-sm';
    cancelAddBtn.textContent = 'Batal';

    const addErrBox = document.createElement('div');
    addErrBox.className = 'add-account-err hidden';

    toggleAddBtn.addEventListener('click', () => {
      if (addFormMemberIds.has(member.id)) {
        addFormMemberIds.delete(member.id);
        addForm.classList.add('hidden');
        toggleAddBtn.textContent = '+ Tambah Akun';
      } else {
        addFormMemberIds.add(member.id);
        addForm.classList.remove('hidden');
        toggleAddBtn.textContent = 'Tutup Form';
        loginInput.focus();
      }
    });

    cancelAddBtn.addEventListener('click', () => {
      addFormMemberIds.delete(member.id);
      loginInput.value = '';
      addErrBox.classList.add('hidden');
      addForm.classList.add('hidden');
      toggleAddBtn.textContent = '+ Tambah Akun';
    });

    addForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      addErrBox.classList.add('hidden');
      addErrBox.textContent = '';

      const login = loginInput.value.trim();
      if (!login) {
        addErrBox.textContent = 'Masukkan nomor ID Trading Account terlebih dahulu.';
        addErrBox.classList.remove('hidden');
        loginInput.focus();
        return;
      }

      const origText = saveBtn.textContent;
      saveBtn.disabled = true;
      loginInput.disabled = true;
      saveBtn.textContent = 'Memvalidasi...';

      try {
        const res = await apiFetch(`/api/admin/members/${encodeURIComponent(member.id)}/accounts`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': getCsrfToken()
          },
          body: JSON.stringify({ login })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg = data.message || data.error || 'Gagal menambahkan akun trading.';
          addErrBox.textContent = msg;
          addErrBox.classList.remove('hidden');
          if (window.PthToast) PthToast.show(msg, 'error');
          return;
        }

        addFormMemberIds.delete(member.id);
        expandedMemberIds.add(member.id);
        const ibInfo = data.account?.direct_partner_email ? ` (IB: ${data.account.direct_partner_email})` : '';
        if (window.PthToast) {
          PthToast.show(data.message || `Akun trading ${login} berhasil ditambahkan${ibInfo}.`, 'success');
        }
        await Promise.all([loadMembers(), loadLogs()]);
      } catch (err) {
        if (err.message !== 'ADMIN_UNAUTHORIZED') {
          const msg = 'Terjadi kesalahan jaringan saat menambah akun trading.';
          addErrBox.textContent = msg;
          addErrBox.classList.remove('hidden');
        }
      } finally {
        saveBtn.disabled = false;
        loginInput.disabled = false;
        saveBtn.textContent = origText;
      }
    });

    addForm.appendChild(loginInput);
    addForm.appendChild(saveBtn);
    addForm.appendChild(cancelAddBtn);
    addForm.appendChild(addErrBox);
    wrap.appendChild(addForm);

    const subTable = document.createElement('table');
    subTable.className = 'sub-account-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const label of [
      'ID Akun (Login)',
      'Email Pemilik Akun',
      'Email IB / Afiliasi & Level',
      'Tipe / Platform / Server',
      'Balance / Equity',
      'Terakhir Aktif'
    ]) {
      const th = document.createElement('th');
      th.textContent = label;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    subTable.appendChild(thead);

    const tbody = document.createElement('tbody');
    if (accList.length === 0) {
      const emptyTr = document.createElement('tr');
      const emptyTd = document.createElement('td');
      emptyTd.colSpan = 6;
      emptyTd.className = 'muted text-center';
      emptyTd.textContent = `Belum ada rincian akun di tb_vip_trading_accounts (ID utama: ${member.trading_account_id || '-'})`;
      emptyTr.appendChild(emptyTd);
      tbody.appendChild(emptyTr);
    } else {
      for (const acc of accList) {
        const atr = document.createElement('tr');

        // 1. Login
        const loginTd = createCell(acc.login, 'mono');
        loginTd.style.fontWeight = '700';
        atr.appendChild(loginTd);

        // 2. account_email
        atr.appendChild(createCell(acc.account_email || member.email, 'mono'));

        // 3. direct_partner_email & partner_level
        const ibTd = document.createElement('td');
        const ibEmail = document.createElement('div');
        ibEmail.className = 'mono';
        ibEmail.textContent = acc.direct_partner_email || '-';
        const ibLvl = document.createElement('div');
        ibLvl.className = 'sub-meta mono';
        ibLvl.textContent = acc.partner_level != null ? `Level ${acc.partner_level}` : 'Level -';
        ibTd.appendChild(ibEmail);
        ibTd.appendChild(ibLvl);
        atr.appendChild(ibTd);

        // 4. Tipe Akun / Platform / Server
        const specTd = document.createElement('td');
        const typePlat = [acc.account_type, acc.platform].filter(Boolean).join(' • ') || '-';
        const specTop = document.createElement('div');
        specTop.textContent = typePlat;
        const specSrv = document.createElement('div');
        specSrv.className = 'sub-meta mono';
        specSrv.textContent = acc.server || '-';
        specTd.appendChild(specTop);
        specTd.appendChild(specSrv);
        atr.appendChild(specTd);

        // 5. Balance / Equity
        const balTd = document.createElement('td');
        const cur = acc.currency || 'USD';
        const balText = acc.balance != null ? `${Number(acc.balance).toFixed(2)} ${cur}` : '-';
        const eqText = acc.equity != null ? `${Number(acc.equity).toFixed(2)} ${cur}` : '-';
        const balDiv = document.createElement('div');
        balDiv.className = 'mono';
        balDiv.textContent = `Bal: ${balText}`;
        const eqDiv = document.createElement('div');
        eqDiv.className = 'sub-meta mono';
        eqDiv.textContent = `Eq: ${eqText}`;
        balTd.appendChild(balDiv);
        balTd.appendChild(eqDiv);
        atr.appendChild(balTd);

        // 6. last_activity_at
        atr.appendChild(
          createCell(acc.last_activity_at ? `${formatDateTime(acc.last_activity_at)} UTC` : '-', 'mono')
        );

        tbody.appendChild(atr);
      }
    }

    subTable.appendChild(tbody);
    wrap.appendChild(subTable);
    detailTd.appendChild(wrap);
    detailTr.appendChild(detailTd);
    return detailTr;
  }

  function renderFilteredMembers() {
    const q = (memberSearchInput?.value || '').trim().toLowerCase();
    const typeFilter = memberTypeFilterSelect?.value || 'all';

    const filtered = allMembers.filter((m) => {
      if (typeFilter !== 'all' && m.member_type !== typeFilter) return false;
      if (!q) return true;
      const haystack = [
        m.email,
        m.phone_number,
        m.trading_account_id,
        m.discord_id,
        ...(Array.isArray(m.accounts)
          ? m.accounts.flatMap((a) => [a.login, a.account_email, a.direct_partner_email, a.server])
          : [])
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    membersTotalCount.textContent = String(filtered.length);
    if (!filtered.length) {
      setEmptyRow(membersTableBody, 7, 'Tidak ada member VIP yang cocok dengan filter.');
      return;
    }

    membersTableBody.textContent = '';
    for (const m of filtered) {
      const tr = document.createElement('tr');
      const isExpanded = expandedMemberIds.has(m.id);

      // Col 1: Email & Contact
      const memberTd = document.createElement('td');
      const emailDiv = document.createElement('div');
      emailDiv.className = 'mono';
      emailDiv.style.fontWeight = '700';
      emailDiv.textContent = m.email;
      const phoneDiv = document.createElement('div');
      phoneDiv.className = 'sub-meta mono';
      phoneDiv.textContent = `Telp: ${m.phone_number || '-'}  •  ID #${m.id}`;
      memberTd.appendChild(emailDiv);
      memberTd.appendChild(phoneDiv);
      tr.appendChild(memberTd);

      // Col 2: Member Type
      const typeTd = document.createElement('td');
      typeTd.appendChild(renderMemberTypeBadge(m.member_type));
      tr.appendChild(typeTd);

      // Col 3: Monitored Trading Accounts summary
      const accTd = document.createElement('td');
      const accList = document.createElement('div');
      accList.className = 'acc-list';
      if (Array.isArray(m.accounts) && m.accounts.length > 0) {
        for (const acc of m.accounts.slice(0, 3)) {
          const pill = document.createElement('div');
          pill.className = 'acc-pill';
          const loginEl = document.createElement('strong');
          loginEl.textContent = acc.login;
          pill.appendChild(loginEl);

          const metaParts = [];
          if (acc.balance != null) metaParts.push(`${Number(acc.balance).toFixed(2)} ${acc.currency || 'USD'}`);
          if (acc.direct_partner_email) metaParts.push(`IB: ${acc.direct_partner_email}`);
          if (metaParts.length > 0) {
            const metaSpan = document.createElement('span');
            metaSpan.textContent = `• ${metaParts.join(' | ')}`;
            pill.appendChild(metaSpan);
          }
          accList.appendChild(pill);
        }
        if (m.accounts.length > 3) {
          const moreNote = document.createElement('div');
          moreNote.className = 'sub-meta';
          moreNote.textContent = `+${m.accounts.length - 3} akun lainnya (klik Detail Akun)`;
          accList.appendChild(moreNote);
        }
      } else {
        const pill = document.createElement('div');
        pill.className = 'acc-pill';
        const loginEl = document.createElement('strong');
        loginEl.textContent = m.trading_account_id || '-';
        pill.appendChild(loginEl);
        accList.appendChild(pill);
      }
      accTd.appendChild(accList);
      tr.appendChild(accTd);

      // Col 4: Discord ID
      tr.appendChild(createCell(m.discord_id, 'mono'));

      // Col 5: Last Activity
      tr.appendChild(renderActivityStatus(m));

      // Col 6: Registered Date
      tr.appendChild(createCell(formatDateTime(m.created_at), 'mono'));

      // Col 7: Action (Detail toggle + Delete)
      const actionTd = document.createElement('td');
      const actionStack = document.createElement('div');
      actionStack.className = 'action-stack';

      const detailBtn = document.createElement('button');
      detailBtn.type = 'button';
      detailBtn.className = 'btn btn-ghost btn-sm';
      const accCount = Array.isArray(m.accounts) ? m.accounts.length : 0;
      detailBtn.textContent = isExpanded ? `Tutup Detail (${accCount})` : `Detail Akun (${accCount})`;
      detailBtn.addEventListener('click', () => {
        if (expandedMemberIds.has(m.id)) {
          expandedMemberIds.delete(m.id);
        } else {
          expandedMemberIds.add(m.id);
        }
        renderFilteredMembers();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger btn-sm';
      delBtn.textContent = 'Hapus';
      delBtn.addEventListener('click', () => openDeleteModal(m));

      actionStack.appendChild(detailBtn);
      actionStack.appendChild(delBtn);
      actionTd.appendChild(actionStack);
      tr.appendChild(actionTd);

      membersTableBody.appendChild(tr);

      if (isExpanded) {
        membersTableBody.appendChild(buildAccountDetailRow(m));
      }
    }

    if (toggleAllAccountsBtn) {
      const allOpen = filtered.length > 0 && filtered.every((m) => expandedMemberIds.has(m.id));
      toggleAllAccountsBtn.textContent = allOpen ? 'Tutup Semua Detail Akun' : 'Buka Semua Detail Akun';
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
      allMembers = data.members || [];
      renderKpis(data.stats);
      renderHealthStrip(data.system);
      renderFilteredMembers();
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
      setEmptyRow(logsTableBody, 10, 'Tidak ada riwayat log yang sesuai dengan filter.');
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

      const typeTd = document.createElement('td');
      if (log.member_type) {
        typeTd.appendChild(renderMemberTypeBadge(log.member_type));
      } else {
        typeTd.textContent = '-';
        typeTd.className = 'muted';
      }
      tr.appendChild(typeTd);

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
        setEmptyRow(logsTableBody, 10, 'Gagal memuat data log aktivitas.');
      }
    }
  }

  tabBtnMembers?.addEventListener('click', () => switchTab('members'));
  tabBtnLogs?.addEventListener('click', () => switchTab('logs'));

  refreshMembersBtn?.addEventListener('click', loadMembers);
  refreshLogsBtn?.addEventListener('click', loadLogs);

  toggleAllAccountsBtn?.addEventListener('click', () => {
    const allOpen = allMembers.length > 0 && allMembers.every((m) => expandedMemberIds.has(m.id));
    if (allOpen) {
      expandedMemberIds.clear();
    } else {
      for (const m of allMembers) expandedMemberIds.add(m.id);
    }
    renderFilteredMembers();
  });

  memberSearchInput?.addEventListener('input', renderFilteredMembers);
  memberTypeFilterSelect?.addEventListener('change', renderFilteredMembers);
  resetMemberFiltersBtn?.addEventListener('click', () => {
    memberSearchInput.value = '';
    memberTypeFilterSelect.value = 'all';
    renderFilteredMembers();
  });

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
