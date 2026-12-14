// public/student.js
(function () {
  const sessionListEl = document.getElementById('sessionList');
  const btnRefreshSessions = document.getElementById('btnRefreshSessions');
  const mssvInput = document.getElementById('mssvInput');
  const btnGetGps = document.getElementById('btnGetGps');
  const gpsStatusEl = document.getElementById('gpsStatus');
  const btnCheckin = document.getElementById('btnCheckin');
  const feedbackBox = document.getElementById('feedbackBox');
  const httpsWarning = document.getElementById('httpsWarning');

  // Canh bao neu mo bang IP LAN khong phai HTTPS
  if (
    window.location.protocol !== 'https:' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  ) {
    httpsWarning.classList.remove('hidden');
  }

  // Tao / doc ma dinh danh thiet bi ben vung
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

  // Khoi phuc MSSV da nhap truoc do
  const savedMssv = localStorage.getItem('gps_last_mssv');
  if (savedMssv) mssvInput.value = savedMssv;

  let openSessions = [];
  let selectedSession = null;
  let currentCoords = null; // { lat, lng, accuracy }

  // Khoi tao ban do Leaflet
  const map = L.map('studentMap').setView([10.7769, 106.7009], 15);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap',
  }).addTo(map);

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
        color: '#3b82f6',
        fillColor: '#3b82f6',
        fillOpacity: 0.16,
      }).addTo(map);
      bounds.push(center);
    }

    if (currentCoords) {
      const pos = [currentCoords.lat, currentCoords.lng];
      userMarker = L.circleMarker(pos, {
        radius: 8,
        color: '#fff',
        weight: 2,
        fillColor: '#22c55e',
        fillOpacity: 1,
      })
        .addTo(map)
        .bindPopup('Vị trí của bạn');
      userAccCircle = L.circle(pos, {
        radius: currentCoords.accuracy,
        color: '#22c55e',
        weight: 1,
        fillOpacity: 0.08,
      }).addTo(map);
      bounds.push(pos);
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], 17);
    } else if (bounds.length === 2) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 18 });
    }

    updateGpsText();
  }

  function updateGpsText() {
    if (!currentCoords) {
      gpsStatusEl.textContent = 'Chưa lấy tọa độ GPS.';
      return;
    }
    let text = `GPS: ${currentCoords.lat.toFixed(6)}, ${currentCoords.lng.toFixed(6)} | Sai số: ±${Math.round(currentCoords.accuracy)}m`;
    if (selectedSession) {
      const dist = haversineClient(
        selectedSession.center_lat,
        selectedSession.center_lng,
        currentCoords.lat,
        currentCoords.lng
      );
      const inside = dist <= selectedSession.radius_m;
      text += ` | Cách lớp: ${Math.round(dist)}m (${inside ? 'TRONG PHẠM VI' : 'NGOÀI PHẠM VI'})`;
    }
    gpsStatusEl.textContent = text;
  }

  function renderSessions() {
    if (!openSessions.length) {
      sessionListEl.innerHTML =
        '<div class="alert alert-warn" style="margin:0;">Hiện chưa có phiên điểm danh nào đang mở.</div>';
      selectedSession = null;
      updateCheckinButton();
      return;
    }

    // Tu dong chon neu chi co 1 phien hoac url co ?session=ID
    const params = new URLSearchParams(window.location.search);
    const paramId = Number(params.get('session'));
    if (!selectedSession) {
      selectedSession =
        openSessions.find((s) => s.id === paramId) || openSessions[0];
    } else {
      selectedSession =
        openSessions.find((s) => s.id === selectedSession.id) || openSessions[0];
    }

    sessionListEl.innerHTML = openSessions
      .map((s) => {
        const isSel = selectedSession && selectedSession.id === s.id;
        return `
          <div class="session-item ${isSel ? 'selected' : ''}" data-id="${s.id}" style="cursor:pointer;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <strong>${s.class_code} - ${s.title}</strong>
              <span class="badge badge-green">Đang mở</span>
            </div>
            <div class="muted" style="margin-top:4px;">
              ${s.class_name}<br/>
              Bán kính: ${s.radius_m}m | Đóng lúc: ${s.end_time}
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
      sessionListEl.innerHTML = '<div class="alert alert-danger">Không kết nối được máy chủ.</div>';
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
    btnGetGps.textContent = 'Đang dò vệ tinh GPS...';

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        currentCoords = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        };
        btnGetGps.disabled = false;
        btnGetGps.textContent = 'Cập nhật lại vị trí GPS';
        renderMapLayers();
        updateCheckinButton();
      },
      (err) => {
        btnGetGps.disabled = false;
        btnGetGps.textContent = 'Lấy vị trí GPS hiện tại';
        let msg = 'Không lấy được vị trí GPS.';
        if (err.code === 1) msg = 'Bạn đã từ chối quyền truy cập vị trí. Hãy bật quyền Vị trí cho trình duyệt.';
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
    btnCheckin.textContent = 'Đang gửi điểm danh...';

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
          `${data.message} (Khoảng cách: ${data.data.distance_m}m, lúc ${data.data.checked_at})`
        );
      }
    } catch {
      showFeedback('danger', 'Lỗi kết nối máy chủ.');
    } finally {
      btnCheckin.textContent = 'Điểm danh ngay';
      updateCheckinButton();
    }
  });

  loadOpenSessions();
})();
