# Xử lý sự cố

Bước đầu tiên luôn là bấm đúp **`TU-KIEM-TRA.bat`**. Mục nào chưa đạt có kèm cách sửa.

| Hiện tượng | Cách sửa |
|---|---|
| "Cổng 3000 đang bị chương trình khác dùng" | Đóng cửa sổ BKnight khác. Không có thì sửa `PORT` (trình diễn) hoặc `RADAR_WEB_PORT` (radar thật) trong `.env` |
| Quên mã PIN | Đóng BKnight, chạy `QUEN-MA-PIN.bat`. Dữ liệu không mất |
| "Tên máy lạ bị chặn" khi mở bằng tên miền riêng | Thêm tên miền vào `ALLOWED_HOSTS` trong `.env` |
| Không tìm thấy ESP32 | Xem Serial Monitor ở 115200 baud: có dòng địa chỉ IP chưa? Wi-Fi có phải 2,4 GHz không? Máy tính cùng mạng chưa? Mạng khách và mạng trường thường chặn các máy thấy nhau |
| "Sai khóa thiết bị" | ESP32 được nạp từ máy khác. Chạy lại `NAP-ESP32.bat` trên máy này |
| Router đổi địa chỉ của ESP32 | Không cần làm gì. Mất liên lạc khoảng 20 giây thì BKnight tự tìm lại trong mạng |
| Tốc độ đọc dưới 8 khung mỗi giây | Đưa ESP32 lại gần bộ phát Wi-Fi. Dưới 5 thì dễ bỏ sót cú té |
| Bản đồ bị ngược trái phải | Mục Phòng, đánh dấu "Bản đồ bị ngược trái phải" |
| Đốm sáng nằm ngoài phòng, hoặc sai chỗ | Mục Phòng, kéo chấm trắng (radar) về đúng chỗ treo và xoay cho đúng hướng |
| Hay báo nhầm khi ngồi | Khai báo ghế, đi văng, chiếu ở mục Phòng. Hoặc bấm "Báo nhầm", chọn "Do ngồi xuống", phần mềm sẽ đề nghị thêm chỗ ngồi |
| Hay báo nhầm vì quạt, rèm | Thêm "Quạt" hoặc "Rèm" vào sơ đồ, vẽ thật sát. Người đứng trong vùng đó cũng bị bỏ qua |
| Web ghi "Mất liên lạc với máy chủ BKnight" | Cửa sổ BKnight đã đóng, hoặc máy đang ngủ. Mở lại. Trang tự nối lại, không cần tải lại |
| Tin không tới điện thoại | Mục Người thân: "Gửi tin thật" đã bật chưa? Người đó đã nối Zalo chưa? Bấm Gửi thử. Xem thêm [ZALO.md](ZALO.md) |

## Lấy lại dữ liệu cũ

BKnight tự sao lưu mỗi ngày (giữ 7 bản) và trước mỗi lần nâng cấp (giữ 5 bản). Đóng BKnight rồi chạy `KHOI-PHUC-DU-LIEU.bat`. Dữ liệu đang dùng được cất riêng, không bị xóa.

Tệp dữ liệu bị hỏng thì BKnight tự lấy bản sao lưu gần nhất lúc mở và báo cho bạn biết.

## Nhật ký

Ở `.local/logs`, tự xoay vòng, token và khóa đã được che. Muốn chi tiết hơn, đặt `LOG_LEVEL=debug` trong `.env`. Trước khi gửi nhật ký cho ai, xem lại vì có thể có tên người.
