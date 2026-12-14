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

function seedIfEmpty() {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM classes').get();
  if (row.cnt > 0) return;

  const insertClass = db.prepare('INSERT INTO classes (code, name) VALUES (?, ?)');
  const classRes = insertClass.run('IT101', 'Lap trinh Web - Nhom 01');
  const classId = Number(classRes.lastInsertRowid);

  const insertStudent = db.prepare(
    'INSERT INTO students (class_id, mssv, full_name) VALUES (?, ?, ?)'
  );
  const sampleStudents = [
    ['210001', 'Nguyen Van An'],
    ['210002', 'Tran Thi Binh'],
    ['210003', 'Le Hoang Cuong'],
    ['210004', 'Pham Minh Duc'],
    ['210005', 'Vo Thi Em'],
  ];
  for (const [mssv, fullName] of sampleStudents) {
    insertStudent.run(classId, mssv, fullName);
  }
}

seedIfEmpty();

module.exports = { db, DB_PATH };
