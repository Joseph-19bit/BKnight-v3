-- Schema 001: Radar 2D rooms, caregivers, incidents and Zalo operations

CREATE TABLE IF NOT EXISTS elderly_profiles (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  sleep_start_hour INTEGER NOT NULL DEFAULT 22,
  sleep_end_hour INTEGER NOT NULL DEFAULT 6,
  immobility_threshold_sec INTEGER NOT NULL DEFAULT 15
);

CREATE TABLE IF NOT EXISTS houses (
  id TEXT PRIMARY KEY,
  elderly_id TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  FOREIGN KEY (elderly_id) REFERENCES elderly_profiles(id)
);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  house_id TEXT,
  elderly_id TEXT NOT NULL,
  name TEXT NOT NULL,
  floor_label TEXT NOT NULL DEFAULT 'Tầng 1',
  width_m REAL NOT NULL,
  height_m REAL NOT NULL,
  radar_mount_x REAL NOT NULL,
  radar_mount_y REAL NOT NULL,
  radar_angle_deg REAL NOT NULL DEFAULT 0,
  background_image TEXT,
  door_status TEXT NOT NULL DEFAULT 'Đóng (An toàn)',
  FOREIGN KEY (elderly_id) REFERENCES elderly_profiles(id)
);

CREATE TABLE IF NOT EXISTS sensors (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sensor_type TEXT NOT NULL DEFAULT 'RADAR_2D' CHECK (sensor_type = 'RADAR_2D'),
  x_m REAL NOT NULL,
  y_m REAL NOT NULL,
  angle_deg REAL NOT NULL DEFAULT 0,
  fov_deg REAL NOT NULL DEFAULT 120,
  status TEXT NOT NULL DEFAULT 'ONLINE',
  battery_pct INTEGER DEFAULT 100,
  rssi_dbm INTEGER NOT NULL DEFAULT -55,
  last_seen_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS devices (
  device_id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ONLINE',
  last_heartbeat_at INTEGER NOT NULL,
  rssi_dbm INTEGER NOT NULL DEFAULT -55,
  battery_pct INTEGER NOT NULL DEFAULT 100,
  offline_threshold_sec INTEGER NOT NULL DEFAULT 20,
  firmware_version TEXT NOT NULL DEFAULT 'v1.2.0-2d-xy',
  maintenance_until INTEGER,
  FOREIGN KEY (room_id) REFERENCES rooms(id)
);

CREATE TABLE IF NOT EXISTS room_zones (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  name TEXT NOT NULL,
  zone_type TEXT NOT NULL,
  polygon_json TEXT NOT NULL,
  max_idle_sec INTEGER NOT NULL DEFAULT 20,
  FOREIGN KEY (room_id) REFERENCES rooms(id)
);

CREATE TABLE IF NOT EXISTS room_objects (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id),
  name TEXT NOT NULL,
  object_type TEXT NOT NULL,
  zone_role TEXT,
  polygon_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS caregivers (
  id TEXT PRIMARY KEY,
  elderly_id TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'ZALO',
  zalo_user_id TEXT NOT NULL,
  priority_order INTEGER NOT NULL,
  wait_seconds INTEGER NOT NULL DEFAULT 12,
  last_zalo_interaction_at INTEGER NOT NULL,
  FOREIGN KEY (elderly_id) REFERENCES elderly_profiles(id)
);

CREATE TABLE IF NOT EXISTS zalo_pairing_codes (
  code_hash TEXT PRIMARY KEY,
  caregiver_id TEXT NOT NULL REFERENCES caregivers(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS fall_events (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  status TEXT NOT NULL,
  last_x REAL NOT NULL,
  last_y REAL NOT NULL,
  zone_name TEXT NOT NULL,
  zone_type TEXT NOT NULL,
  snapshot_svg TEXT,
  triggered_at INTEGER NOT NULL,
  ack_at INTEGER,
  resolved_at INTEGER,
  resolution_note TEXT,
  responder_id TEXT,
  arrival_deadline INTEGER,
  reason_tag TEXT,
  trigger_reason TEXT,
  source TEXT NOT NULL DEFAULT 'UNKNOWN',
  trajectory_json TEXT,
  FOREIGN KEY (room_id) REFERENCES rooms(id)
);

CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY,
  received_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_deliveries (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  caregiver_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  delivery_status TEXT NOT NULL,
  message_text TEXT NOT NULL,
  user_action TEXT,
  sent_at INTEGER NOT NULL,
  ack_at INTEGER,
  FOREIGN KEY (event_id) REFERENCES fall_events(id),
  FOREIGN KEY (caregiver_id) REFERENCES caregivers(id)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  sender_role TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  text TEXT NOT NULL,
  buttons_json TEXT,
  snapshot_svg TEXT,
  channel_type TEXT NOT NULL DEFAULT 'OA_CS',
  event_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS telemetry_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  ts_ms INTEGER NOT NULL,
  raw_x REAL NOT NULL,
  raw_y REAL NOT NULL,
  room_x REAL NOT NULL,
  room_y REAL NOT NULL,
  speed_mps REAL NOT NULL,
  zone_type TEXT NOT NULL,
  fsm_state TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'UNKNOWN'
);

CREATE TABLE IF NOT EXISTS command_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  room_id TEXT,
  category TEXT NOT NULL,
  command_type TEXT NOT NULL,
  actor TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'SUCCESS',
  details_json TEXT
);
