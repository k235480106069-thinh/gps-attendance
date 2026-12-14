// src/excel.js
const ExcelJS = require('exceljs');

/**
 * Tao workbook Excel (.xlsx) gom 3 sheet: DiemDanh, TongHop, BiChan
 */
async function buildSessionWorkbook(report) {
  const { session, summary, roster, rejected } = report;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GPS Attendance Web';
  wb.created = new Date();

  // --- Sheet 1: Danh sach diem danh ---
  const ws = wb.addWorksheet('DiemDanh');
  ws.columns = [
    { header: 'STT', key: 'stt', width: 6 },
    { header: 'MSSV', key: 'mssv', width: 15 },
    { header: 'Ho va ten', key: 'full_name', width: 28 },
    { header: 'Trang thai', key: 'status_text', width: 14 },
    { header: 'Khoang cach (m)', key: 'distance_m', width: 17 },
    { header: 'Sai so GPS (m)', key: 'accuracy_m', width: 16 },
    { header: 'Thoi gian diem danh', key: 'checked_at', width: 22 },
    { header: 'Dia chi IP', key: 'ip_address', width: 18 },
    { header: 'Ma thiet bi', key: 'device_id', width: 22 },
  ];

  // Style header
  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E3A8A' },
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
  headerRow.height = 24;

  roster.forEach((item, idx) => {
    const isPresent = item.status === 'present';
    const row = ws.addRow({
      stt: idx + 1,
      mssv: item.mssv,
      full_name: item.full_name,
      status_text: isPresent ? 'Co mat' : 'Vang',
      distance_m: isPresent ? Math.round(item.distance_m * 10) / 10 : '',
      accuracy_m: isPresent ? Math.round(item.accuracy_m * 10) / 10 : '',
      checked_at: isPresent ? item.checked_at : '',
      ip_address: isPresent ? item.ip_address : '',
      device_id: isPresent ? item.device_id : '',
    });

    const statusCell = row.getCell('status_text');
    statusCell.alignment = { horizontal: 'center' };
    statusCell.font = {
      bold: true,
      color: { argb: isPresent ? 'FF166534' : 'FF991B1B' },
    };
    statusCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isPresent ? 'FFDCFCE7' : 'FFFEE2E2' },
    };

    row.getCell('stt').alignment = { horizontal: 'center' };
    row.getCell('mssv').alignment = { horizontal: 'center' };
  });

  ws.eachRow((row) => {
    row.eachCell((cell) => {
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
        left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
        bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } },
        right: { style: 'thin', color: { argb: 'FFD1D5DB' } },
      };
    });
  });

  // --- Sheet 2: Tong hop ---
  const wsSummary = wb.addWorksheet('TongHop');
  wsSummary.columns = [
    { header: 'Thong tin', key: 'label', width: 28 },
    { header: 'Gia tri', key: 'value', width: 40 },
  ];
  const sHeader = wsSummary.getRow(1);
  sHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sHeader.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F766E' },
  };
  sHeader.height = 24;

  const summaryRows = [
    ['Ma lop', session.class_code],
    ['Ten lop', session.class_name],
    ['Buoi diem danh', session.title],
    ['Ma buoi hoc', session.session_code || ''],
    ['Thoi gian bat dau', session.start_time],
    ['Thoi gian ket thuc', session.end_time],
    ['Toa do tam (Lat, Lng)', `${session.center_lat}, ${session.center_lng}`],
    ['Ban kinh cho phep (m)', session.radius_m],
    ['Sai so GPS toi da (m)', session.max_accuracy_m],
    ['Tong si so', summary.total],
    ['Co mat', summary.present],
    ['Vang', summary.absent],
    ['Ty le chuyen can (%)', `${summary.rate}%`],
    ['So luot bi chan (ngoai vung / trung may)', summary.rejected_count],
  ];
  summaryRows.forEach(([label, value]) => {
    const r = wsSummary.addRow({ label, value });
    r.getCell('label').font = { bold: true };
  });

  // --- Sheet 3: Log bi chan ---
  const wsRej = wb.addWorksheet('BiChan');
  wsRej.columns = [
    { header: 'STT', key: 'stt', width: 6 },
    { header: 'MSSV', key: 'mssv', width: 15 },
    { header: 'Ly do bi chan', key: 'reject_reason', width: 36 },
    { header: 'Khoang cach (m)', key: 'distance_m', width: 17 },
    { header: 'Sai so GPS (m)', key: 'accuracy_m', width: 16 },
    { header: 'Dia chi IP', key: 'ip_address', width: 18 },
    { header: 'Ma thiet bi', key: 'device_id', width: 22 },
    { header: 'Thoi gian', key: 'checked_at', width: 22 },
  ];
  const rHeader = wsRej.getRow(1);
  rHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  rHeader.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF991B1B' },
  };
  rHeader.height = 24;

  rejected.forEach((item, idx) => {
    wsRej.addRow({
      stt: idx + 1,
      mssv: item.mssv,
      reject_reason: item.reject_reason || '',
      distance_m: Math.round(item.distance_m * 10) / 10,
      accuracy_m: Math.round(item.accuracy_m * 10) / 10,
      ip_address: item.ip_address,
      device_id: item.device_id,
      checked_at: item.checked_at,
    });
  });

  return wb;
}

module.exports = { buildSessionWorkbook };
