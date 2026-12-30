# AUDIT: những gì tìm thấy trong bản 2.1

Kiểm ngày 29/12/2026 trên Node 22.24, Linux. "Tái hiện" nghĩa là đã chạy lệnh và thấy lỗi xảy ra, không phải chỉ đọc code.

Mọi lỗi dưới đây đã xử lý ở bản 3.0. Bằng chứng từng phần: [PLAN.md](PLAN.md). B6: ngồi phịch xuống ghế chưa khai báo không giải được bằng radar 2D, xem [GIOI-HAN.md](docs/GIOI-HAN.md).

## Mốc đo trước khi sửa

| Việc đo | Kết quả bản 2.1 |
|---|---|
| `node --test` | 48/48 đạt |
| `cham_diem.js 100 120000`, radar **giả lập** | té có báo 924/1000, báo nhầm 37/1400 |
| `cham_diem.js 100 50000`, radar **giả lập** | té có báo 915/1000, báo nhầm 20/1400 |
| "Ra khỏi tầm, radar giữ điểm cuối 1 giây" | 0/100 ở cả hai |
| Dữ liệu tải khi mở trang chủ | 235 KB |
| `buildLiveState()` | khoảng 0,9 ms và 23,7 KB mỗi lần, 4 lần/giây cho mỗi trang đang mở |

## Mức A: có thể làm người nhà không nhận được tin

| # | Lỗi | Bằng chứng | Chỗ sai |
|---|---|---|---|
| A1 | Mất Wi-Fi đúng lúc đang nghi té thì nghi ngờ bị xóa. Tin mất kết nối còn ghi "Đây không phải cảnh báo té ngã". | Tái hiện: `SUSPECT` thành `NORMAL` sau 9 giây mất mạng | `fall_fsm.js`, `evaluate()`, đoạn `> 5000`; `family_messages.js`, `offline` |
| A2 | Máy chủ tắt giữa lúc tạo cảnh báo và lúc gửi xong thì người đầu tiên **không bao giờ** nhận tin. Tin nằm mãi ở `PENDING`. | Tái hiện: mở lại, số tin gửi lại là 0 | `escalation_service.js`, `recover()`, `scheduleEscalation()` |
| A3 | Đồng hồ máy tính lùi (đồng bộ giờ) giữa lúc nghi té thì không báo nữa cho tới khi đồng hồ đuổi kịp. | Tái hiện: lùi 1 giờ, 35 giây sau vẫn `SUSPECT` | `fall_fsm.js`, mọi phép trừ `nowMs` |
| A4 | Hẹn giờ báo người kế tiếp chỉ nằm trong RAM; máy ngủ rồi thức hoặc khởi động lại là đếm lại từ đầu. | Đọc code, xác nhận bằng A2 | `escalation_service.js`, `timers` |
| A5 | ESP32 chỉ trả khung mới nhất. Mạng khựng 1 giây trùng cú té là mất hẳn cú té. | Đọc firmware; bài thử `bridge_v3.test.js` | `ld2450_s3.ino`, `serveRadar()` |
| A6 | Phòng không có radar thật vẫn bị coi là thiết bị. Mất kết nối thì gửi cả tin của phòng đó. | Tái hiện: nhận hai tin, một tin cho "Phòng khách tầng 2" không có radar | `escalation_service.js`, `checkDeviceHealth()` |

## Mức B: hoạt động sai

| # | Lỗi | Bằng chứng |
|---|---|---|
| B1 | Với radar **thật**, người thân trả lời "1 đang tới" thì chỉ **15 giây** sau hệ thống coi là quá hạn và báo người khác. Lẽ ra 5 phút. | Tái hiện. `start.js` ép `DEMO_MODE=true` nên `chatbot_router.js` lấy hạn của bản trình diễn |
| B2 | Cũng vì B1, radar thật không bao giờ gửi được qua Zalo OA dù đã cấu hình. | `family_notifier.js`, `route()`: `!demoEnabled()` |
| B3 | Cài radar thật lần đầu lại nạp sẵn nhà mẫu "Bác Minh" với số điện thoại giả. | `migrator.js`, điều kiện `DEMO_MODE` |
| B4 | `sleep_start_hour`, `sleep_end_hour`, `immobility_threshold_sec`, `max_idle_sec` lưu mà không dùng. | Tìm toàn bộ code, chỉ có chỗ ghi |
| B5 | Chỉ theo dõi một phòng. `room-01`, `radar-room-01`, `zalo-uid-minhanh` ghi cứng trong 4 tệp của máy chủ. | Tìm chuỗi |
| B6 | Đi nhanh 1,4 m/s rồi đứng lại: báo nhầm 29/100. Ngồi phịch xuống ghế chưa khai báo: 63/100. Radar giả lập. | Bảng mốc |
| B7 | Tệp ghi bỏ hết tọa độ khi có từ hai người. | `recording.js`, `ambiguous` |
| B8 | Hai người thân cùng trả lời, người sau vẫn thấy câu "không có cảnh báo" thay vì biết ai đã xử lý. | `chatbot_router.js`, `handleButtonPayload()` |

