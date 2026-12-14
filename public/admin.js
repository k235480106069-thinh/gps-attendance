// public/admin.js
(function () {
  let adminPin = sessionStorage.getItem('gps_admin_pin') || '';
  let classesCache = [];
  let currentReportSessionId = null;
  let currentRoster = [];
  let rosterFilter = 'all';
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

  // ===== MAPS (CartoDB Voyager clean tiles + proper invalidateSize) =====
  let pickerMap = null;
  let pickerMarker = null;
  let pickerCircle = null;

  let reportMap = null;
  let reportLayerGroup = null;

  function initPickerMap() {
    if (pickerMap) {
      setTimeout(() => pickerMap.invalidateSize(), 150);
      return;
    }
    pickerMap = L.map('pickerMap').setView([21.585, 105.806], 15);
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      maxZoom: 20,
      attribution: '&copy; OpenStreetMap &copy; CARTO',
    }).addTo(pickerMap);

    pickerMap.on('click', (e) => {
      setPickerCoords(e.latlng.lat, e.latlng.lng);
    });

    setTimeout(() => pickerMap.invalidateSize(), 250);
  }

  function setPickerCoords(lat, lng) {
    document.getElementById('sessLat').value = lat.toFixed(6);
    document.getElementById('sessLng').value = lng.toFixed(6);
    const radius = Number(document.getElementById('sessRadius').value || 80);

    if (pickerMarker) pickerMap.removeLayer(pickerMarker);
    if (pickerCircle) pickerMap.removeLayer(pickerCircle);

    pickerMarker = L.marker([lat, lng]).addTo(pickerMap);
    pickerCircle = L.circle([lat, lng], {
      radius,
      color: '#4f46e5',
      weight: 2,
      fillColor: '#4f46e5',
      fillOpacity: 0.14,
    }).addTo(pickerMap);
    pickerMap.setView([lat, lng], 17);
  }

  function initReportMap() {
    if (reportMap) {
      setTimeout(() => reportMap.invalidateSize(), 150);
      return;
    }
    reportMap = L.map('reportMap').setView([21.585, 105.806], 16);
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      maxZoom: 20,
      attribution: '&copy; OpenStreetMap &copy; CARTO',
    }).addTo(reportMap);
    reportLayerGroup = L.layerGroup().addTo(reportMap);
    setTimeout(() => reportMap.invalidateSize(), 250);
  }

  function switchTab(name) {
    tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    Object.entries(tabSections).forEach(([k, el]) => {
      el.classList.toggle('hidden', k !== name);
    });
    if (name === 'sessions' && pickerMap) {
      setTimeout(() => pickerMap.invalidateSize(), 150);
    }
    if (name === 'report' && reportMap) {
      setTimeout(() => reportMap.invalidateSize(), 150);
    }
  }

  tabBtns.forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));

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
      if (pickerCircle) pickerCircle.setRadius(val);
    });
  });

  radiusInput.addEventListener('input', (e) => {
    radiusVal.textContent = e.target.value;
    syncRadiusPresets(e.target.value);
    if (pickerCircle) pickerCircle.setRadius(Number(e.target.value));
  });

  document.querySelectorAll('#durationPresets .preset-pill').forEach((p) => {
    p.addEventListener('click', () => {
      const val = Number(p.dataset.dur);
      durationInput.value = val;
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

      initPickerMap();
      await loadClasses();
      await loadSessions();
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

    const optionsHtml = classesCache
      .map((c) => `<option value="${c.id}">${c.code} - ${c.name} (${c.student_count} SV)</option>`)
      .join('');

    document.getElementById('sessClassSelect').innerHTML = optionsHtml || '<option value="">Chưa có lớp</option>';
    document.getElementById('manageClassSelect').innerHTML = optionsHtml || '<option value="">Chưa có lớp</option>';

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
        setPickerCoords(pos.coords.latitude, pos.coords.longitude);
        showAlert('success', `Đã khóa vị trí GV (sai số ±${Math.round(pos.coords.accuracy)}m).`);
      },
      () => {
        btn.classList.remove('locating');
        btn.disabled = false;
        showAlert('danger', 'Không lấy được GPS. Hãy bật quyền vị trí hoặc chạm lên bản đồ.');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  });

  document.getElementById('btnCreateSession').addEventListener('click', async () => {
    const class_id = Number(document.getElementById('sessClassSelect').value);
    const title = document.getElementById('sessTitle').value.trim();
    const center_lat = Number(document.getElementById('sessLat').value);
    const center_lng = Number(document.getElementById('sessLng').value);
    const radius_m = Number(radiusInput.value);
    const duration_min = Number(durationInput.value);

    try {
      await api('/api/admin/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ class_id, title, center_lat, center_lng, radius_m, duration_min }),
      });
      document.getElementById('sessTitle').value = '';
      showAlert('success', 'Đã mở phiên điểm danh mới!');
      await loadSessions();
    } catch (err) {
      showAlert('danger', err.message);
    }
  });

  async function loadSessions() {
    const data = await api('/api/admin/sessions');
    const list = data.sessions || [];
    const container = document.getElementById('adminSessionList');

    if (!list.length) {
      container.innerHTML = '<div class="muted">Chưa có phiên nào. Hãy tạo phiên mới ở khung trên.</div>';
      return;
    }

    container.innerHTML = list
      .map((s) => {
        const isOpen = s.is_open && s.end_time >= data.server_time;
        return `
          <div class="session-item">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <strong style="font-size:15px;">#${s.id} ${s.class_code} — ${s.title}</strong>
              <span class="badge ${isOpen ? 'badge-green' : 'badge-gray'}">${isOpen ? 'Đang mở' : 'Đã đóng'}</span>
            </div>
            <div class="muted" style="margin:6px 0 12px;">
              Có mặt: <b style="color:var(--success);">${s.present_count}/${s.total_students}</b> • Bán kính: <b>${s.radius_m}m</b> • Đóng: ${s.end_time}
            </div>
            <div class="row">
              <button class="btn btn-sm" data-view-report="${s.id}">Xem báo cáo</button>
              <button class="btn btn-success btn-sm" data-export="${s.id}">Xuất Excel</button>
              <button class="btn btn-secondary btn-sm" data-copy-link="${s.id}">Copy link SV</button>
              <button class="btn btn-secondary btn-sm" data-toggle="${s.id}">${s.is_open ? 'Đóng phiên' : 'Mở lại'}</button>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-view-report]').forEach((b) => {
      b.addEventListener('click', () => openReport(Number(b.dataset.viewReport)));
    });
    container.querySelectorAll('[data-export]').forEach((b) => {
      b.addEventListener('click', () => exportExcel(Number(b.dataset.export)));
    });
    container.querySelectorAll('[data-copy-link]').forEach((b) => {
      b.addEventListener('click', () => {
        const url = `${window.location.origin}/?session=${b.dataset.copyLink}`;
        navigator.clipboard?.writeText(url);
        showAlert('success', `Đã copy link SV: ${url}`);
      });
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

  async function openReport(sessionId) {
    currentReportSessionId = sessionId;
    switchTab('report');
    initReportMap();
    await refreshReport();
  }

  async function refreshReport() {
    if (!currentReportSessionId) return;
    const data = await api(`/api/admin/sessions/${currentReportSessionId}/report`);
    const { session, summary, roster, rejected } = data;
    currentRoster = roster;

    document.getElementById('reportTitle').textContent = `${session.class_code} — ${session.title}`;
    document.getElementById('reportContent').classList.remove('hidden');
    document.getElementById('btnRefreshReport').classList.remove('hidden');
    document.getElementById('btnExportExcel').classList.remove('hidden');

    document.getElementById('stTotal').textContent = summary.total;
    document.getElementById('stPresent').textContent = summary.present;
    document.getElementById('stAbsent').textContent = summary.absent;
    document.getElementById('stRejected').textContent = summary.rejected_count;
    document.getElementById('stRate').textContent = `${summary.rate}%`;
    document.getElementById('stRateBar').style.width = `${summary.rate}%`;

    reportLayerGroup.clearLayers();
    const center = [session.center_lat, session.center_lng];
    L.marker(center).addTo(reportLayerGroup).bindPopup(`Tâm phòng học (${session.radius_m}m)`);
    L.circle(center, {
      radius: session.radius_m,
      color: '#4f46e5',
      weight: 2,
      fillOpacity: 0.14,
    }).addTo(reportLayerGroup);

    roster.forEach((r) => {
      if (r.status === 'present' && r.lat != null) {
        L.circleMarker([r.lat, r.lng], {
          radius: 7,
          color: '#fff',
          weight: 2,
          fillColor: '#059669',
          fillOpacity: 1,
        })
          .addTo(reportLayerGroup)
          .bindPopup(`${r.mssv} - ${r.full_name} (${Math.round(r.distance_m)}m)`);
      }
    });

    rejected.forEach((r) => {
      L.circleMarker([r.lat, r.lng], {
        radius: 6,
        color: '#fff',
        weight: 1,
        fillColor: '#e11d48',
        fillOpacity: 0.9,
      })
        .addTo(reportLayerGroup)
        .bindPopup(`BỊ CHẶN: ${r.mssv} - ${r.reject_reason}`);
    });

    reportMap.setView(center, 17);
    setTimeout(() => reportMap.invalidateSize(), 200);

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
