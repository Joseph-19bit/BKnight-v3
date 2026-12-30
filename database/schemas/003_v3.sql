-- Bảng mới của bản 3.0. Bản 2.1 bỏ qua các bảng này nên vẫn mở lại được dữ liệu.
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'FAMILY')),
  pin_hash TEXT NOT NULL,
  caregiver_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  device_label TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- Hàng đợi tin gửi ra ngoài. Tắt máy giữa chừng thì mở lại vẫn gửi tiếp.
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dedupe_key TEXT NOT NULL UNIQUE,
  event_id TEXT,
  delivery_id TEXT,
  caregiver_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'QUEUED',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  last_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_outbox_due ON outbox (status, next_at);

-- Nghi ngờ đang dở dang của từng phòng, để máy chủ có sập giữa lúc đếm ngược thì mở lại vẫn báo.
CREATE TABLE IF NOT EXISTS open_suspicions (room_id TEXT PRIMARY KEY, data_json TEXT NOT NULL, updated_at INTEGER NOT NULL);

-- Mỗi giờ một dòng: radar nhìn được bao nhiêu giây trong giờ đó. Dùng cho bản tin sáng.
CREATE TABLE IF NOT EXISTS device_hours (
  device_id TEXT NOT NULL, hour_ms INTEGER NOT NULL, frames INTEGER NOT NULL DEFAULT 0, seconds_ok INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (device_id, hour_ms)
);

CREATE INDEX IF NOT EXISTS idx_events_room_time ON fall_events (room_id, triggered_at);
CREATE INDEX IF NOT EXISTS idx_deliveries_event ON alert_deliveries (event_id);
CREATE INDEX IF NOT EXISTS idx_chat_time ON chat_messages (created_at);
CREATE INDEX IF NOT EXISTS idx_logs_time ON command_logs (created_at);
