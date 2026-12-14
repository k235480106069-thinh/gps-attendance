// src/server.js
const path = require('node:path');
const express = require('express');
const multer = require('multer');
const ExcelJS = require('exceljs');
const QRCode = require('qrcode');
const { db } = require('./db');
const { haversineDistance, isValidCoord } = require('./geo');
const { buildSessionWorkbook } = require('./excel');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ADMIN_PIN = process.env.ADMIN_PIN || '123456';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

app.set('trust proxy', true);
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/gv', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'gv.html'));
});

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function nowLocalIso() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function addMinutesLocalIso(minutes) {
  const d = new Date(Date.now() + minutes * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function requireAdmin(req, res, next) {
  const pin = req.headers['x-admin-pin'] || req.query.pin;
  if (pin !== ADMIN_PIN) {
    return res.status(401).json({ error: 'Sai ma PIN giang vien' });
  }
  next();
}

function buildSessionReport(sessionId) {
  const session = db
    .prepare(
      `SELECT s.*, c.code AS class_code, c.name AS class_name
       FROM sessions s
       JOIN classes c ON c.id = s.class_id
       WHERE s.id = ?`
    )
    .get(sessionId);

  if (!session) return null;

  const students = db
    .prepare('SELECT id, mssv, full_name FROM students WHERE class_id = ? ORDER BY mssv ASC')
    .all(session.class_id);

  const presentLogs = db
    .prepare(
      `SELECT * FROM attendance_logs
       WHERE session_id = ? AND status = 'present'
       ORDER BY checked_at ASC`
    )
    .all(sessionId);

  const presentByMssv = new Map();
  for (const log of presentLogs) {
    presentByMssv.set(log.mssv.toUpperCase(), log);
  }

  const roster = students.map((st) => {
    const log = presentByMssv.get(st.mssv.toUpperCase());
    if (log) {
      return {
        mssv: st.mssv,
        full_name: st.full_name,
        status: 'present',
        lat: log.lat,
        lng: log.lng,
        accuracy_m: log.accuracy_m,
        distance_m: log.distance_m,
        device_id: log.device_id,
        ip_address: log.ip_address,
        checked_at: log.checked_at,
      };
    }
    return {
      mssv: st.mssv,
      full_name: st.full_name,
      status: 'absent',
      lat: null,
      lng: null,
      accuracy_m: null,
      distance_m: null,
      device_id: null,
      ip_address: null,
      checked_at: null,
    };
  });

  const rejected = db
    .prepare(
      `SELECT * FROM attendance_logs
       WHERE session_id = ? AND status = 'rejected'
       ORDER BY checked_at DESC`
    )
    .all(sessionId);

  const total = roster.length;
  const present = roster.filter((r) => r.status === 'present').length;
  const absent = total - present;
  const rate = total > 0 ? Math.round((present / total) * 1000) / 10 : 0;

  return {
    session,
    summary: {
      total,
      present,
      absent,
      rate,
      rejected_count: rejected.length,
    },
    roster,
    rejected,
  };
}

// ================= PUBLIC (STUDENT) API =================

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: nowLocalIso() });
});

app.get('/api/sessions/open', (_req, res) => {
  const now = nowLocalIso();
  const sessions = db
    .prepare(
      `SELECT s.id, s.title, s.center_lat, s.center_lng, s.radius_m, s.max_accuracy_m,
              s.start_time, s.end_time, c.code AS class_code, c.name AS class_name
       FROM sessions s
       JOIN classes c ON c.id = s.class_id
       WHERE s.is_open = 1 AND s.end_time >= ?
       ORDER BY s.id DESC`
    )
    .all(now);
  res.json({ sessions, server_time: now });
});

app.get('/api/students/lookup', (req, res) => {
  const mssv = String(req.query.mssv || '').trim().toUpperCase();
  const sessionId = Number(req.query.sessionId || 0);
  if (!mssv) return res.json({ found: false });

  let student = null;
  if (sessionId) {
    const sess = db.prepare('SELECT class_id FROM sessions WHERE id = ?').get(sessionId);
    if (sess) {
      student = db
        .prepare('SELECT mssv, full_name FROM students WHERE class_id = ? AND UPPER(mssv) = ?')
        .get(sess.class_id, mssv);
    }
  }
  if (!student && !sessionId) {
    student = db
      .prepare('SELECT mssv, full_name FROM students WHERE UPPER(mssv) = ? LIMIT 1')
      .get(mssv);
  }

  if (!student) return res.json({ found: false });
  res.json({ found: true, mssv: student.mssv, full_name: student.full_name });
});

