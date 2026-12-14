// src/db.js
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'attendance.db');
const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

db.exec(`
  CREATE TABLE IF NOT EXISTS classes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    class_id INTEGER NOT NULL,
    mssv TEXT NOT NULL,
    full_name TEXT NOT NULL,
    UNIQUE(class_id, mssv),
    FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    class_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    session_code TEXT NOT NULL DEFAULT '',
    center_lat REAL NOT NULL,
    center_lng REAL NOT NULL,
    radius_m INTEGER NOT NULL DEFAULT 80,
    max_accuracy_m INTEGER NOT NULL DEFAULT 120,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    is_open INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS attendance_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL,
    mssv TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    accuracy_m REAL NOT NULL,
    distance_m REAL NOT NULL,
    device_id TEXT NOT NULL,
    browser_fp TEXT NOT NULL DEFAULT '',
    hw_sig TEXT NOT NULL DEFAULT '',
    ip_address TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('present', 'rejected')),
    reject_reason TEXT,
    checked_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);
  CREATE INDEX IF NOT EXISTS idx_logs_session ON attendance_logs(session_id);
  CREATE INDEX IF NOT EXISTS idx_logs_session_mssv ON attendance_logs(session_id, mssv);
  CREATE INDEX IF NOT EXISTS idx_logs_session_device ON attendance_logs(session_id, device_id);
`);

// Migration an toan cho DB cu
const sessCols = db.prepare('PRAGMA table_info(sessions)').all();
if (!sessCols.some((c) => c.name === 'session_code')) {
  db.exec("ALTER TABLE sessions ADD COLUMN session_code TEXT NOT NULL DEFAULT ''");
}
const logCols = db.prepare('PRAGMA table_info(attendance_logs)').all();
if (!logCols.some((c) => c.name === 'browser_fp')) {
  db.exec("ALTER TABLE attendance_logs ADD COLUMN browser_fp TEXT NOT NULL DEFAULT ''");
}
if (!logCols.some((c) => c.name === 'hw_sig')) {
  db.exec("ALTER TABLE attendance_logs ADD COLUMN hw_sig TEXT NOT NULL DEFAULT ''");
}

