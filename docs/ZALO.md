# Gửi tin qua Zalo

## Zalo Bot: miễn phí, dùng tài khoản cá nhân

Khoảng 5 phút, làm hoàn toàn trên web:

1. Trên điện thoại, mở Zalo, tìm **Zalo Bot Manager**, chọn **Tạo bot**. Tên phải bắt đầu bằng chữ "Bot", ví dụ `Bot BKnight`.
2. Zalo gửi lại **Bot Token**. Nó giống mật khẩu: đừng chụp màn hình, đừng gửi cho ai, kể cả khi hỏi AI.
3. Mở BKnight, mục **Người thân**, phần **Zalo**, dán token vào, bấm **Kiểm tra và lưu**. Token nằm trong máy bạn và không hiện lại trên web.
4. Cạnh tên từng người, bấm **Nối Zalo**. Người đó nhắn 6 số hiện ra cho bot. Mã dùng một lần, hết hạn sau 15 phút.
5. Bấm **Gửi thử**. Nhắc họ bật thông báo cho cuộc trò chuyện với bot.
6. Bấm **Bật gửi tin thật**.

Theo tài liệu Zalo xem ngày 26/12/2026, gói Basic cho 3 bot, 50 người dùng mỗi bot, 3.000 tin mỗi tháng. Nên kiểm tra lại.

## Khi nào tin được gửi thật

| | Mặc định | Bật bằng cách |
|---|---|---|
| Radar thật | **Không gửi**, chỉ hiện trên web | Nút trên web, hoặc `RADAR_LIVE_ALERTS=true` trong `.env`. Nút trên web được ưu tiên |
| Trình diễn | **Không gửi** | `ZALO_BOT_DEMO=true` trong `.env`. Tin có ghi chữ THỬ NGHIỆM |

Web luôn ghi đúng trạng thái từng tin: Zalo đã nhận, đang chờ gửi, mô phỏng, hay chưa gửi. "Zalo đã nhận tin" chưa có nghĩa là điện thoại đã hiện tin.

## Ai được báo, khi nào

1. Hết đếm ngược, báo người đầu tiên. Thứ tự: đang trong ca trực trước, rồi theo danh sách. Người chưa nối Zalo xuống cuối.
2. Người đó không trả lời trong thời gian đã đặt (30 giây tới 10 phút) thì báo người kế tiếp.
3. Hết người thì nhắc lại tất cả: mỗi 2 phút trong 5 lần đầu, sau đó mỗi 15 phút, trong khoảng 3 giờ.
4. Có người trả lời "đang tới" thì những người khác được báo. Sau 5 phút chưa ai xác nhận an toàn thì báo tiếp người khác.

Muốn báo mọi người cùng lúc: mục **Người thân**, phần **Cách báo**.

## Người thân trả lời

- `1` Tôi đang tới. `2` Đã an toàn. `3` Báo nhầm.
- `trạng thái`, `lịch sử`: xem bất cứ lúc nào. Tạm dừng cảnh báo thì phải vào web, để không ai tắt nhầm từ điện thoại.

Mất Internet thì tin nằm lại trong máy và tự gửi khi có mạng, kể cả sau khi khởi động lại.

## Lỗi thường gặp

- **Token sai:** chép thiếu ký tự, hoặc token đã được tạo lại. Lấy token mới từ Zalo Bot Manager.
- **Không kết nối được máy chủ Zalo:** mạng trường học có thể chặn. Thử phát 4G từ điện thoại.
- **Bot không trả lời:** một token chỉ dùng cho một máy đang chạy. Đóng BKnight ở máy khác. Bot từng đặt webhook thì phải xóa webhook.

Tài liệu gốc: [tạo bot](https://docs.zaloplatforms.com/docs/BOT/create_bot), [sendMessage](https://docs.zaloplatforms.com/docs/BOT/apis/sendMessage), [getUpdates](https://docs.zaloplatforms.com/docs/BOT/apis/getUpdates).

**Đã kiểm tới đâu:** kênh này mới chạy với một máy chủ giả viết theo tài liệu Zalo, gồm mạng rớt, token sai, quá giới hạn, trả lời muộn, tắt máy giữa chừng. **Chưa thử với token thật.** Hãy chạy `KIEM-TRA-ZALO.bat` trước khi dùng.

## Zalo OA doanh nghiệp (ít dùng, có phí)

Dành cho nơi đã có OA xác thực. Điền trong `.env`: `ZALO_APP_ID`, `ZALO_APP_SECRET`, `ZALO_OA_SECRET`, `ZALO_REFRESH_TOKEN`. Đăng ký webhook HTTPS trỏ tới `/api/chatbot/webhook`.

- `ZALO_COST_MODE=FREE_ONLY` (mặc định): chỉ gửi trong 48 giờ sau khi người nhận nhắn OA. Ngoài khoảng đó tin **không gửi được**, web ghi rõ.
- `ZALO_COST_MODE=PAID_ALLOWED`: gửi được tin mẫu ZBS có tính phí, cần `ZALO_ZBS_TEMPLATE_ID` đã duyệt. `ZALO_ZBS_FIELDS` ánh xạ trường của mẫu sang `elderly_name`, `room_name`, `zone_name`, `event_time`, `event_id`.

Token mới được xoay vòng và lưu trong `.local/zalo-tokens.json`. Kênh này chưa thử với OA thật. Giá và điều kiện: [OA](https://zalo.solutions/oa/pricing), [ZBS](https://zalo.solutions/business-message/pricing).