## Mức C: bảo mật và riêng tư

| # | Lỗi | Bằng chứng |
|---|---|---|
| C1 | **Chưa đăng nhập** vẫn xem được số điện thoại người thân, địa chỉ nhà, vị trí, lịch sử, khi `DEMO_MODE=true`. `start.js` lại luôn ép bật chế độ này cho radar thật. | Tái hiện: `GET /api/state` trả 14,5 KB có số điện thoại và địa chỉ |
| C2 | Chưa đăng nhập vẫn gọi được `/api/simulator/scenario`, `/api/config/sla`, `/api/caregivers/window`. | Tái hiện với `force_offline` |
| C3 | PIN mặc định `admin123` và khóa phiên mặc định nằm trong code; ai có code cũng tự ký được token quản trị. | `config/auth.js` |
| C4 | Token nằm trong `localStorage`, không thu hồi được, mọi người chung một quyền. | `api_client.js`, `auth.js` |
| C5 | Không có Content-Security-Policy, không chống nhúng khung, không có Referrer-Policy. | `curl -I` |
| C6 | API đám mây `/api/live` công khai tọa độ và tốc độ của người trong phòng. | `cloud_publisher.js`, `cloud/live.js` |
| C7 | Thân yêu cầu tới 4 MB cho mọi API, kể cả chưa đăng nhập. | `readJsonBody()` |

## Mức D: trải nghiệm

| # | Vấn đề |
|---|---|
| D1 | Lúc đếm ngược hỏi "Bác có ổn không?" và nút to nhất là "Tôi ổn": hiểu lầm rằng người té phải bấm. Câu đọc "hoặc ngồi dậy" là sai vì ngồi dậy tại chỗ không hủy. |
| D2 | Khi có cảnh báo, trên điện thoại phải cuộn qua bản đồ mới tới phần cần đọc, và không có nút gọi điện. |
| D3 | Không có hướng dẫn cho nhà trống. Trang "Nhà và phòng" và "Cài đặt" trùng chức năng. |
| D4 | `public/index.html` và `dashboard.css` còn thiết kế xanh cũ. Dùng `window.confirm`. |
| D5 | `renderHome` vẽ lại cả khối mỗi khi trạng thái đổi, có thể mất ô đang chọn. |

## Mức E: bền và dễ bảo trì

| # | Vấn đề |
|---|---|
| E1 | `api_router.js` 830 dòng trong một hàm; `portal.js` 800 dòng. |
| E2 | `buildLiveState()` đọc cơ sở dữ liệu nhiều lần cho mỗi lần phát, gửi lại cả nhật ký 80 dòng. |
| E3 | SQLite chế độ `delete`, `user_version` bằng 0, không sao lưu trước khi nâng cấp. |
| E4 | SSE không có tin giữ kết nối, không giới hạn bộ đệm với trình duyệt chậm. |
| E5 | Bảng `chat_messages`, `command_logs`, `webhook_events` không bao giờ dọn. |
| E6 | `build-cloud-portal.js` thay chuỗi trong mã nguồn, đổi một dòng là hỏng. |
| E7 | Không dùng: `family-care-hero.png` (2,2 MB), `oa-avatar.svg`, `tenli-style-guide.md`, `context.md`, `index.html` ở gốc, trạng thái `TARGET_LOST_CHECK`. |

## Mục trong danh sách cho sẵn mà mô tả chưa đúng hẳn

- "Nút hủy trên web": API hủy có đòi đăng nhập. Phần không đòi đăng nhập là các API mô phỏng (C2).
- "Đọc thưa hơn 5 lần/giây thì giảm mạnh": đúng, xem bảng theo nhịp đọc trong `CHANGELOG.md`.