const TEE444_STUDENTS = [
  ['K235480106002', 'Nguyễn Văn An'],
  ['K235480106003', 'Phạm Thị Vân Anh'],
  ['K235480106004', 'Vũ Thế Anh'],
  ['K235480106006', 'Nguyễn Văn Cương'],
  ['K235480106008', 'Nguyễn Hữu Doan'],
  ['K235480106009', 'Bùi Xuân Dũng'],
  ['K235480106102', 'Nguyễn Duy'],
  ['K235480106010', 'Nguyễn Văn Duy'],
  ['K235480106012', 'Trần Đăng Duy'],
  ['K235480106105', 'Vũ Tuấn Đạt'],
  ['K235480106016', 'Hoàng Đình Điệp'],
  ['K235480106019', 'Đỗ Ngọc Hải'],
  ['K235480106020', 'Phan Văn Hải'],
  ['K235480106021', 'Trương Văn Hải'],
  ['K235480106022', 'Từ Văn Hải'],
  ['K235480106023', 'Nguyễn Minh Hạnh'],
  ['K235480106088', 'Nguyễn Thu Hằng'],
  ['K235480106025', 'Hoàng Đình Hiếu'],
  ['K235480106026', 'Nguyễn Mạnh Hiếu'],
  ['K235480106027', 'Nguyễn Xuân Hiếu'],
  ['K235480106090', 'Trần Quang Huy'],
  ['K235480106032', 'Đào Tuấn Hưng'],
  ['K235480106033', 'Lù Đình Hưng'],
  ['K235480106091', 'Nguyễn Phú Hưng'],
  ['K235480106034', 'Hà Ngọc Hoàng Khải'],
  ['K235480106035', 'Trần Văn Khải'],
  ['K235480106036', 'Vũ Văn Khánh'],
  ['K235480106037', 'Nguyễn Trung Kiên'],
  ['K235480106038', 'Phạm Trung Kiên'],
  ['K235480106109', 'Dương Đình Kiền'],
  ['K235480106039', 'Trần Tùng Lâm'],
  ['K235480106041', 'Bùi Duy Linh'],
  ['K235480106094', 'Hoàng Linh'],
  ['K235480106095', 'Nguyễn Phạm Đan Linh'],
  ['K235480106043', 'Nguyễn Thị Ngọc Linh'],
  ['K235480106044', 'Bùi Hoàng Long'],
  ['K235480106045', 'Chu Đặng Trung Long'],
  ['K235480106046', 'Hoàng Nhất Long'],
  ['K235480106047', 'Nguyễn Việt Long'],
  ['K235480106049', 'Vi Hồng Mai'],
  ['K235480106082', 'Nguyễn Văn Mạnh'],
  ['K235480106097', 'Nguyễn Hữu Nhật Minh'],
  ['K235480106050', 'Trần Ngọc Minh'],
  ['K235480106001', 'Trần Nhất Nam'],
  ['K235480106051', 'Lương Bảo Ngọc'],
  ['K235480106052', 'Ngô Văn Nguyên'],
  ['K235480106055', 'Hoàng Trường Phúc'],
  ['K235480106056', 'Dương Thị Anh Phương'],
  ['K235480106057', 'Trần Đình Quang'],
  ['K235480106058', 'Đoàn Minh Quân'],
  ['K235480106059', 'Trịnh Xuân Quyền'],
  ['K235480106060', 'Nguyễn Văn Sang'],
  ['K235480106061', 'Đàm Ngọc Sơn'],
  ['K235480106099', 'Phạm Thanh Sơn'],
  ['K235480106062', 'Hoàng Văn Tài'],
  ['K235480106063', 'Chu Trọng Tấn'],
  ['K235480106064', 'Nguyễn Văn Thanh'],
  ['K235480106066', 'Mông Chí Thành'],
  ['K235480106068', 'Lê Đỗ Hoàng Thiện'],
  ['K235480106069', 'Nguyễn Đăng Thịnh'],
  ['K235480106070', 'Trần Thị Thùy'],
  ['K235480106104', 'Lưu Minh Trí'],
  ['K235480106074', 'Đinh Văn Trường'],
  ['K225480106069', 'Lê Ngọc Tú'],
  ['K235480106075', 'Nguyễn Văn Tuân'],
  ['K235480106076', 'Nghiêm Văn Tuấn'],
  ['K235480106077', 'Nguyễn Văn Tuyến'],
  ['K235480106078', 'Vũ Thị Ánh Tuyết'],
  ['LAOS225001', 'Panyasack Vilasack'],
  ['K235480106100', 'Hoàng Công Vinh'],
  ['K235480106101', 'Lê Đức Vinh'],
  ['K235480106080', 'Trần Hoàng Xuân Vũ'],
  ['K235510205299', 'Trần Lâm Vũ'],
  ['K235480106081', 'Nguyễn Thị Như Ý'],
];

const DEFAULT_CLASSES = [
  ['TEE444', 'Hệ quản trị cơ sở dữ liệu phân tán (59KMT - GV: Nguyễn Thị Hương)'],
  ['TEE443', 'Đảm bảo chất lượng và Kiểm thử phần mềm (59KMT)'],
  ['TEE0419', 'Phát triển ứng dụng trên thiết bị di động (59KMT)'],
  ['WSH442', 'Thực tập chuyên ngành Công nghệ phần mềm (59KMT)'],
  ['TEE321', 'Xử lý ảnh (59KMT)'],
];

function seedDefaultClasses() {
  // Xoa lop mau cu IT101 neu chua co du lieu phien
  const oldClass = db.prepare("SELECT id FROM classes WHERE code = 'IT101'").get();
  if (oldClass) {
    const sessCnt = db.prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE class_id = ?').get(oldClass.id).cnt;
    if (sessCnt === 0) {
      db.prepare('DELETE FROM classes WHERE id = ?').run(oldClass.id);
    }
  }

  const insertStudent = db.prepare(
    'INSERT OR IGNORE INTO students (class_id, mssv, full_name) VALUES (?, ?, ?)'
  );

  for (const [code, name] of DEFAULT_CLASSES) {
    let cls = db.prepare('SELECT id, name FROM classes WHERE code = ?').get(code);
    let classId;
    if (!cls) {
      const res = db.prepare('INSERT INTO classes (code, name) VALUES (?, ?)').run(code, name);
      classId = Number(res.lastInsertRowid);
    } else {
      classId = cls.id;
      if (code === 'TEE444' && !cls.name.includes('Hệ quản trị')) {
        db.prepare('UPDATE classes SET name = ? WHERE id = ?').run(name, classId);
      }
    }

    for (const [mssv, fullName] of TEE444_STUDENTS) {
      insertStudent.run(classId, mssv, fullName);
    }
  }
}

seedDefaultClasses();

module.exports = { db, DB_PATH };
