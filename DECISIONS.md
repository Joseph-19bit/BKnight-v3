# Vì sao chọn vậy

**Không dùng bộ lọc Kalman.** Một phép dự đoán vị trí theo tốc độ gần nhất đã đưa số lần tráo hai người khi cắt ngang từ 175/400 xuống 0/400 (giả lập). Kalman thêm bốn tham số phải chỉnh mà không có dữ liệu thật để chỉnh.

**Điểm nghi ngờ thay cho một ngưỡng tốc độ.** Ba bằng chứng cộng lại, mỗi cái nói được bằng tiếng thường. Người nhà mở lịch sử là hiểu vì sao đã báo.

**Chấp nhận: ngồi phịch xuống ghế chưa khai báo hay bị báo hơn (63 lên 98 trên 100).** Với radar 2D, cú ngồi đó và cú té giống nhau về chuyển động. Muốn bớt báo thì phải bỏ sót té thật. Chọn báo, và bù bằng cách nhắc khai báo ghế lúc cài đặt và nút thêm ghế ngay sau khi bấm "Báo nhầm".

**Mất tín hiệu khi đang nghi thì vẫn báo sau 8 giây.** Không biết người đó đã đứng dậy chưa thì phải nghiêng về phía báo. Tin nói rõ lý do.

**Tin cảnh báo có thể tới hai lần nếu máy tắt đúng lúc đang gửi.** Không biết Zalo đã nhận chưa. Gửi trùng tốt hơn mất tin. Tin thông tin thường thì không gửi lại.

**Người chưa nối Zalo xuống cuối hàng.** Đứng đầu danh sách mà không nhận được tin thì chỉ làm mất thời gian của người sau.

**Mặc định không gửi tin thật.** Bật bằng nút trên web, có hỏi lại. Lúc đếm ngược, web nói rõ sẽ báo ai, hoặc là không báo cho ai.

**Đăng nhập bằng PIN, không có tên người dùng.** Gia đình chỉ nhớ một mã. Đổi lại, mỗi người phải có mã khác nhau, sai 5 lần khóa 1 phút, và đặt mã lần đầu chỉ làm được ngay trên máy tính đang chạy BKnight.

**Không cài Wi-Fi cho ESP32 qua điện thoại.** Cách phổ biến là ESP32 phát một mạng Wi-Fi mở lúc cài, ai ở gần cũng vào được và gửi khóa qua đó. Dùng cáp USB an toàn hơn, và đằng nào cũng phải cắm cáp để nạp.

**Không làm service worker và thông báo đẩy.** Chúng đòi HTTPS; điện thoại mở qua địa chỉ trong nhà thì không có. Có tệp manifest để thêm vào màn hình chính, không hứa gì hơn.

**Một ESP32 mới dùng chung khóa của máy tính.** Khóa nằm trong tệp cấu hình của máy, nạp bo nào cũng tự có. Nhập khóa riêng cho từng bo vẫn được.

**Giữ JavaScript thuần, không khung giao diện.** Trang chủ nhẹ hơn bản cũ dù nhiều tính năng hơn, và nhóm không phải học thêm công cụ.

**Lưu trong SQLite có sẵn của Node.** Không phải cài gì. Node ghi là "thử nghiệm", nên tệp dữ liệu được sao lưu mỗi ngày.

**Bản đám mây mặc định không có vị trí.** Trang đó ai cũng mở được. Bật lại được khi trưng bày.

**Bảy chỗ trong bài thử của bản 2.1 đổi yêu cầu**, vì hành vi đúng đã đổi: xem trạng thái phải đăng nhập; không còn PIN mặc định và token trả về trang web; đám mây không công khai vị trí; ghi được nhiều người khi tất cả đồng ý; phân biệt phòng đã gắn radar; đổi phòng đang xem không ảnh hưởng theo dõi. Lý do ghi ngay trong từng bài thử, tìm chữ "bản 3.0".
