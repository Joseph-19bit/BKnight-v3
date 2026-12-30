# Có gì mới trong BKnight 3.0

Viết cho người không cần biết code. Ngày 29/12/2026.

## Phải làm gì khi nâng cấp?

1. Đóng BKnight, chép thư mục cũ sang chỗ khác phòng hờ.
2. Giải nén ZIP đè lên thư mục cũ. Cài đặt, token và lịch sử còn nguyên.
3. Mở lại và **đặt mã PIN mới** (mã `admin123` cũ không dùng được nữa).
4. Nên nạp lại ESP32 bằng `NAP-ESP32.bat`. Không nạp vẫn chạy.

Chi tiết và cách quay lại bản cũ: [docs/LAP-DAT.md](docs/LAP-DAT.md).

## Quan trọng nhất: khó mất tin hơn

| Chuyện xảy ra | Bản 2.1 | Bản 3.0 |
|---|---|---|
| Mất Wi-Fi đúng lúc đang nghi có người té | Xóa nghi ngờ, còn nhắn "Đây không phải cảnh báo té ngã" | Khoảng 8 giây sau vẫn báo, và nói rõ "vừa có dấu hiệu nghi té trước khi mất tín hiệu" |
| Máy tính tắt đúng lúc đang gửi tin | Tin mất luôn | Mở lại là gửi tiếp |
| Mất Internet | Thử vài lần rồi thôi | Giữ tin trong máy, có mạng là gửi |
| Wi-Fi khựng 1 giây trùng cú té | Mất cú té | ESP32 nhớ khoảng 2,4 giây, gửi bù (cần nạp lại) |
| Đồng hồ máy tính tự chỉnh lùi | Ngừng báo cho tới khi đồng hồ đuổi kịp | Không ảnh hưởng |
| Người thân trả lời "đang tới" | 15 giây sau đã làm phiền người khác | Chờ 5 phút |
| Người đầu danh sách chưa nối Zalo | Chờ hết giờ của người đó | Báo ngay người nhận được tin |
| ESP32 đổi địa chỉ | Phải sửa bằng tay | Tự tìm lại |

## Phát hiện tốt hơn trên cùng bài thử

Radar **giả lập**, 100 lượt mỗi tình huống, hạt giống 120000, bộ phát hiện đã chốt trước khi chấm. Đây **không phải** độ chính xác ngoài đời.

| | Bản 2.1 | Bản 3.0 |
|---|---|---|
| Bộ tình huống cũ, té có báo | 924/1000 | **975/1000** |
| Bộ tình huống cũ, báo nhầm | 37/1400 | **5/1400** |
| Bộ tình huống mới, té có báo | 437/500 | **462/500** |
| Bộ tình huống mới, báo nhầm | 94/900 | **20/900** |
| Từ lúc té tới lúc báo, trung vị | 7,8 giây | 7,7 giây |
| Lâu nhất | 16,7 giây | 8,9 giây |
| Ra khỏi tầm, radar giữ điểm cuối 1 giây | 0/100 | 0/100 |

Tiến bộ rõ nhất (số lượt báo nhầm trên 100): người thân đỡ dậy ngay 46 còn 1, đi nhanh rồi đứng yên 29 còn 5, đi lại khi mạng chập chờn 11 còn 0, tập thể dục 7 còn 0.

**Những chỗ kém đi hoặc chưa tốt:**

- Ngồi phịch xuống ghế **chưa khai báo**: báo nhầm từ 63 lên 98 trên 100. Với radar 2D, cú ngồi đó giống hệt cú té. Hãy khai báo ghế; bấm "Báo nhầm" thì phần mềm cũng đề nghị thêm giúp.
- Té khi mạng chập chờn mà ESP32 còn phần mềm cũ: 73 xuống 71 trên 100.
- Trẻ con chạy rồi dừng: vẫn báo nhầm 19 trên 100 (trước là 23).

Khi mạng chậm hoặc radar nhiễu nhiều hơn (hạt giống 300000 dùng lúc chỉnh, 60 lượt; bộ cũ và bộ mới gộp lại):

| | Té có báo, 2.1 | 3.0 | Báo nhầm, 2.1 | 3.0 |
|---|---|---|---|---|
| Đọc mỗi 150 ms | 832/900 | 838/900 | 107/1380 | 62/1380 |
| Đọc mỗi 200 ms | 738/900 | 807/900 | 69/1380 | 47/1380 |
| Đọc mỗi 250 ms | 478/900 | 558/900 | 37/1380 | 36/1380 |
| Nhiễu 6 cm (thường là 3) | 759/900 | 821/900 | 106/1380 | 65/1380 |
| Nhiễu 10 cm | 646/900 | 619/900 | 140/1380 | 155/1380 |

