# Kiến trúc

JavaScript thuần, Node 22.13 trở lên, không có gói npm. Một tiến trình Node chạy tất cả: đọc radar, phát hiện, lưu, gửi tin, phục vụ web.

```
ESP32 + LD2450 ──Wi-Fi nhà──▶ bridge/radar_link ─▶ services/room_monitor (mỗi phòng một bộ)
  giữ 24 khung gần nhất                               │ engine/: geometry ▸ tracker ▸ track ▸ evidence ▸ fall_fsm
                                                      ▼
                       services/radar_pipeline_service ─▶ SQLite: fall_events, outbox
                                                      │
             ┌────────────────────────────────────────┼──────────────────────────┐
   escalation_service (báo người kế tiếp)   family_notifier ─▶ outbox_worker ─▶ Zalo   app/live_hub ─SSE─▶ web
```

## Bộ phát hiện, `backend/engine`

Mỗi tệp một bước, thử riêng được:

| Tệp | Việc |
|---|---|
| `geometry.js` | Đổi tọa độ radar sang tọa độ phòng, bỏ chấm ngoài tường |
| `tracker.js` | Ghép chấm với từng người, dự đoán vị trí để không tráo khi cắt ngang |
| `track.js` | Một người: làm mượt, tốc độ, dừng, mất dấu |
| `evidence.js` | Chấm điểm nghi ngờ và giải thích bằng tiếng thường |
| `fall_fsm.js` | Quyết định: bình thường, đang để ý, đếm ngược, báo |
| `idle_policy.js` | Nhắc khi ở yên quá lâu, theo giờ ngủ, vùng và phòng |
| `room_from_walk.js` | Gợi ý sơ đồ từ buổi đi thử |
| `tuning.js` | Mọi ngưỡng, có giải thích |

Điểm nghi ngờ: tốc độ cao bất thường tối đa 55, ngắn rồi dừng gấp 30, trước đó chậm hơn nhiều 15. Từ 70 trở lên **và** sau đó nằm yên hoặc mất dấu thì đếm ngược.

## Bốn nguyên tắc để không mất tin

1. **Việc hẹn giờ nằm trong cơ sở dữ liệu**, không nằm trong RAM: `fall_events.next_step_at`, bảng `outbox`, bảng `suspicions`. Tắt máy lúc nào cũng làm tiếp được.
2. **Đo khoảng thời gian bằng đồng hồ đơn điệu** (`config/clock.js`), nên chỉnh giờ máy tính không ảnh hưởng.
3. **Mất tín hiệu khi đang nghi thì vẫn báo** (`link_guard.js`), và nói rõ là vì mất tín hiệu.
4. **Đĩa hỏng vẫn gửi** (`sendWithoutStorage`).

## Giao thức với ESP32

Máy tính hỏi, ESP32 trả lời. Yêu cầu ký HMAC-SHA256 trên một số ngẫu nhiên; trả lời mã hóa AES-256-GCM gắn với số đó.

- Bản cũ `/api/telemetry`: chỉ khung mới nhất. ESP32 3.0 vẫn giữ đường này.
- Bản mới `/api/v2/frames?after=N`: mọi khung sau số N, thời điểm đo, tình trạng thiết bị.

Phần mềm thử bản mới trước, không có thì tự lùi về bản cũ. Địa chỉ đổi thì tự quét lại mạng và nhận ra thiết bị bằng khóa.

## Dữ liệu

SQLite, chế độ WAL. `database/schemas` là cấu trúc, `database/migrations` nâng cấp theo `PRAGMA user_version` và sao lưu trước. `database/repositories/parts` là nơi duy nhất có câu SQL nghiệp vụ.

Nhà thật: `.local/radar-live-prototype.db`. Trình diễn: `database/data/radar_demo.db`. Token và khóa **không** nằm trong cơ sở dữ liệu mà ở `.local/secrets.json` và `.local/devices.json`, nên bản sao lưu và tệp xuất không bao giờ chứa chúng.

## Web

`frontend/app/store.js` là nơi duy nhất giữ trạng thái. `main.js` điều hướng. Mỗi màn hình là một tệp trong `screens/`, xuất một hàm nhận `(khung, { go, param })` và trả về `{ update(cái_gì), leave() }`. `region()` trong `dom.js` chỉ vẽ lại khối có dữ liệu đổi.

Trạng thái đầy đủ chỉ gửi khi có thay đổi. Vị trí gửi riêng, 5 lần mỗi giây. Các thẻ trình duyệt dùng chung một kết nối qua SharedWorker.

Quyền: xem [API.md](API.md), bảng này sinh từ mã nguồn và có bài thử cho từng dòng.
