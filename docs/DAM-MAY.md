# Bản đám mây (không bắt buộc)

Xem và quản lý từ ngoài nhà qua Vercel. Máy tính ở nhà vẫn là nơi quyết định mọi thứ; bản đám mây chỉ chuyển lời. Mất Internet thì nhà vẫn theo dõi như thường.

## Chuẩn bị một lần

1. Tạo dự án Vercel từ thư mục này, Framework Preset là **Other**.
2. Tạo cơ sở dữ liệu Upstash Redis. Đặt trong biến môi trường Vercel: `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `CLOUD_INGEST_TOKEN` (khóa ngẫu nhiên, ít nhất 32 ký tự).
3. Ở máy tính tại nhà, mở PowerShell trong thư mục BKnight:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\Configure-CloudLink.ps1
   ```

   Nhập địa chỉ `https://.../api/live` và cùng khóa `CLOUD_INGEST_TOKEN`. Khóa nằm trong `.local/cloud-link.json`.
4. Muốn quản lý từ xa: chạy `node scripts/bat-cong-dam-may.js`. Lệnh này hiện **khóa quản trị** để đăng nhập. Tắt bằng `--tat`. Mở lại `CHAY-RADAR-THAT.bat`.

## Riêng tư

- Trang công khai chỉ cho biết radar có đang chạy không. Vị trí **không** được gửi lên. Muốn hiện (ví dụ ở gian hàng, khi người tham gia đồng ý), thêm `"publishPosition": true` vào `.local/cloud-link.json`.
- Không đi qua đám mây: tài khoản, mã PIN, token, khóa radar, xuất và xóa dữ liệu. Những việc này phải làm ở nhà.
- Trạng thái lưu tối đa 120 giây.

## Sau khi sửa giao diện

Chạy `node scripts/build-cloud-portal.js` để dựng lại thư mục `public/`. Bài thử tự động sẽ nhắc nếu quên. Bản 3.0 chưa được đưa lên Vercel thật để thử.
