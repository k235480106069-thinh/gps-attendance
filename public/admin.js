// public/admin.js
(function () {
  let adminPin = sessionStorage.getItem('gps_admin_pin') || '';
  let classesCache = [];
  let sessionsCache = [];
  let currentReportSessionId = null;
  let currentRoster = [];
  let rosterFilter = 'all';
  let activeQrSession = null;
  let activeTab = 'sessions';
  let liveTimer = null;
  let toastTimer = null;

  const loginView = document.getElementById('loginView');
  const loginError = document.getElementById('loginError');
  const pinInput = document.getElementById('pinInput');
  const btnLogin = document.getElementById('btnLogin');
  const btnLogout = document.getElementById('btnLogout');
  const adminApp = document.getElementById('adminApp');
  const mobileNav = document.getElementById('mobileNav');
  const adminAlert = document.getElementById('adminAlert');
  const rosterSearch = document.getElementById('rosterSearch');
  const reportSessionSelect = document.getElementById('reportSessionSelect');
  const liveBadge = document.getElementById('liveBadge');
  const liveText = document.getElementById('liveText');
  const gpsLockedBox = document.getElementById('gpsLockedBox');
  const gpsLockedText = document.getElementById('gpsLockedText');

  // QR elements
  const qrPanel = document.getElementById('qrPanel');
  const qrEmptyState = document.getElementById('qrEmptyState');
  const qrActiveState = document.getElementById('qrActiveState');
  const qrSessionTitle = document.getElementById('qrSessionTitle');
  const qrSessionMeta = document.getElementById('qrSessionMeta');
  const qrSessionCode = document.getElementById('qrSessionCode');
  const qrPreviewImg = document.getElementById('qrPreviewImg');
  const qrUrlText = document.getElementById('qrUrlText');
  const btnQrZoom = document.getElementById('btnQrZoom');
  const btnQrCopy = document.getElementById('btnQrCopy');
  const btnQrDownload = document.getElementById('btnQrDownload');

  // QR Modal
  const qrModal = document.getElementById('qrModal');
  const qrModalTitle = document.getElementById('qrModalTitle');
  const qrModalMeta = document.getElementById('qrModalMeta');
  const qrModalCode = document.getElementById('qrModalCode');
  const qrModalImg = document.getElementById('qrModalImg');
  const qrModalUrl = document.getElementById('qrModalUrl');
  const qrModalDownload = document.getElementById('qrModalDownload');
  const btnCloseQrModal = document.getElementById('btnCloseQrModal');

  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabSections = {
    sessions: document.getElementById('tab-sessions'),
    report: document.getElementById('tab-report'),
    classes: document.getElementById('tab-classes'),
  };

  function showAlert(type, msg) {
    if (toastTimer) clearTimeout(toastTimer);
    adminAlert.className = `toast alert-${type}`;
    adminAlert.textContent = msg;
    adminAlert.classList.remove('hidden');
    toastTimer = setTimeout(() => adminAlert.classList.add('hidden'), 4200);
  }

  async function api(url, options = {}) {
    const headers = Object.assign({}, options.headers || {}, {
      'x-admin-pin': adminPin,
    });
    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function switchTab(name) {
    activeTab = name;
    tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    Object.entries(tabSections).forEach(([k, el]) => {
      el.classList.toggle('hidden', k !== name);
    });
    if (name === 'report') {
      if (!currentReportSessionId && sessionsCache.length > 0) {
        currentReportSessionId = sessionsCache[0].id;
        if (reportSessionSelect) reportSessionSelect.value = String(currentReportSessionId);
      }
      if (currentReportSessionId) {
        refreshReport();
      }
    }
  }

  function startLivePolling() {
    if (liveTimer) clearInterval(liveTimer);
    liveTimer = setInterval(() => {
      if (!adminPin || document.hidden) return;
      if (activeTab === 'report' && currentReportSessionId) {
        refreshReport(true);
      } else if (activeTab === 'sessions') {
        loadSessions(true);
      }
    }, 3000);
  }

  tabBtns.forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));

  // ===== QR DISPLAY =====
  function buildStudentUrl(sess) {
    const codePart = sess.session_code ? `&code=${encodeURIComponent(sess.session_code)}` : '';
    return `${window.location.origin}/?session=${sess.id}${codePart}`;
  }

  function showQrInPanel(sess) {
    activeQrSession = sess;
    const url = buildStudentUrl(sess);
    const qrSrc = `/api/sessions/${sess.id}/qr?t=${Date.now()}`;
    const dlSrc = `/api/sessions/${sess.id}/qr?download=1`;

    qrPanel.classList.add('has-qr');
    qrEmptyState.classList.add('hidden');
    qrActiveState.classList.remove('hidden');

    qrSessionTitle.textContent = `${sess.class_code || ''} — ${sess.title}`;
    qrSessionMeta.textContent = `Bán kính: ${sess.radius_m}m • Hết hạn: ${sess.end_time}`;
    qrSessionCode.textContent = sess.session_code || 'KHÔNG CÓ';
    qrPreviewImg.src = qrSrc;
    qrUrlText.textContent = url;
    btnQrDownload.href = dlSrc;
  }

  function openQrModal(sess) {
    showQrInPanel(sess);
    const url = buildStudentUrl(sess);
    qrModalTitle.textContent = `${sess.class_code || ''} — ${sess.title}`;
    qrModalMeta.textContent = `Bán kính cho phép: ${sess.radius_m}m • Đóng lúc: ${sess.end_time}`;
    qrModalCode.textContent = sess.session_code || 'KHÔNG CÓ';
    qrModalImg.src = `/api/sessions/${sess.id}/qr?t=${Date.now()}`;
    qrModalUrl.textContent = url;
    qrModalDownload.href = `/api/sessions/${sess.id}/qr?download=1`;
    qrModal.classList.remove('hidden');
  }

  btnQrZoom.addEventListener('click', () => {
    if (activeQrSession) openQrModal(activeQrSession);
  });

  btnQrCopy.addEventListener('click', () => {
    if (!activeQrSession) return;
    const url = buildStudentUrl(activeQrSession);
    navigator.clipboard?.writeText(url);
    showAlert('success', `Đã copy link điểm danh: ${url}`);
  });

  btnCloseQrModal.addEventListener('click', () => qrModal.classList.add('hidden'));
  qrModal.addEventListener('click', (e) => {
    if (e.target === qrModal) qrModal.classList.add('hidden');
  });

  // ===== PRESET CHIPS =====
  const radiusInput = document.getElementById('sessRadius');
  const radiusVal = document.getElementById('radiusVal');
  const durationInput = document.getElementById('sessDuration');

  function syncRadiusPresets(val) {
    document.querySelectorAll('#radiusPresets .preset-pill').forEach((p) => {
      p.classList.toggle('active', Number(p.dataset.radius) === Number(val));
    });
  }

  document.querySelectorAll('#radiusPresets .preset-pill').forEach((p) => {
    p.addEventListener('click', () => {
      const val = Number(p.dataset.radius);
      radiusInput.value = val;
      radiusVal.textContent = val;
      syncRadiusPresets(val);
    });
  });

  radiusInput.addEventListener('input', (e) => {
    radiusVal.textContent = e.target.value;
    syncRadiusPresets(e.target.value);
  });

  document.querySelectorAll('#durationPresets .preset-pill').forEach((p) => {
    p.addEventListener('click', () => {
      durationInput.value = Number(p.dataset.dur);
      document.querySelectorAll('#durationPresets .preset-pill').forEach((x) => {
        x.classList.toggle('active', x === p);
      });
    });
  });

  // ===== AUTH =====
  async function tryLogin(pin) {
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sai PIN');

      adminPin = pin;
      sessionStorage.setItem('gps_admin_pin', pin);
      loginView.classList.add('hidden');
      adminApp.classList.remove('hidden');
      mobileNav.classList.remove('hidden');
      btnLogout.classList.remove('hidden');

      await loadClasses();
      await loadSessions();
      startLivePolling();
    } catch (err) {
      loginError.textContent = err.message;
      loginError.classList.remove('hidden');
    }
  }

  btnLogin.addEventListener('click', () => tryLogin(pinInput.value.trim()));
  pinInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') tryLogin(pinInput.value.trim());
  });
  btnLogout.addEventListener('click', () => {
    sessionStorage.removeItem('gps_admin_pin');
    window.location.reload();
  });

  // ===== CLASSES & STUDENTS =====
  async function loadClasses() {
    const data = await api('/api/admin/classes');
    classesCache = data.classes || [];

    const sessOptions = [
      '<option value="">-- Mặc định (Tự chọn lớp đầu tiên) --</option>',
      ...classesCache.map((c) => `<option value="${c.id}">${c.code} - ${c.name} (${c.student_count} SV)</option>`),
    ].join('');

    const manageOptions = classesCache
      .map((c) => `<option value="${c.id}">${c.code} - ${c.name} (${c.student_count} SV)</option>`)
      .join('');

    document.getElementById('sessClassSelect').innerHTML = sessOptions;
    document.getElementById('manageClassSelect').innerHTML = manageOptions || '<option value="">Chưa có lớp</option>';

    if (classesCache.length > 0) {
      await loadStudents(Number(document.getElementById('manageClassSelect').value));
    } else {
      document.getElementById('studentTableBody').innerHTML = '';
      document.getElementById('studentCount').textContent = '0';
    }
  }

  async function loadStudents(classId) {
    if (!classId) return;
    const data = await api(`/api/admin/classes/${classId}/students`);
    const list = data.students || [];
    document.getElementById('studentCount').textContent = String(list.length);
    document.getElementById('studentTableBody').innerHTML = list
      .map(
        (s) => `
        <tr>
          <td><strong>${s.mssv}</strong></td>
          <td>${s.full_name}</td>
          <td><button class="btn btn-danger btn-sm" data-del-student="${s.id}">Xóa</button></td>
        </tr>
      `
      )
      .join('');

    document.querySelectorAll('[data-del-student]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/admin/students/${btn.dataset.delStudent}`, { method: 'DELETE' });
        await loadClasses();
      });
    });
  }

  document.getElementById('manageClassSelect').addEventListener('change', (e) => {
    loadStudents(Number(e.target.value));
  });

  document.getElementById('btnCreateClass').addEventListener('click', async () => {
    const code = document.getElementById('newClassCode').value.trim();
    const name = document.getElementById('newClassName').value.trim();
    try {
      await api('/api/admin/classes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, name }),
      });
      document.getElementById('newClassCode').value = '';
      document.getElementById('newClassName').value = '';
      showAlert('success', 'Đã tạo lớp học phần mới.');
      await loadClasses();
    } catch (err) {
      showAlert('danger', err.message);
    }
  });

  document.getElementById('btnAddStudent').addEventListener('click', async () => {
    const classId = Number(document.getElementById('manageClassSelect').value);
    const mssv = document.getElementById('addMssv').value.trim();
    const full_name = document.getElementById('addFullName').value.trim();
    try {
      await api(`/api/admin/classes/${classId}/students`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mssv, full_name }),
      });
      document.getElementById('addMssv').value = '';
      document.getElementById('addFullName').value = '';
      showAlert('success', 'Đã thêm sinh viên.');
      await loadClasses();
    } catch (err) {
      showAlert('danger', err.message);
    }
  });

  document.getElementById('btnBulkAdd').addEventListener('click', async () => {
    const classId = Number(document.getElementById('manageClassSelect').value);
    const text = document.getElementById('bulkStudents').value;
    try {
      const res = await api(`/api/admin/classes/${classId}/students/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      document.getElementById('bulkStudents').value = '';
      showAlert('success', `Đã thêm ${res.added} sinh viên.`);
      await loadClasses();
    } catch (err) {
      showAlert('danger', err.message);
    }
  });

  document.getElementById('btnUploadRoster').addEventListener('click', async () => {
    const classId = Number(document.getElementById('manageClassSelect').value);
    const fileInput = document.getElementById('uploadRosterFile');
    if (!fileInput.files.length) {
      showAlert('danger', 'Chưa chọn file .xlsx hoặc .csv');
      return;
    }
    const fd = new FormData();
    fd.append('file', fileInput.files[0]);
    try {
      const res = await api(`/api/admin/classes/${classId}/students/upload`, {
        method: 'POST',
        body: fd,
      });
      fileInput.value = '';
      showAlert('success', `Đã import ${res.added} sinh viên từ file.`);
      await loadClasses();
    } catch (err) {
      showAlert('danger', err.message);
    }
  });

  // ===== SESSIONS =====
  document.getElementById('btnAdminGps').addEventListener('click', () => {
    const btn = document.getElementById('btnAdminGps');
    if (!navigator.geolocation) {
      showAlert('danger', 'Trình duyệt không hỗ trợ GPS.');
      return;
    }
    btn.classList.add('locating');
    btn.disabled = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        btn.classList.remove('locating');
        btn.disabled = false;
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        document.getElementById('sessLat').value = lat;
        document.getElementById('sessLng').value = lng;
        gpsLockedBox.classList.remove('hidden');
        gpsLockedText.textContent = `GPS: ${lat}, ${lng} (±${Math.round(pos.coords.accuracy)}m)`;
        showAlert('success', `Đã khóa vị trí GPS (sai số ±${Math.round(pos.coords.accuracy)}m).`);
      },
      () => {
        btn.classList.remove('locating');
        btn.disabled = false;
        showAlert('danger', 'Không lấy được GPS. Hãy bật quyền Vị trí cho trình duyệt.');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  });

  document.getElementById('btnCreateSession').addEventListener('click', async () => {
    const rawClassId = document.getElementById('sessClassSelect').value;
    const class_id = rawClassId ? Number(rawClassId) : undefined;
    const title = document.getElementById('sessTitle').value.trim();
    const session_code = document.getElementById('sessCode').value.trim();
    const center_lat = Number(document.getElementById('sessLat').value);
    const center_lng = Number(document.getElementById('sessLng').value);
    const radius_m = Number(radiusInput.value);
    const duration_min = Number(durationInput.value);

    try {
      const created = await api('/api/admin/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ class_id, title, session_code, center_lat, center_lng, radius_m, duration_min }),
      });
      document.getElementById('sessTitle').value = '';
      document.getElementById('sessCode').value = '';
      showAlert('success', `Đã mở phiên! Mã buổi học: ${created.session_code}`);
      showQrInPanel(created);
      await loadSessions();
    } catch (err) {
      showAlert('danger', err.message);
    }
  });

  async function loadSessions(silent = false) {
    let data;
    try {
      data = await api('/api/admin/sessions');
    } catch {
      if (!silent) showAlert('danger', 'Không tải được danh sách phiên.');
      return;
    }
    sessionsCache = data.sessions || [];
    const container = document.getElementById('adminSessionList');

    // Cap nhat dropdown phien trong tab Bang diem danh
    if (reportSessionSelect) {
      reportSessionSelect.innerHTML = sessionsCache.length
        ? sessionsCache
            .map((s) => `<option value="${s.id}">#${s.id} ${s.class_code} — ${s.title} (${s.present_count}/${s.total_students})</option>`)
            .join('')
        : '<option value="">Chưa có phiên nào</option>';
      if (currentReportSessionId) {
        reportSessionSelect.value = String(currentReportSessionId);
      }
    }

    if (!sessionsCache.length) {
      container.innerHTML = '<div class="muted">Chưa có phiên nào. Hãy bấm Lấy GPS rồi tạo phiên mới.</div>';
      return;
    }

    // Tu dong hien QR phien moi nhat neu khung QR dang trong
    if (!activeQrSession && sessionsCache.length > 0) {
      showQrInPanel(sessionsCache[0]);
    }

    container.innerHTML = sessionsCache
      .map((s) => {
        const isOpen = s.is_open && s.end_time >= data.server_time;
        return `
          <div class="session-item">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <strong style="font-size:15px;">#${s.id} ${s.class_code} — ${s.title}</strong>
              <span class="badge ${isOpen ? 'badge-green' : 'badge-gray'}">${isOpen ? 'Đang mở' : 'Đã đóng'}</span>
            </div>
            <div class="muted" style="margin:6px 0 12px;">
              Mã buổi học: <b style="color:var(--primary); font-family:monospace; font-size:14px;">${s.session_code || '-'}</b> • Có mặt: <b style="color:var(--success);">${s.present_count}/${s.total_students}</b> • Bán kính: <b>${s.radius_m}m</b> • Đóng: ${s.end_time}
            </div>
            <div class="row">
              <button class="btn btn-sm" data-show-qr="${s.id}">Hiện mã QR</button>
              <button class="btn btn-secondary btn-sm" data-view-report="${s.id}">Bảng điểm danh</button>
              <button class="btn btn-success btn-sm" data-export="${s.id}">Xuất Excel</button>
              <button class="btn btn-secondary btn-sm" data-toggle="${s.id}">${s.is_open ? 'Đóng' : 'Mở lại'}</button>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-show-qr]').forEach((b) => {
      b.addEventListener('click', () => {
        const sess = sessionsCache.find((x) => x.id === Number(b.dataset.showQr));
        if (sess) openQrModal(sess);
      });
    });
    container.querySelectorAll('[data-view-report]').forEach((b) => {
      b.addEventListener('click', () => openReport(Number(b.dataset.viewReport)));
    });
    container.querySelectorAll('[data-export]').forEach((b) => {
      b.addEventListener('click', () => exportExcel(Number(b.dataset.export)));
    });
    container.querySelectorAll('[data-toggle]').forEach((b) => {
      b.addEventListener('click', async () => {
        await api(`/api/admin/sessions/${b.dataset.toggle}/toggle`, { method: 'PATCH' });
        await loadSessions();
      });
    });
  }

  document.getElementById('btnReloadSessions').addEventListener('click', loadSessions);

  // ===== REPORT & EXCEL =====
  function exportExcel(sessionId) {
    const url = `/api/admin/sessions/${sessionId}/export?pin=${encodeURIComponent(adminPin)}`;
    window.location.href = url;
  }

  function renderRosterTable() {
    const q = (rosterSearch?.value || '').trim().toLowerCase();
    const filtered = currentRoster.filter((r) => {
      if (rosterFilter !== 'all' && r.status !== rosterFilter) return false;
      if (!q) return true;
      return r.mssv.toLowerCase().includes(q) || r.full_name.toLowerCase().includes(q);
    });

    document.getElementById('rosterBody').innerHTML = filtered.length
      ? filtered
          .map(
            (r) => `
          <tr>
            <td><strong>${r.mssv}</strong></td>
            <td>${r.full_name}</td>
            <td><span class="badge ${r.status === 'present' ? 'badge-green' : 'badge-red'}">${r.status === 'present' ? 'Có mặt' : 'Vắng'}</span></td>
            <td>${r.distance_m != null ? `${r.distance_m}m` : '-'}</td>
            <td>${r.accuracy_m != null ? `±${r.accuracy_m}m` : '-'}</td>
            <td>${r.checked_at || '-'}</td>
          </tr>
        `
          )
          .join('')
      : '<tr><td colspan="6" class="muted">Không tìm thấy sinh viên phù hợp.</td></tr>';
  }

  document.querySelectorAll('[data-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      rosterFilter = chip.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach((c) => c.classList.toggle('active', c === chip));
      renderRosterTable();
    });
  });

  if (rosterSearch) {
    rosterSearch.addEventListener('input', renderRosterTable);
  }

  if (reportSessionSelect) {
    reportSessionSelect.addEventListener('change', () => {
      const id = Number(reportSessionSelect.value);
      if (id) {
        currentReportSessionId = id;
        refreshReport();
      }
    });
  }

  async function openReport(sessionId) {
    currentReportSessionId = sessionId;
    if (reportSessionSelect) reportSessionSelect.value = String(sessionId);
    switchTab('report');
    await refreshReport();
  }

  async function refreshReport(silent = false) {
    if (!currentReportSessionId) return;
    let data;
    try {
      data = await api(`/api/admin/sessions/${currentReportSessionId}/report`);
    } catch {
      if (!silent) showAlert('danger', 'Không tải được bảng điểm danh.');
      return;
    }
    const { session, summary, roster, rejected } = data;
    currentRoster = roster;

    document.getElementById('reportTitle').textContent = `${session.class_code} — ${session.title}`;
    document.getElementById('reportContent').classList.remove('hidden');
    document.getElementById('btnRefreshReport').classList.remove('hidden');
    document.getElementById('btnExportExcel').classList.remove('hidden');
    if (liveBadge && liveText) {
      liveBadge.classList.remove('hidden');
      const nowStr = new Date().toLocaleTimeString('vi-VN', { hour12: false });
      liveText.textContent = `Tự cập nhật • ${nowStr}`;
    }

    document.getElementById('stTotal').textContent = summary.total;
    document.getElementById('stPresent').textContent = summary.present;
    document.getElementById('stAbsent').textContent = summary.absent;
    document.getElementById('stRejected').textContent = summary.rejected_count;
    document.getElementById('stRate').textContent = `${summary.rate}%`;
    document.getElementById('stRateBar').style.width = `${summary.rate}%`;

    renderRosterTable();

    document.getElementById('rejectedBody').innerHTML = rejected.length
      ? rejected
          .map(
            (r) => `
          <tr>
            <td><strong>${r.mssv}</strong></td>
            <td>${r.reject_reason || ''}</td>
            <td>${r.distance_m}m</td>
            <td>${r.ip_address}</td>
            <td>${r.checked_at}</td>
          </tr>
        `
          )
          .join('')
      : '<tr><td colspan="5" class="muted">Không có lượt bị chặn.</td></tr>';
  }

  document.getElementById('btnRefreshReport').addEventListener('click', refreshReport);
  document.getElementById('btnExportExcel').addEventListener('click', () => {
    if (currentReportSessionId) exportExcel(currentReportSessionId);
  });

  if (adminPin) {
    tryLogin(adminPin);
  }
})();
