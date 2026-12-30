# Các đường API và quyền

Tệp này được sinh tự động bằng `node scripts/tao-bang-api.js`. Bài thử `security.test.js` gọi thử từng dòng với tư cách khách và người thân.

Mọi yêu cầu thay đổi dữ liệu từ trình duyệt phải kèm cookie phiên và header `X-CSRF`. Thân yêu cầu tối đa 64 KB, trừ lưu sơ đồ (256 KB), tải ảnh nền (4 MB) và nhập dữ liệu (12 MB). Mỗi địa chỉ tối đa 1.200 lần thay đổi mỗi phút; đăng nhập sai 5 lần thì khóa 1 phút.

| Đường | Quyền | Việc |
|---|---|---|
| `GET /api/auth/session` | Ai cũng gọi được | Đã đăng nhập chưa, có cần đặt PIN lần đầu không |
| `POST /api/auth/setup` | Ai cũng gọi được | Đặt PIN lần đầu, chỉ từ chính máy tính này và chỉ khi chưa có ai |
| `POST /api/auth/login` | Ai cũng gọi được | Đăng nhập bằng PIN, sai 5 lần thì khóa 1 phút |
| `POST /api/auth/logout` | Đã đăng nhập | Đăng xuất phiên này |
| `POST /api/auth/pin` | Đã đăng nhập | Đổi PIN của chính mình |
| `GET /api/users` | Người quản lý | Danh sách người dùng |
| `POST /api/users` | Người quản lý | Thêm người dùng |
| `POST /api/users/:id/pin` | Người quản lý | Đặt lại PIN cho người khác |
| `DELETE /api/users/:id` | Người quản lý | Xóa người dùng và thu hồi mọi phiên |
| `GET /api/sessions` | Người quản lý | Các thiết bị đang đăng nhập |
| `DELETE /api/sessions/:id` | Người quản lý | Đăng xuất một thiết bị |
| `GET /api/health` | Ai cũng gọi được | Máy chủ còn chạy không |
| `GET /api/state` | Đã đăng nhập | Toàn bộ trạng thái của một phòng và tóm tắt mọi phòng |
| `GET /api/houses` | Đã đăng nhập | Danh sách nhà và phòng |
| `GET /api/logs` | Người quản lý | Nhật ký hệ thống |
| `GET /api/self-test` | Người quản lý | Tự kiểm tra toàn hệ thống |
| `GET /api/stream` | Đã đăng nhập | Luồng cập nhật trực tiếp (SSE) |
| `GET /api/events` | Đã đăng nhập | Lịch sử cảnh báo, có lọc |
| `GET /api/events/:id` | Đã đăng nhập | Chi tiết một cảnh báo: ảnh sơ đồ, đường đi, đã báo ai |
| `POST /api/family/action` | Đã đăng nhập | Tôi đang tới, đã an toàn, báo nhầm |
| `POST /api/family/cancel` | Đã đăng nhập | Không sao, đừng báo (lúc đếm ngược) |
| `POST /api/family/im-ok` | Đã đăng nhập | Tên cũ của /api/family/cancel |
| `POST /api/events/:id/seat` | Người quản lý | Khai báo chỗ ngồi ngay tại nơi vừa báo nhầm |
| `POST /api/maintenance` | Người quản lý | Tạm dừng cảnh báo tối đa 2 giờ, hoặc bật lại |
| `POST /api/houses` | Người quản lý | Tạo nhà mới kèm phòng đầu tiên |
| `GET /api/houses/:id/settings` | Người quản lý | Thông tin nhà |
| `PUT /api/houses/:id/settings` | Người quản lý | Sửa tên nhà, địa chỉ, người được theo dõi |
| `PUT /api/houses/:id/household` | Người quản lý | Giờ ngủ, nhắc ở yên, cách báo, bản tin sáng |
| `POST /api/rooms` | Người quản lý | Thêm phòng |
| `POST /api/rooms/select` | Người quản lý | Chọn phòng hiện trước trên màn hình |
| `PUT /api/rooms/:id/settings` | Người quản lý | Đổi tên phòng, tầng |
| `DELETE /api/rooms/:id` | Người quản lý | Xóa phòng và lịch sử của phòng |
| `PUT /api/rooms/:id/layout` | Người quản lý | Lưu sơ đồ phòng |
| `GET /api/rooms/:id/background` | Đã đăng nhập | Ảnh nền của phòng, chia phần |
| `POST /api/rooms/:id/background` | Người quản lý | Tải ảnh nền PNG, JPEG, WebP |
| `DELETE /api/rooms/:id/background` | Người quản lý | Gỡ ảnh nền |
| `POST /api/caregivers` | Người quản lý | Thêm người thân |
| `POST /api/caregivers/reorder` | Người quản lý | Đổi thứ tự báo tin |
| `PUT /api/caregivers/:id` | Người quản lý | Sửa người thân, ca trực, thời gian chờ |
| `DELETE /api/caregivers/:id` | Người quản lý | Xóa người thân |
| `GET /api/devices` | Người quản lý | Radar đã khai báo (không kèm khóa) |
| `POST /api/devices/scan` | Người quản lý | Tìm ESP32 trong mạng nhà |
| `POST /api/devices/test` | Người quản lý | Thử kết nối trước khi lưu |
| `POST /api/devices` | Người quản lý | Gắn radar vào phòng |
| `DELETE /api/devices/:id` | Người quản lý | Gỡ radar |
| `POST /api/devices/:id/threshold` | Người quản lý | Sau bao nhiêu giây im lặng thì coi là mất kết nối |
| `GET /api/setup-walk` | Người quản lý | Tiến độ đi thử và gợi ý sơ đồ |
| `POST /api/setup-walk` | Người quản lý | Bắt đầu hoặc dừng một bước đi thử |
| `GET /api/zalo/status` | Người quản lý | Tình trạng kênh Zalo |
| `POST /api/zalo-bot/token` | Người quản lý | Nhập token Zalo Bot, cất trên máy, không bao giờ gửi ngược ra |
| `POST /api/zalo/live` | Người quản lý | Bật hoặc tắt gửi tin thật từ radar |
| `POST /api/zalo/test` | Người quản lý | Gửi tin kiểm tra |
| `POST /api/zalo-bot/link` | Người quản lý | Tạo mã 6 số để nối Zalo |
| `POST /api/zalo-bot/unlink` | Người quản lý | Bỏ nối Zalo |
| `POST /api/zalo/pair` | Người quản lý | Mã liên kết Zalo OA (nâng cao) |
| `POST /api/chatbot/webhook` | Ai cũng gọi được | Zalo OA gọi vào, bắt buộc có chữ ký |
| `POST /api/notifier/send` | Người quản lý | Gửi một câu tự soạn qua OA |
| `POST /api/telemetry` | Thiết bị có khóa, hoặc người quản lý | Thiết bị đẩy một khung radar (cầu nối trong máy không cần đường này) |
| `POST /api/heartbeat` | Thiết bị có khóa, hoặc người quản lý | Thiết bị báo còn sống |
| `POST /api/demo/telemetry` | Người quản lý, chỉ ở bản trình diễn | Tự kéo người ảo trên bản đồ |
| `POST /api/simulator/scenario` | Người quản lý, chỉ ở bản trình diễn | Chạy, dừng, đặt lại tình huống trình diễn |
| `POST /api/demo/chat-command` | Người quản lý, chỉ ở bản trình diễn | Trả lời thay người thân trên điện thoại mô phỏng |
| `POST /api/config/sla` | Người quản lý, chỉ ở bản trình diễn | Đổi nhịp chờ: trình diễn hay như dùng thật |
| `GET /api/houses/:id/export` | Người quản lý | Tải về toàn bộ dữ liệu của một nhà |
| `POST /api/import` | Người quản lý | Nhập dữ liệu thành một nhà mới |
| `DELETE /api/houses/:id` | Người quản lý | Xóa hẳn một nhà, cần gõ lại đúng tên nhà |
| `GET /api/backups` | Người quản lý | Danh sách bản sao lưu |
| `POST /api/backups` | Người quản lý | Sao lưu ngay |
| `GET /api/prototype/recording` | Người quản lý | Trạng thái ghi dữ liệu radar |
| `POST /api/prototype/recording` | Người quản lý | Ghi 20 giây dữ liệu radar, chỉ từ máy tính này, cần mọi người đồng ý |

Bản đám mây chỉ chuyển tiếp một phần các đường này, xem `allowedPortalRequest` trong `backend/cloud/portal.js`. Người dùng, mã PIN, token, khóa thiết bị, xuất, nhập và xóa dữ liệu không bao giờ đi qua đám mây.
