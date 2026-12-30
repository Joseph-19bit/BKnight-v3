# Kế hoạch bản 3.0

Xếp theo thứ tự: an toàn của người dùng, lỗi thật, độ tin cậy, trải nghiệm, làm đẹp code. Số hiệu lỗi ở [AUDIT.md](AUDIT.md).

| | Việc | Xử lý lỗi | Xong | Bằng chứng |
|---|---|---|---|---|
| 1 | Không để mất cảnh báo: mất Wi-Fi, tắt máy, chỉnh giờ, đĩa đầy | A1 A2 A3 A4 | ✔ | `delivery.test.js`, `engine_v3.test.js` |
| 2 | ESP32 nhớ các khung gần nhất, hai giao thức | A5 | ✔ biên dịch và chạy trên máy tính, chưa nạp bo thật | `bridge_v3.test.js`, `firmware/thu_tren_may_tinh` |
| 3 | Bộ phát hiện: điểm nghi ngờ, không tráo người | B4 B6 | ✔ | `docs/ket-qua-cham-diem.txt` |
| 4 | Mỗi phòng độc lập, nhiều radar | A6 B5 | ✔ | `rooms_v3.test.js` |
| 5 | Radar thật không chạy ké chế độ trình diễn | B1 B2 B3 C1 | ✔ | `delivery.test.js`, `database.test.js` |
| 6 | Đăng nhập, phiên, quyền, CSP | C1 đến C7 | ✔ | `security.test.js` |
| 7 | Dữ liệu: nâng cấp có phiên bản, sao lưu, xuất, xóa | | ✔ | `database.test.js` |
| 8 | Báo tin: hàng đợi, ca trực, bản tin sáng | A2 B8 | ✔ với Zalo giả | `delivery.test.js` |
| 9 | Giao diện mới, bản đám mây chung thiết kế | D1 đến D5 | ✔ | Ảnh chụp 5 cỡ màn hình, axe-core |
| 10 | Windows: bấm đúp, tự kiểm tra, tự chạy lại | | ✔ viết xong, chưa chạy trên Windows | |
| 11 | Tài liệu, dọn tệp thừa | D4 | ✔ | |