app.post('/api/attendance/checkin', (req, res) => {
  const { sessionId, mssv, sessionCode, lat, lng, accuracy, deviceId, browserFp, hwSig } = req.body || {};

  const sid = Number(sessionId);
  const cleanMssv = String(mssv || '').trim().toUpperCase();
  const cleanCode = String(sessionCode || '').trim().toUpperCase();
  const cleanDevice = String(deviceId || '').trim().slice(0, 80);
  const cleanBrowserFp = String(browserFp || '').trim().slice(0, 80);
  const cleanHwSig = String(hwSig || '').trim().slice(0, 80);
  const numLat = Number(lat);
  const numLng = Number(lng);
  const numAcc = Number(accuracy);
  const ip = getClientIp(req);

  if (!sid || !cleanMssv) {
    return res.status(400).json({ error: 'Vui long chon phien va nhap MSSV.' });
  }
  if (!cleanDevice) {
    return res.status(400).json({ error: 'Thieu ma dinh danh thiet bi.' });
  }
  if (!isValidCoord(numLat, numLng) || !Number.isFinite(numAcc) || numAcc < 0) {
    return res.status(400).json({ error: 'Toa do GPS khong hop le.' });
  }

  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sid);
  if (!session) {
    return res.status(404).json({ error: 'Khong tim thay phien diem danh.' });
  }

  const now = nowLocalIso();
  if (!session.is_open || now > session.end_time) {
    return res.status(400).json({ error: 'Phien diem danh da dong hoac het gio.' });
  }

  const distance = haversineDistance(session.center_lat, session.center_lng, numLat, numLng);
  const roundedDist = Math.round(distance * 10) / 10;
  const roundedAcc = Math.round(numAcc * 10) / 10;

  const insertLog = db.prepare(
    `INSERT INTO attendance_logs
      (session_id, mssv, lat, lng, accuracy_m, distance_m, device_id, browser_fp, hw_sig, ip_address, status, reject_reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  // 0. Kiem tra ma buoi hoc (bat buoc dung neu phien co ma)
  const expectedCode = String(session.session_code || '').trim().toUpperCase();
  if (expectedCode && cleanCode !== expectedCode) {
    insertLog.run(sid, cleanMssv, numLat, numLng, roundedAcc, roundedDist, cleanDevice, cleanBrowserFp, cleanHwSig, ip, 'rejected', 'Sai ma buoi hoc');
    return res.status(403).json({
      error: 'Sai mã buổi học. Vui lòng nhập đúng mã do giảng viên cung cấp.',
    });
  }

  // 1. Kiem tra MSSV co trong lop khong
  const student = db
    .prepare('SELECT * FROM students WHERE class_id = ? AND UPPER(mssv) = ?')
    .get(session.class_id, cleanMssv);

  if (!student) {
    insertLog.run(sid, cleanMssv, numLat, numLng, roundedAcc, roundedDist, cleanDevice, cleanBrowserFp, cleanHwSig, ip, 'rejected', 'MSSV khong thuoc lop nay');
    return res.status(404).json({ error: `MSSV ${cleanMssv} khong co trong danh sach lop.` });
  }

  // 2. Kiem tra da diem danh chua
  const existingMssv = db
    .prepare("SELECT id, checked_at FROM attendance_logs WHERE session_id = ? AND UPPER(mssv) = ? AND status = 'present'")
    .get(sid, cleanMssv);

  if (existingMssv) {
    return res.status(409).json({
      error: `MSSV ${cleanMssv} da diem danh luc ${existingMssv.checked_at}.`,
    });
  }

  // 3A. Chong diem danh ho lop 1: Trung device_id (localStorage / cookie)
  const existingDevice = db
    .prepare("SELECT mssv FROM attendance_logs WHERE session_id = ? AND device_id = ? AND status = 'present'")
    .get(sid, cleanDevice);

  if (existingDevice) {
    const reason = `Trung thiet bi (DeviceID) voi MSSV ${existingDevice.mssv}`;
    insertLog.run(sid, cleanMssv, numLat, numLng, roundedAcc, roundedDist, cleanDevice, cleanBrowserFp, cleanHwSig, ip, 'rejected', reason);
    return res.status(403).json({
      error: `Thiết bị này đã điểm danh cho MSSV ${existingDevice.mssv}. Không thể điểm danh hộ.`,
    });
  }

  // 3B. Chong diem danh ho lop 2: Trung dau van tay trinh duyet (chan tab an danh / xoa cookie / doi Wi-Fi sang 4G)
  if (cleanBrowserFp) {
    const existingFp = db
      .prepare("SELECT mssv FROM attendance_logs WHERE session_id = ? AND browser_fp = ? AND status = 'present'")
      .get(sid, cleanBrowserFp);
    if (existingFp) {
      const reason = `Trung dau van tay trinh duyet (an danh/doi mang) voi MSSV ${existingFp.mssv}`;
      insertLog.run(sid, cleanMssv, numLat, numLng, roundedAcc, roundedDist, cleanDevice, cleanBrowserFp, cleanHwSig, ip, 'rejected', reason);
      return res.status(403).json({
        error: `Phát hiện thiết bị đã điểm danh cho MSSV ${existingFp.mssv} (chặn ẩn danh / đổi mạng).`,
      });
    }
  }

  // 3C. Chong diem danh ho lop 3: 1 may mo 2 app / 2 trinh duyet khac nhau (ke ca doi Wi-Fi sang 4G)
  // Kiem tra trung chu ky phan cung (GPU + Man hinh + DPI + CPU + Timezone) + cung vi tri GPS (<= 20m trong 5 phut) hoac cung IP
  if (cleanHwSig) {
    const sameHwLogs = db
      .prepare(
        "SELECT mssv, lat, lng, accuracy_m, ip_address, checked_at FROM attendance_logs WHERE session_id = ? AND hw_sig = ? AND status = 'present'"
      )
      .all(sid, cleanHwSig);

    for (const prev of sameHwLogs) {
      const pairDist = haversineDistance(prev.lat, prev.lng, numLat, numLng);
      const sameIp = prev.ip_address === ip;
      const sameFix = pairDist <= 20 || (Math.abs(prev.accuracy_m - roundedAcc) <= 2 && pairDist <= 35);
      if (sameIp || sameFix) {
        const reason = `Nghi van 1 may dung 2 app diem danh ho MSSV ${prev.mssv} (trung phan cung, lech ${Math.round(pairDist)}m)`;
        insertLog.run(sid, cleanMssv, numLat, numLng, roundedAcc, roundedDist, cleanDevice, cleanBrowserFp, cleanHwSig, ip, 'rejected', reason);
        return res.status(403).json({
          error: `Phát hiện dùng chung thiết bị (2 app/trình duyệt) đã điểm danh cho MSSV ${prev.mssv}. Không thể điểm danh hộ.`,
        });
      }
    }
  }

  // 4. Kiem tra sai so GPS (linh hoat trong nha / laptop, chi chan tin hieu qua ao > maxAllowedAcc)
  const effectiveMaxAcc = Math.max(session.max_accuracy_m || 500, session.radius_m * 2, 500);
  if (numAcc > effectiveMaxAcc) {
    const reason = `Sai so GPS qua lon (${roundedAcc}m > ${effectiveMaxAcc}m)`;
    insertLog.run(sid, cleanMssv, numLat, numLng, roundedAcc, roundedDist, cleanDevice, cleanBrowserFp, cleanHwSig, ip, 'rejected', reason);
    return res.status(400).json({
      error: `Tín hiệu GPS quá yếu (sai số ${roundedAcc}m, yêu cầu <= ${effectiveMaxAcc}m). Hãy bật GPS độ chính xác cao và thử lại.`,
      distance_m: roundedDist,
      accuracy_m: roundedAcc,
    });
  }

  // 5. Kiem tra khoang cach Haversine
  if (distance > session.radius_m) {
    const reason = `Ngoai pham vi (${roundedDist}m > ${session.radius_m}m)`;
    insertLog.run(sid, cleanMssv, numLat, numLng, roundedAcc, roundedDist, cleanDevice, cleanBrowserFp, cleanHwSig, ip, 'rejected', reason);
    return res.status(403).json({
      error: `Bạn đang ở ngoài phạm vi lớp học (${roundedDist}m, cho phép <= ${session.radius_m}m).`,
      distance_m: roundedDist,
      radius_m: session.radius_m,
    });
  }

  // Thanh cong
  insertLog.run(sid, student.mssv, numLat, numLng, roundedAcc, roundedDist, cleanDevice, cleanBrowserFp, cleanHwSig, ip, 'present', null);

  const clsInfo = db.prepare('SELECT code, name FROM classes WHERE id = ?').get(session.class_id);

  res.json({
    ok: true,
    message: `Điểm danh thành công cho ${student.full_name} (${student.mssv})!`,
    data: {
      session_id: sid,
      session_title: session.title,
      class_code: clsInfo?.code || '',
      class_name: clsInfo?.name || '',
      mssv: student.mssv,
      full_name: student.full_name,
      distance_m: roundedDist,
      accuracy_m: roundedAcc,
      checked_at: now,
    },
  });
});

// ================= ADMIN (LECTURER) API =================

app.post('/api/admin/login', (req, res) => {
  const { pin } = req.body || {};
  if (pin !== ADMIN_PIN) {
    return res.status(401).json({ error: 'Sai ma PIN giang vien.' });
  }
  res.json({ ok: true });
});

app.get('/api/admin/classes', requireAdmin, (_req, res) => {
  const classes = db
    .prepare(
      `SELECT c.*,
              (SELECT COUNT(*) FROM students st WHERE st.class_id = c.id) AS student_count
       FROM classes c
       ORDER BY c.id DESC`
    )
    .all();
  res.json({ classes });
});

app.post('/api/admin/classes', requireAdmin, (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const name = String(req.body?.name || '').trim();
  if (!code || !name) {
    return res.status(400).json({ error: 'Can nhap ma lop va ten lop.' });
  }
  try {
    const info = db.prepare('INSERT INTO classes (code, name) VALUES (?, ?)').run(code, name);
    res.status(201).json({ id: Number(info.lastInsertRowid), code, name });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Ma lop da ton tai.' });
    }
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/classes/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM classes WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.get('/api/admin/classes/:id/students', requireAdmin, (req, res) => {
  const students = db
    .prepare('SELECT id, mssv, full_name FROM students WHERE class_id = ? ORDER BY mssv ASC')
    .all(Number(req.params.id));
  res.json({ students });
});

app.post('/api/admin/classes/:id/students', requireAdmin, (req, res) => {
  const classId = Number(req.params.id);
  const mssv = String(req.body?.mssv || '').trim().toUpperCase();
  const fullName = String(req.body?.full_name || '').trim();
  if (!mssv || !fullName) {
    return res.status(400).json({ error: 'Can nhap MSSV va ho ten.' });
  }
  try {
    const info = db
      .prepare('INSERT INTO students (class_id, mssv, full_name) VALUES (?, ?, ?)')
      .run(classId, mssv, fullName);
    res.status(201).json({ id: Number(info.lastInsertRowid), mssv, full_name: fullName });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'MSSV da ton tai trong lop nay.' });
    }
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/classes/:id/students/bulk', requireAdmin, (req, res) => {
  const classId = Number(req.params.id);
  const rawText = String(req.body?.text || '');
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const insert = db.prepare(
    'INSERT OR IGNORE INTO students (class_id, mssv, full_name) VALUES (?, ?, ?)'
  );

  let added = 0;
  for (const line of lines) {
    const parts = line.split(/[,;\t]/).map((p) => p.trim());
    if (parts.length < 2) continue;
    const mssv = parts[0].toUpperCase();
    const fullName = parts.slice(1).join(' ').trim();
    if (!mssv || !fullName) continue;
    const r = insert.run(classId, mssv, fullName);
    if (r.changes > 0) added++;
  }
  res.json({ ok: true, added });
});

app.post('/api/admin/classes/:id/students/upload', requireAdmin, upload.single('file'), async (req, res) => {
  const classId = Number(req.params.id);
  if (!req.file) {
    return res.status(400).json({ error: 'Chua chon file Excel/CSV.' });
  }

  const insert = db.prepare(
    'INSERT OR IGNORE INTO students (class_id, mssv, full_name) VALUES (?, ?, ?)'
  );
  let added = 0;

  try {
    const ext = path.extname(req.file.originalname).toLowerCase();
    if (ext === '.csv') {
      const text = req.file.buffer.toString('utf8');
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      for (const line of lines) {
        const parts = line.split(/[,;\t]/).map((p) => p.trim().replace(/^"|"$/g, ''));
        if (parts.length < 2) continue;
        if (parts[0].toLowerCase() === 'mssv') continue;
        const r = insert.run(classId, parts[0].toUpperCase(), parts[1]);
        if (r.changes > 0) added++;
      }
    } else {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(req.file.buffer);
      const ws = wb.worksheets[0];
      if (!ws) return res.status(400).json({ error: 'File Excel rong.' });

      // Tu dong phat hien dinh dang mau truong (Stt | Ma SV | Ho lot | Ten) hoac 2 cot (MSSV | Ho ten)
      let mode = 'simple';
      let headerRowNum = 0;
      ws.eachRow((row, rowNumber) => {
        if (headerRowNum > 0) return;
        const c1 = String(row.getCell(1).value || '').trim().toLowerCase();
        const c2 = String(row.getCell(2).value || '').trim().toLowerCase();
        const c3 = String(row.getCell(3).value || '').trim().toLowerCase();
        if (c2.includes('mã sv') || c2.includes('ma sv') || c2 === 'mssv') {
          mode = c3.includes('họ') || c3.includes('ho') ? 'school' : 'school_3col';
          headerRowNum = rowNumber;
        } else if (rowNumber === 1 && (c1.includes('mssv') || c1.includes('mã sv'))) {
          mode = 'simple';
          headerRowNum = 1;
        }
      });

      ws.eachRow((row, rowNumber) => {
        if (rowNumber <= headerRowNum) return;
        let mssv = '';
        let fullName = '';
        if (mode === 'school') {
          mssv = String(row.getCell(2).value || '').trim();
          const hoLot = String(row.getCell(3).value || '').trim();
          const ten = String(row.getCell(4).value || '').trim();
          fullName = `${hoLot} ${ten}`.trim();
        } else if (mode === 'school_3col') {
          mssv = String(row.getCell(2).value || '').trim();
          fullName = String(row.getCell(3).value || '').trim();
        } else {
          mssv = String(row.getCell(1).value || '').trim();
          fullName = String(row.getCell(2).value || '').trim();
        }
        if (!mssv || !fullName) return;
        const r = insert.run(classId, mssv.toUpperCase(), fullName);
        if (r.changes > 0) added++;
      });
    }
    res.json({ ok: true, added });
  } catch (err) {
    res.status(400).json({ error: `Khong doc duoc file: ${err.message}` });
  }
});

app.delete('/api/admin/students/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM students WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.get('/api/admin/sessions', requireAdmin, (_req, res) => {
  const sessions = db
    .prepare(
      `SELECT s.*, c.code AS class_code, c.name AS class_name,
              (SELECT COUNT(*) FROM attendance_logs l WHERE l.session_id = s.id AND l.status = 'present') AS present_count,
              (SELECT COUNT(*) FROM students st WHERE st.class_id = s.class_id) AS total_students
       FROM sessions s
       JOIN classes c ON c.id = s.class_id
       ORDER BY s.id DESC`
    )
    .all();
  res.json({ sessions, server_time: nowLocalIso() });
});

function formatDefaultSessionTitle() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `Điểm danh ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function generateSessionCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

app.post('/api/admin/sessions', requireAdmin, (req, res) => {
  const { class_id, title, session_code, center_lat, center_lng, radius_m, max_accuracy_m, duration_min } = req.body || {};
  let classId = Number(class_id);
  if (!classId) {
    const defCls = db.prepare('SELECT id FROM classes ORDER BY id ASC LIMIT 1').get();
    if (!defCls) {
      return res.status(400).json({ error: 'Chua co lop hoc nao trong he thong.' });
    }
    classId = defCls.id;
  }

  const lat = Number(center_lat);
  const lng = Number(center_lng);
  const radius = Math.max(10, Math.min(2000, Number(radius_m || 80)));
  const maxAcc = Math.max(500, Math.min(3000, Number(max_accuracy_m || Math.max(500, radius * 2))));
  const duration = Math.max(1, Math.min(480, Number(duration_min || 15)));
  const cleanTitle = String(title || '').trim() || formatDefaultSessionTitle();
  const cleanSessionCode = String(session_code || '').trim().toUpperCase().slice(0, 20) || generateSessionCode();

  if (!isValidCoord(lat, lng)) {
    return res.status(400).json({ error: 'Can lay vi tri GPS phong hoc truoc khi tao phien.' });
  }

  const startTime = nowLocalIso();
  const endTime = addMinutesLocalIso(duration);

  const info = db
    .prepare(
      `INSERT INTO sessions (class_id, title, session_code, center_lat, center_lng, radius_m, max_accuracy_m, start_time, end_time, is_open)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    )
    .run(classId, cleanTitle, cleanSessionCode, lat, lng, radius, maxAcc, startTime, endTime);

  const cls = db.prepare('SELECT code, name FROM classes WHERE id = ?').get(classId);

  res.status(201).json({
    id: Number(info.lastInsertRowid),
    class_code: cls?.code || '',
    class_name: cls?.name || '',
    title: cleanTitle,
    session_code: cleanSessionCode,
    radius_m: radius,
    start_time: startTime,
    end_time: endTime,
  });
});

app.get('/api/sessions/:id/qr', async (req, res) => {
  const id = Number(req.params.id);
  const s = db.prepare('SELECT id, session_code FROM sessions WHERE id = ?').get(id);
  if (!s) return res.status(404).send('Khong tim thay phien.');

  const proto = req.headers['x-forwarded-proto']?.split(',')[0] || req.protocol || 'https';
  const host = req.get('host');
  const codeQuery = s.session_code ? `&code=${encodeURIComponent(s.session_code)}` : '';
  const checkinUrl = `${proto}://${host}/?session=${id}${codeQuery}`;

  try {
    const pngBuffer = await QRCode.toBuffer(checkinUrl, {
      type: 'png',
      width: 520,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store');
    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', `attachment; filename="qr-diem-danh-phien-${id}.png"`);
    }
    res.send(pngBuffer);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

app.patch('/api/admin/sessions/:id/toggle', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const s = db.prepare('SELECT id, is_open FROM sessions WHERE id = ?').get(id);
  if (!s) return res.status(404).json({ error: 'Khong tim thay phien.' });

  const nextState = s.is_open ? 0 : 1;
  // Neu mo lai phien da het gio, gia han them 15 phut
  if (nextState === 1) {
    const newEnd = addMinutesLocalIso(15);
    db.prepare('UPDATE sessions SET is_open = 1, end_time = CASE WHEN end_time < ? THEN ? ELSE end_time END WHERE id = ?').run(
      nowLocalIso(),
      newEnd,
      id
    );
  } else {
    db.prepare('UPDATE sessions SET is_open = 0 WHERE id = ?').run(id);
  }
  res.json({ ok: true, is_open: nextState });
});

app.delete('/api/admin/sessions/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.get('/api/admin/sessions/:id/report', requireAdmin, (req, res) => {
  const report = buildSessionReport(Number(req.params.id));
  if (!report) return res.status(404).json({ error: 'Khong tim thay phien.' });
  res.json(report);
});

app.get('/api/admin/sessions/:id/export', requireAdmin, async (req, res) => {
  const report = buildSessionReport(Number(req.params.id));
  if (!report) return res.status(404).json({ error: 'Khong tim thay phien.' });

  const wb = await buildSessionWorkbook(report);
  const safeCode = report.session.class_code.replace(/[^a-zA-Z0-9_-]/g, '');
  const filename = `diem-danh-${safeCode}-phien-${report.session.id}.xlsx`;

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

  await wb.xlsx.write(res);
  res.end();
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`GPS Attendance Web running at http://localhost:${PORT}`);
  console.log(`Student UI: http://localhost:${PORT}/`);
  console.log(`Admin UI:   http://localhost:${PORT}/gv (PIN: ${ADMIN_PIN})`);
});
