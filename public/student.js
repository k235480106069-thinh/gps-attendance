// public/student.js
(function () {
  const checkinMainView = document.getElementById('checkinMainView');
  const successScreen = document.getElementById('successScreen');
  const btnBackHome = document.getElementById('btnBackHome');

  const sessionListEl = document.getElementById('sessionList');
  const btnRefreshSessions = document.getElementById('btnRefreshSessions');
  const mssvInput = document.getElementById('mssvInput');
  const studentNamePreview = document.getElementById('studentNamePreview');
  const sessionCodeInput = document.getElementById('sessionCodeInput');
  const btnGetGps = document.getElementById('btnGetGps');
  const gpsStatusEl = document.getElementById('gpsStatus');
  const gpsPill = document.getElementById('gpsPill');
  const gpsPillText = document.getElementById('gpsPillText');
  const distanceCard = document.getElementById('distanceCard');
  const distValue = document.getElementById('distValue');
  const distBadge = document.getElementById('distBadge');
  const distBar = document.getElementById('distBar');
  const btnCheckin = document.getElementById('btnCheckin');
  const feedbackBox = document.getElementById('feedbackBox');
  const httpsWarning = document.getElementById('httpsWarning');

  if (
    window.location.protocol !== 'https:' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  ) {
    httpsWarning.classList.remove('hidden');
  }

  // ===== MULTI-STORAGE DEVICE ID (localStorage + Cookie) =====
  function readCookie(name) {
    const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }

  function writeCookie(name, val) {
    document.cookie = `${name}=${encodeURIComponent(val)}; max-age=31536000; path=/; SameSite=Lax`;
  }

  function getDeviceId() {
    let id = localStorage.getItem('gps_device_id') || readCookie('gps_device_id');
    if (!id) {
      const rand =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      id = `dev_${rand.slice(0, 24)}`;
    }
    localStorage.setItem('gps_device_id', id);
    writeCookie('gps_device_id', id);
    return id;
  }

  // ===== CROSS-BROWSER HARDWARE SIGNATURE + BROWSER FINGERPRINT =====
  async function sha256Hex(str) {
    if (window.crypto && window.crypto.subtle) {
      const data = new TextEncoder().encode(str);
      const hashBuf = await window.crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(hashBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 32);
    }
    // Fallback FNV-1a
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `fnv_${(h >>> 0).toString(16)}`;
  }

  function getWebGLRenderer() {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      if (!gl) return 'nogl';
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (!dbg) return 'nomask';
      return `${gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL)}|${gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)}`;
    } catch {
      return 'glerr';
    }
  }

  function getCanvasSig() {
    try {
      const c = document.createElement('canvas');
      c.width = 220;
      c.height = 42;
      const ctx = c.getContext('2d');
      ctx.textBaseline = 'top';
      ctx.font = '15px Arial';
      ctx.fillStyle = '#4f46e5';
      ctx.fillRect(4, 4, 90, 24);
      ctx.fillStyle = '#0f172a';
      ctx.fillText('TNUT-GPS-59KMT', 8, 10);
      return c.toDataURL().slice(-64);
    } catch {
      return 'nocanvas';
    }
  }

  let cachedFingerprints = null;
  async function getFingerprints() {
    if (cachedFingerprints) return cachedFingerprints;

    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const dpr = Math.round((window.devicePixelRatio || 1) * 100);
    const sw = Math.min(screen.width || 0, screen.height || 0);
    const sh = Math.max(screen.width || 0, screen.height || 0);
    const glInfo = getWebGLRenderer();

    // Chu ky phan cung dung chung giua 2 trinh duyet / 2 app tren cung 1 may
    const hwRaw = [
      sw,
      sh,
      dpr,
      screen.colorDepth || 0,
      navigator.hardwareConcurrency || 0,
      navigator.maxTouchPoints || 0,
      tz,
      glInfo,
    ].join('|');

    // Dau van tay trinh duyet (giu nguyen ke ca tab an danh / xoa cookie / doi Wi-Fi -> 4G)
    const fpRaw = [
      hwRaw,
      getCanvasSig(),
      navigator.platform || '',
      navigator.language || '',
    ].join('||');

    const [hwSig, browserFp] = await Promise.all([sha256Hex(hwRaw), sha256Hex(fpRaw)]);
    cachedFingerprints = { hwSig, browserFp };
    return cachedFingerprints;
  }

  // ===== SUCCESS SCREEN =====
  function showSuccessScreen(data) {
    document.getElementById('rcName').textContent = data.full_name || '-';
    document.getElementById('rcMssv').textContent = data.mssv || '-';
    document.getElementById('rcClass').textContent = data.class_code
      ? `${data.class_code}${data.class_name ? ` — ${data.class_name}` : ''}`
      : '-';
    document.getElementById('rcSession').textContent = data.session_title || '-';
    document.getElementById('rcDistance').textContent = `${data.distance_m} m (Sai số ±${data.accuracy_m}m)`;
    document.getElementById('rcTime').textContent = data.checked_at || '-';

    checkinMainView.classList.add('hidden');
    successScreen.classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  btnBackHome.addEventListener('click', () => {
    successScreen.classList.add('hidden');
    checkinMainView.classList.remove('hidden');
  });

  // ===== INIT STATE =====
  const savedMssv = localStorage.getItem('gps_last_mssv');
  if (savedMssv) mssvInput.value = savedMssv;

  const initParams = new URLSearchParams(window.location.search);
  const urlCode = (initParams.get('code') || '').trim().toUpperCase();
  if (urlCode) {
    sessionCodeInput.value = urlCode;
  }

  let openSessions = [];
  let selectedSession = null;
  let currentCoords = null;
  let lookupTimer = null;

  async function lookupStudentName() {
    const mssv = mssvInput.value.trim().toUpperCase();
    if (mssv.length < 4) {
      studentNamePreview.classList.add('hidden');
      return;
    }
    try {
      const qs = new URLSearchParams({ mssv });
      if (selectedSession) qs.set('sessionId', String(selectedSession.id));
      const res = await fetch(`/api/students/lookup?${qs.toString()}`);
      const data = await res.json();
      if (mssvInput.value.trim().toUpperCase() !== mssv) return;
      if (data.found) {
        studentNamePreview.className = 'student-preview found';
        studentNamePreview.textContent = `Họ và tên: ${data.full_name}`;
        studentNamePreview.classList.remove('hidden');
      } else if (mssv.length >= 8) {
        studentNamePreview.className = 'student-preview not-found';
        studentNamePreview.textContent = 'Không tìm thấy MSSV trong danh sách lớp';
        studentNamePreview.classList.remove('hidden');
      } else {
        studentNamePreview.classList.add('hidden');
      }
    } catch {
      studentNamePreview.classList.add('hidden');
    }
  }

  function scheduleLookup() {
    if (lookupTimer) clearTimeout(lookupTimer);
    lookupTimer = setTimeout(lookupStudentName, 220);
  }

  function haversineClient(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function showFeedback(type, msg) {
    feedbackBox.className = `alert alert-${type}`;
    feedbackBox.textContent = msg;
    feedbackBox.classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function clearFeedback() {
    feedbackBox.classList.add('hidden');
  }

  function updateCheckinButton() {
    btnCheckin.disabled = !(
      selectedSession &&
      currentCoords &&
      mssvInput.value.trim().length > 0 &&
      sessionCodeInput.value.trim().length > 0
    );
  }

  function updateGpsCard() {
    if (!currentCoords) {
      distanceCard.classList.add('hidden');
      gpsPill.classList.remove('ready');
      gpsPillText.textContent = 'Chưa định vị GPS';
      return;
    }

    distanceCard.classList.remove('hidden');
    gpsPill.classList.add('ready');
    gpsPillText.textContent = `GPS ±${Math.round(currentCoords.accuracy)}m`;

    gpsStatusEl.textContent = `Tọa độ: ${currentCoords.lat.toFixed(5)}, ${currentCoords.lng.toFixed(5)} • Sai số ±${Math.round(currentCoords.accuracy)}m`;

    if (selectedSession) {
      const dist = haversineClient(
        selectedSession.center_lat,
        selectedSession.center_lng,
        currentCoords.lat,
        currentCoords.lng
      );
      const rounded = Math.round(dist);
      const inside = dist <= selectedSession.radius_m;
      distValue.textContent = `${rounded} m / ${selectedSession.radius_m} m`;
      distBadge.className = `badge ${inside ? 'badge-green' : 'badge-red'}`;
      distBadge.textContent = inside ? 'Trong phạm vi' : 'Ngoài phạm vi';

      const pct = Math.min(100, Math.round((dist / selectedSession.radius_m) * 100));
      distBar.style.width = `${Math.max(8, pct)}%`;
      distBar.classList.toggle('danger', !inside);
    } else {
      distValue.textContent = 'Đã khóa GPS';
      distBadge.className = 'badge badge-gray';
      distBadge.textContent = 'Chưa chọn buổi';
      distBar.style.width = '50%';
      distBar.classList.remove('danger');
    }
  }

  function renderSessions() {
    if (!openSessions.length) {
      sessionListEl.innerHTML =
        '<div class="alert alert-warn" style="margin:0;">Hiện chưa có phiên điểm danh nào đang mở. Vui lòng đợi giảng viên mở phiên.</div>';
      selectedSession = null;
      updateGpsCard();
      updateCheckinButton();
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const paramId = Number(params.get('session'));
    if (!selectedSession) {
      selectedSession = openSessions.find((s) => s.id === paramId) || openSessions[0];
    } else {
      selectedSession = openSessions.find((s) => s.id === selectedSession.id) || openSessions[0];
    }

    sessionListEl.innerHTML = openSessions
      .map((s) => {
        const isSel = selectedSession && selectedSession.id === s.id;
        return `
          <div class="session-item ${isSel ? 'selected' : ''}" data-id="${s.id}" style="cursor:pointer;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <strong style="font-size:14.5px;">${s.class_code} — ${s.title}</strong>
              <span class="badge badge-green">Đang mở</span>
            </div>
            <div class="muted" style="margin-top:5px;">
              ${s.class_name}<br/>
              Bán kính: <b>${s.radius_m}m</b> • Đóng lúc: <b>${s.end_time}</b>
            </div>
          </div>
        `;
      })
      .join('');

    sessionListEl.querySelectorAll('.session-item').forEach((el) => {
      el.addEventListener('click', () => {
        const id = Number(el.dataset.id);
        selectedSession = openSessions.find((s) => s.id === id) || null;
        renderSessions();
        updateGpsCard();
        updateCheckinButton();
      });
    });

    updateGpsCard();
    updateCheckinButton();
    if (mssvInput.value.trim()) lookupStudentName();
  }

  async function loadOpenSessions() {
    try {
      const res = await fetch('/api/sessions/open');
      const data = await res.json();
      openSessions = data.sessions || [];
      renderSessions();
    } catch {
      sessionListEl.innerHTML = '<div class="alert alert-danger" style="margin:0;">Không kết nối được máy chủ.</div>';
    }
  }

  btnRefreshSessions.addEventListener('click', loadOpenSessions);
  mssvInput.addEventListener('input', () => {
    updateCheckinButton();
    scheduleLookup();
  });
  sessionCodeInput.addEventListener('input', updateCheckinButton);

  btnGetGps.addEventListener('click', () => {
    clearFeedback();
    if (!navigator.geolocation) {
      showFeedback('danger', 'Trình duyệt không hỗ trợ định vị GPS.');
      return;
    }
    btnGetGps.disabled = true;
    btnGetGps.classList.add('locating');
    btnGetGps.textContent = 'Đang dò tín hiệu vệ tinh GPS...';

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        currentCoords = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        };
        btnGetGps.disabled = false;
        btnGetGps.classList.remove('locating');
        btnGetGps.textContent = 'Cập nhật lại vị trí GPS';
        updateGpsCard();
        updateCheckinButton();
      },
      (err) => {
        btnGetGps.disabled = false;
        btnGetGps.classList.remove('locating');
        btnGetGps.textContent = 'Lấy vị trí GPS hiện tại';
        let msg = 'Không lấy được vị trí GPS.';
        if (err.code === 1) msg = 'Bạn đã từ chối quyền vị trí. Hãy bật quyền Vị trí cho trình duyệt.';
        else if (err.code === 2) msg = 'Không xác định được vị trí. Hãy bật GPS trên điện thoại.';
        else if (err.code === 3) msg = 'Hết thời gian chờ GPS. Hãy đứng gần cửa sổ và thử lại.';
        showFeedback('danger', msg);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  });

  btnCheckin.addEventListener('click', async () => {
    clearFeedback();
    if (!selectedSession || !currentCoords) return;

    const mssv = mssvInput.value.trim().toUpperCase();
    const sessionCode = sessionCodeInput.value.trim().toUpperCase();
    if (!mssv) {
      showFeedback('danger', 'Vui lòng nhập MSSV.');
      return;
    }
    if (!sessionCode) {
      showFeedback('danger', 'Vui lòng nhập mã buổi học.');
      return;
    }
    localStorage.setItem('gps_last_mssv', mssv);

    btnCheckin.disabled = true;
    btnCheckin.textContent = 'Đang xác thực GPS & thiết bị...';

    try {
      const { hwSig, browserFp } = await getFingerprints();
      const res = await fetch('/api/attendance/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: selectedSession.id,
          mssv,
          sessionCode,
          lat: currentCoords.lat,
          lng: currentCoords.lng,
          accuracy: currentCoords.accuracy,
          deviceId: getDeviceId(),
          browserFp,
          hwSig,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showFeedback('danger', data.error || 'Điểm danh thất bại.');
      } else {
        localStorage.setItem(`gps_receipt_${selectedSession.id}`, JSON.stringify(data.data));
        showSuccessScreen(data.data);
      }
    } catch {
      showFeedback('danger', 'Lỗi kết nối máy chủ.');
    } finally {
      btnCheckin.textContent = 'Xác nhận điểm danh ngay';
      updateCheckinButton();
    }
  });

  // Pre-warm fingerprints & load sessions
  getFingerprints();
  loadOpenSessions();
})();
