# BKnight

Báo cho người thân khi **nghi ngờ** có người lớn tuổi bị té trong phòng. Dùng radar 2D LD2450 và ESP32 treo tường. Không camera, không micro, người được theo dõi không phải đeo hay bấm gì.

## Xem thử trong 5 phút, chưa cần radar

1. Cài [Node.js](https://nodejs.org) bản LTS (cần 22.13 trở lên).
2. Bấm đúp **`CHAY-TRINH-DIEN.bat`**. Trang web tự mở.
3. Đặt một mã PIN của riêng bạn. Không có mã mặc định.
4. Vào mục **Trình diễn**, bấm **Té một mình**, xem căn phòng và điện thoại người thân phản ứng.

Người và tin nhắn ở bản này là mô phỏng. Phần quyết định báo hay không là đúng chương trình dùng cho radar thật.

Máy Mac hoặc Linux: `cp .env.example .env` rồi `node backend/app/server.js`.

## Dùng với radar thật

Theo [docs/LAP-DAT.md](docs/LAP-DAT.md). Tóm tắt: nối dây, bấm đúp `NAP-ESP32.bat`, rồi `CHAY-RADAR-THAT.bat`, trang web dẫn từng bước còn lại.

## Các tệp bấm đúp

| Tệp | Để làm gì |
|---|---|
| `CHAY-TRINH-DIEN.bat` | Bản mô phỏng, cổng 3000 |
| `CHAY-RADAR-THAT.bat` | Theo dõi thật, cổng 3002 |
| `NAP-ESP32.bat` | Nhập Wi-Fi và nạp phần mềm cho ESP32 |
| `TU-KIEM-TRA.bat` | Kiểm tra mọi thứ, mục nào chưa đạt có cách sửa |
| `KIEM-TRA-ZALO.bat` | Thử Zalo Bot |
| `TU-MO-CUNG-MAY.bat` | Tự chạy khi mở máy, tắt chế độ ngủ |
| `QUEN-MA-PIN.bat` | Đặt lại mã PIN |
| `KHOI-PHUC-DU-LIEU.bat` | Lấy lại dữ liệu từ bản sao lưu |

## Tài liệu

- [Lắp đặt và cập nhật](docs/LAP-DAT.md)
- [Gửi tin qua Zalo](docs/ZALO.md)
- [Xử lý sự cố](docs/XU-LY-SU-CO.md)
- [Giới hạn cần nói thật](docs/GIOI-HAN.md), nên đọc trước khi trình bày
- [Tự kiểm tra với radar thật](docs/KIEM-TRA-THAT.md)
- [Bản đám mây](docs/DAM-MAY.md) (không bắt buộc)
- Cho người viết code: [kiến trúc](docs/KIEN-TRUC.md), [đóng góp](docs/DONG-GOP.md), [các đường API](docs/API.md), [thiết kế giao diện](ui-ux/specs/ui-ux-spec.md)
- Bản 3.0: [có gì mới](CHANGELOG.md), [lỗi đã tìm thấy](AUDIT.md), [kế hoạch](PLAN.md), [vì sao chọn vậy](DECISIONS.md)

## Bảo mật

Không đưa `.env`, `.local/`, `backups/`, `firmware/ld2450_s3/local_config.h` hay tệp `*.db` vào Git hoặc ZIP nộp bài. Chúng chứa token, mật khẩu Wi-Fi và thông tin gia đình.

BKnight không thay thế việc chăm sóc và cấp cứu. Khi khẩn cấp, gọi 115.