Nhiễu 10 cm thì bản mới kém hơn một chút. Đọc chậm hơn 200 ms thì cả hai bản đều bỏ sót nhiều, nên hãy giữ ESP32 gần bộ phát Wi-Fi.

## Web làm lại từ đầu

- **Trang chủ** là căn phòng ban đêm. Câu to nhất trả lời ngay "có chuyện gì không". Hệ thống không nhìn thấy gì thì đèn tắt, không bao giờ trông giống "bình thường".
- **Khi có cảnh báo**, màn hình điện thoại chỉ còn đúng những thứ cần: ở đâu, từ bao giờ, đã báo ai, nút "Tôi đang tới", nút gọi về nhà và gọi 115.
- **Lúc đếm ngược** không còn hỏi người bị té. Web nói rõ hết giờ sẽ báo ai. Nút "Không sao, đừng báo" để nhỏ.
- **Lần đầu cài đặt** dẫn từng bước. Bỏ dở thì trang chủ nhắc phần còn thiếu.
- **Sửa sơ đồ** bằng tay, chuột hay bàn phím. Vật tự dán vào tường, có hoàn tác.
- **Lịch sử** theo ngày, xem lại được đường đi trước lúc báo và lý do đã báo.
- **Để radar tự đo phòng**: đi men tường 45 giây, phần mềm gợi ý kích thước, cửa, chỗ nhiễu.

## Thêm mới

- Theo dõi **nhiều phòng, nhiều radar** cùng lúc, mỗi phòng một cảnh báo riêng.
- Ca trực theo ngày và giờ. Chọn báo lần lượt hoặc báo tất cả cùng lúc.
- Bản tin mỗi sáng (tùy chọn). Nó chỉ nói "bình thường" khi radar thật sự theo dõi được cả đêm.
- Nhắc nhẹ khi ở yên quá lâu, có tính giờ ngủ. Khác với cảnh báo té.
- Nhập token Zalo và bật tắt gửi tin thật ngay trên web. Mặc định vẫn là **không gửi**.
- Mỗi người một mã PIN, xem và đăng xuất từng thiết bị. Người thân chỉ xem và trả lời, không đổi được cài đặt.
- Tải về, nhập lại, xóa hẳn dữ liệu. Tự sao lưu mỗi ngày.
- Các tệp bấm đúp mới: nạp ESP32, tự kiểm tra, quên mã PIN, khôi phục, tự mở cùng máy.

## Riêng tư và an toàn

- Trước đây ai vào được mạng nhà cũng xem được số điện thoại và vị trí mà không cần đăng nhập. Nay phải có mã PIN.
- Trang đám mây công khai không còn hiện vị trí người trong phòng.
- Cài radar thật lần đầu không còn nạp sẵn số điện thoại giả.

## Đã xóa, và vì sao

Giải nén đè lên bản cũ thì các tệp này còn nằm lại. Chúng vô hại, có thể tự xóa.

| Tệp | Lý do |
|---|---|
| `context.md`, `index.html` ở thư mục gốc | Ghi chú và trang chuyển hướng cũ, không chỗ nào dùng |
| `ui-ux/specs/tenli-style-guide.md` | Quy tắc của một thương hiệu khác |
| `ui-ux/assets/family-care-hero.png`, `oa-avatar.svg` | Ảnh không dùng, nặng |
| `frontend/app/portal.js`, `ui-ux/styles/portal.css` | Giao diện cũ, thay bằng `frontend/screens` |
| `ARCHITECTURE_AND_WORKFLOW.md`, `RADAR_WIFI_SETUP.md`, `ZALO_SETUP.md`, `CLOUD_DEMO.md` | Viết lại, gom vào `docs/` |

## Chưa kiểm được

Bản này được viết trên máy không có radar, ESP32, token Zalo và Windows. Firmware đã biên dịch bằng bộ công cụ thật và chạy thử trên máy tính, **chưa nạp vào bo thật**. Zalo mới thử với máy chủ giả. Tệp `.bat` chưa chạy trên Windows. Các bước tự kiểm tra: [docs/KIEM-TRA-THAT.md](docs/KIEM-TRA-THAT.md).
