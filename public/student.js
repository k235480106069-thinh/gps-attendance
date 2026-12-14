// public/student.js
(function () {
  const sessionListEl = document.getElementById('sessionList');
  const btnRefreshSessions = document.getElementById('btnRefreshSessions');
  const mssvInput = document.getElementById('mssvInput');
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

  function getDeviceId() {
    let id = localStorage.getItem('gps_device_id');
    if (!id) {
      const rand =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      id = `dev_${rand.slice(0, 24)}`;
      localStorage.setItem('gps_device_id', id);
    }
    return id;
  }

  const savedMssv = localStorage.getItem('gps_last_mssv');
  if (savedMssv) mssvInput.value = savedMssv;

  let openSessions = [];
  let selectedSession = null;
  let currentCoords = null;

  const map = L.map('studentMap').setView([21.585, 105.806], 15);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    maxZoom: 20,
    attribution: '&copy; OpenStreetMap &copy; CARTO',
  }).addTo(map);
  setTimeout(() => map.invalidateSize(), 200);

  let roomMarker = null;
  let roomCircle = null;
  let userMarker = null;
  let userAccCircle = null;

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
    btnCheckin.disabled = !(selectedSession && currentCoords && mssvInput.value.trim().length > 0);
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

    gpsStatusEl.textContent = `${currentCoords.lat.toFixed(5)}, ${currentCoords.lng.toFixed(5)} • Sai số ±${Math.round(currentCoords.accuracy)}m`;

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

  function renderMapLayers() {
    if (roomMarker) map.removeLayer(roomMarker);
    if (roomCircle) map.removeLayer(roomCircle);
    if (userMarker) map.removeLayer(userMarker);
    if (userAccCircle) map.removeLayer(userAccCircle);

    const bounds = [];

    if (selectedSession) {
      const center = [selectedSession.center_lat, selectedSession.center_lng];
      roomMarker = L.marker(center).addTo(map).bindPopup(`Phòng học: ${selectedSession.title}`);
      roomCircle = L.circle(center, {
        radius: selectedSession.radius_m,
        color: '#4f46e5',
        weight: 2,
        fillColor: '#4f46e5',
        fillOpacity: 0.14,
      }).addTo(map);
      bounds.push(center);
    }

    if (currentCoords) {
      const pos = [currentCoords.lat, currentCoords.lng];
      userMarker = L.circleMarker(pos, {
        radius: 8,
        color: '#fff',
        weight: 2.5,
        fillColor: '#059669',
        fillOpacity: 1,
      })
        .addTo(map)
        .bindPopup('Vị trí của bạn');
      userAccCircle = L.circle(pos, {
        radius: currentCoords.accuracy,
        color: '#059669',
        weight: 1,
        fillOpacity: 0.1,
      }).addTo(map);
      bounds.push(pos);
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], 17);
    } else if (bounds.length === 2) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 18 });
    }

    updateGpsCard();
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
        renderMapLayers();
        updateCheckinButton();
      });
    });

    renderMapLayers();
    updateCheckinButton();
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
  mssvInput.addEventListener('input', updateCheckinButton);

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
        renderMapLayers();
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
    if (!mssv) {
      showFeedback('danger', 'Vui lòng nhập MSSV.');
      return;
    }
    localStorage.setItem('gps_last_mssv', mssv);

    btnCheckin.disabled = true;
    btnCheckin.textContent = 'Đang xác thực GPS...';

    try {
      const res = await fetch('/api/attendance/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: selectedSession.id,
          mssv,
          lat: currentCoords.lat,
          lng: currentCoords.lng,
          accuracy: currentCoords.accuracy,
          deviceId: getDeviceId(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showFeedback('danger', data.error || 'Điểm danh thất bại.');
      } else {
        showFeedback(
          'success',
          `${data.message} Khoảng cách: ${data.data.distance_m}m • Lúc ${data.data.checked_at}`
        );
      }
    } catch {
      showFeedback('danger', 'Lỗi kết nối máy chủ.');
    } finally {
      btnCheckin.textContent = 'Xác nhận điểm danh ngay';
      updateCheckinButton();
    }
  });

  loadOpenSessions();
})();
