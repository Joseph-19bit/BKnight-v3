# Tự kiểm tra với radar thật

Bản 3.0 được viết và thử trên máy không có radar, không có ESP32, không có token Zalo và không có Windows. Các bước dưới đây là phần nhóm cần tự làm. **Không ai tự té để thử.**

## 1. Windows, 5 phút

1. Giải nén, bấm đúp `CHAY-TRINH-DIEN.bat`. Trang web có tự mở không? Đặt PIN, chạy thử từng tình huống ở mục Trình diễn.
2. Chạy `TU-KIEM-TRA.bat`, `QUEN-MA-PIN.bat`. Tiếng Việt trong cửa sổ có đọc được không?

## 2. ESP32, 15 phút

1. Chạy `NAP-ESP32.bat`. Mở Serial Monitor ở 115200 baud, có thấy địa chỉ IP không?
2. Chạy `CHAY-RADAR-THAT.bat`, gắn radar. Mục Thiết bị phải ghi "Phần mềm ESP32: bản 3.0.0" và khoảng 10 khung mỗi giây.
3. Đứng ở ba chỗ đã đo bằng thước, so với bản đồ. Ghi lại độ lệch.
4. Tắt Wi-Fi của router 10 giây rồi bật lại. Số "khung sót" tăng bao nhiêu, bao lâu thì nối lại?

## 3. Zalo, 10 phút

1. Cài bot, nối hai người, bấm Gửi thử. Tin có hiện trên điện thoại **đang khóa màn hình** không?
2. Bật gửi tin thật. Người thứ nhất không trả lời, đo xem người thứ hai nhận tin sau bao lâu.
3. Trả lời `1`, rồi `2`. Người kia có được báo không?
4. Rút mạng Internet, tạo cảnh báo (bước 4), cắm lại. Tin có tới, và chỉ tới một lần không?

## 4. Thử phát hiện mà không té

Một người đẩy nhanh một vật phản xạ tốt (thùng các-tông bọc giấy bạc, buộc dây kéo) khoảng 1,5 mét trong nửa giây rồi để yên. Radar thấy "di chuyển nhanh rồi nằm yên" giống cú té. Không ai khác đứng trong phòng.

- Làm 10 lần, đếm số lần web hiện "Có thể vừa bị té", và thời gian tới lúc báo.
- Rút nguồn ESP32 ngay sau khi kéo: khoảng 8 giây sau phải có cảnh báo ghi "vừa có dấu hiệu nghi té".

## 5. Báo nhầm khi sinh hoạt, quan trọng nhất

Để chạy vài ngày trong phòng có người ở, **tắt gửi tin thật**. Cuối ngày xem mục Lịch sử: bao nhiêu cảnh báo, do đâu. Thử riêng: ngồi xuống ghế đã khai báo, nằm xuống giường, cúi nhặt đồ, đi nhanh rồi đứng lại, hai người đi cắt nhau. Mỗi việc 20 lần, ghi số lần báo nhầm.

## 6. Ghi dữ liệu để chấm lại

Mục Thiết bị, phần **Ghi dữ liệu**. Mỗi lượt 20 giây, cần người tham gia đồng ý. Tệp nằm trong `.local/recordings`. Chạy `node scripts/kiem-thu/phat_lai.js` để cho bộ phát hiện xem lại. Số liệu này đáng tin hơn mọi số giả lập, và nên thay cho số giả lập khi có.
