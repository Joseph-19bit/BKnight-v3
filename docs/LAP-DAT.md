# Lắp đặt và cập nhật

## Cần có

- Máy tính Windows bật liên tục, đã cài [Node.js LTS](https://nodejs.org).
- ESP32-S3 (loại 16 MB flash, PSRAM), radar LD2450, dây nối, cáp USB **có truyền dữ liệu**.
- Wi-Fi **2,4 GHz**. ESP32 không vào được Wi-Fi 5 GHz. Máy tính và ESP32 phải cùng một mạng.

## 1. Nối dây

| LD2450 | ESP32-S3 |
|---|---|
| TX | GPIO16 |
| RX | GPIO17 |
| GND | GND |
| 5V | 5V |

Nếu lấy 5V từ một bo khác (nhóm đang dùng Uno), nối chung GND của cả ba, và **không** nối hai đường 5V với nhau.

## 2. Nạp phần mềm cho ESP32

1. Cài [Arduino IDE](https://www.arduino.cc/en/software), mở lên một lần. Trong Boards Manager cài gói **esp32 by Espressif Systems**.
2. Cắm ESP32 vào máy tính. Đóng Serial Monitor.
3. Bấm đúp **`NAP-ESP32.bat`**. Nhập tên và mật khẩu Wi-Fi. Phần còn lại tự chạy, lần đầu mất vài phút.

Mật khẩu Wi-Fi và khóa của ESP32 chỉ nằm trong máy bạn. Lần nạp sau dùng lại, không phải nhập.

Muốn tự nạp bằng Arduino IDE: chạy `node scripts/nap-esp32.js --chi-cau-hinh`, rồi mở `firmware/ld2450_s3/ld2450_s3.ino`. Chọn board ESP32S3 Dev Module, Flash Size 16MB, PSRAM OPI, Partition 16M Flash (3MB APP/9.9MB FATFS).

**Đang dùng bản 2.1, có phải nạp lại không?** Không bắt buộc, phần mềm mới chạy được với ESP32 cũ. Nhưng nên nạp: bản cũ chỉ nhớ khung mới nhất, nên Wi-Fi khựng 1 giây đúng lúc té là mất cú té đó. Bản mới giữ lại khoảng 2,4 giây.

## 3. Treo radar

Trên tường, cao khoảng 1,5 mét, mặt có linh kiện quay vào phòng, giữa cạnh tường để thấy được nhiều nhất. Radar nhìn xa khoảng 6 mét, mỗi bên 60 độ. Tránh đặt sát quạt và rèm.

## 4. Cài đặt trên web

1. Bấm đúp **`CHAY-RADAR-THAT.bat`**, đặt mã PIN.
2. Trả lời từng bước: ai được theo dõi, phòng, giường và ghế, người nhận tin, Zalo, radar.
3. Ở bước radar, bấm **Tìm trong mạng nhà**, chọn địa chỉ tìm thấy, bấm **Gắn radar**. Không cần nhập khóa nếu ESP32 được nạp từ chính máy này.
4. Mục **Thiết bị**, bấm **Để radar tự đo phòng** nếu muốn: đi men theo tường 45 giây, phần mềm gợi ý kích thước phòng, chỗ treo radar, cửa và chỗ nhiễu. Bạn xem rồi mới lưu.
5. Mục **Người thân**: **Gửi thử**, thấy tin trên điện thoại rồi mới **Bật gửi tin thật**. Mặc định là tắt.

Bước quan trọng nhất là **khai báo giường và ghế**. Ngồi phịch xuống chỗ chưa khai báo rất dễ bị báo nhầm.

## 5. Để chạy lâu dài

Bấm đúp `TU-MO-CUNG-MAY.bat`: BKnight tự chạy khi đăng nhập Windows, và máy không tự ngủ khi cắm điện. Laptop thì phải mở nắp. Nếu chương trình dừng đột ngột, cửa sổ tự mở lại sau 5 giây; cảnh báo đang mở và tin đang chờ gửi không mất.

## Xem từ điện thoại trong nhà

1. Mở `.env` bằng Notepad, sửa `HOST=127.0.0.1` thành `HOST=0.0.0.0`, lưu lại.
2. Mở lại BKnight. Cửa sổ hiện địa chỉ dạng `http://192.168.1.10:3002`. Windows hỏi tường lửa thì cho phép ở **mạng riêng**.
3. Mở địa chỉ đó trên điện thoại cùng Wi-Fi. Tạo cho mỗi người một mã PIN riêng ở mục **Cài đặt**.

Chỉ làm vậy với Wi-Fi nhà. Kết nối trong mạng nhà là HTTP, chưa mã hóa. Trang web không gửi thông báo đẩy; người ở xa nhận tin qua Zalo.

## Cập nhật lên bản mới, không mất cài đặt

1. Đóng cửa sổ BKnight.
2. Chép cả thư mục cũ sang chỗ khác để phòng hờ.
3. Giải nén ZIP mới đè lên thư mục cũ, chọn thay thế tất cả. ZIP không chứa `.env`, `.local` hay dữ liệu, nên các tệp đó còn nguyên.
4. Mở lại như thường. Dữ liệu được sao lưu trước khi nâng cấp, vào thư mục `backups` cạnh tệp dữ liệu.

Mã PIN `admin123` của bản 2.1 không còn dùng được, web sẽ mời đặt mã mới. Mã riêng đã đặt trong `.env` vẫn dùng được.

## Quay lại bản cũ

Đóng BKnight, dùng lại thư mục đã chép ở bước 2. Nếu quên chép: giải nén bản 2.1 đè lên, dữ liệu của 3.0 vẫn mở được bằng 2.1. Muốn dữ liệu y như trước lúc nâng cấp, chạy `KHOI-PHUC-DU-LIEU.bat` **trước khi** đè bản cũ, chọn bản ghi "trước khi nâng cấp".
