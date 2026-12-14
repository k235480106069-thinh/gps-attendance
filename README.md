# Web Điểm Danh Bằng MSSV & GPS Thực Tế

## Tính năng chính
- **Mobile-First + PWA:** Chạy trực tiếp trên trình duyệt điện thoại (Chrome/Safari), không cần laptop.
- **Điểm danh GPS thực tế:** Lấy tọa độ từ `navigator.geolocation` (`enableHighAccuracy: true`), tính khoảng cách **Haversine** trên backend.
- **Chống gian lận:** Chặn ngoài bán kính, chặn GPS sai số lớn (`accuracy > max_accuracy_m`), chặn điểm danh hộ (1 thiết bị / 1 MSSV / phiên), ghi log lượt bị chặn.
- **Bản đồ trực quan:** Leaflet + OpenStreetMap (miễn phí, không cần API key).
- **Xuất Excel (`.xlsx`):** Xuất file chuẩn gồm 3 sheet (`DiemDanh`, `TongHop`, `BiChan`), có tô màu Có mặt / Vắng.
- **Import danh sách SV:** Nhập tay, dán văn bản (`MSSV, Họ tên`), hoặc upload file `.xlsx` / `.csv`.

## Cách chạy trên máy tính
```bash
cd C:\Users\d.thihhw\Downloads\gps
npm install
npm start
```
- Trang Sinh viên: `http://localhost:3000/`
- Trang Giảng viên: `http://localhost:3000/admin.html` (Mã PIN mặc định: `123456`, đổi bằng biến môi trường `ADMIN_PIN`).

## Cách mở trên điện thoại để lấy GPS thật (bắt buộc HTTPS)
Trình duyệt trên điện thoại (iOS Safari / Android Chrome) **chặn GPS** nếu mở bằng `http://192.168.x.x`. Để lấy GPS thật trên điện thoại:

**Cách 1 — Chạy nhanh từ máy tính bằng Cloudflare Tunnel (miễn phí, không cần tài khoản):**
```bash
cloudflared tunnel --url http://localhost:3000
```
Lệnh này trả về link `https://xxxx.trycloudflare.com` → gửi link đó cho sinh viên mở trên điện thoại.

**Cách 2 — Deploy miễn phí lên Render:**
- Đẩy thư mục lên GitHub → tạo Web Service trên Render (`Build Command: npm install`, `Start Command: npm start`, biến `ADMIN_PIN`). Render tự cấp HTTPS.
