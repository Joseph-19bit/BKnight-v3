-- Cơ sở dữ liệu do chính bản 2.1 tạo ra, có một cảnh báo radar thật đang mở và tin chưa gửi xong. Dùng để thử nâng cấp.
CREATE TABLE elderly_profiles (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  sleep_start_hour INTEGER NOT NULL DEFAULT 22,
  sleep_end_hour INTEGER NOT NULL DEFAULT 6,
  immobility_threshold_sec INTEGER NOT NULL DEFAULT 15
);
INSERT INTO elderly_profiles (id,full_name,sleep_start_hour,sleep_end_hour,immobility_threshold_sec) VALUES ('elderly-01','Bà Nội (80 tuổi)',22,6,12);
INSERT INTO elderly_profiles (id,full_name,sleep_start_hour,sleep_end_hour,immobility_threshold_sec) VALUES ('elderly-02','Bà Trần Thị Lan (73 tuổi)',21,6,15);
CREATE TABLE houses (
  id TEXT PRIMARY KEY,
  elderly_id TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  FOREIGN KEY (elderly_id) REFERENCES elderly_profiles(id)
);
INSERT INTO houses (id,elderly_id,name,address,created_at) VALUES ('house-01','elderly-01','Nhà thật của nhóm','128 Láng Hạ, Đống Đa, Hà Nội',1798500000000);
INSERT INTO houses (id,elderly_id,name,address,created_at) VALUES ('house-02','elderly-02','Căn hộ Bà Lan','Chung cư Sunrise, Quận 7, TP.HCM',1798500000000);
CREATE TABLE rooms (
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
INSERT INTO rooms (id,house_id,elderly_id,name,floor_label,width_m,height_m,radar_mount_x,radar_mount_y,radar_angle_deg,background_image,door_status) VALUES ('room-01','house-01','elderly-01','Phòng bà','Tầng 1',5,4,2.5,0,0,NULL,'Đóng (An toàn)');
INSERT INTO rooms (id,house_id,elderly_id,name,floor_label,width_m,height_m,radar_mount_x,radar_mount_y,radar_angle_deg,background_image,door_status) VALUES ('room-02','house-01','elderly-01','Phòng khách tầng 2','Tầng 2',6,4.5,3,0,0,NULL,'Cửa ban công: Khóa');
INSERT INTO rooms (id,house_id,elderly_id,name,floor_label,width_m,height_m,radar_mount_x,radar_mount_y,radar_angle_deg,background_image,door_status) VALUES ('room-03','house-02','elderly-02','Phòng sinh hoạt chính','Tầng 8 - Căn 804',5.5,4.2,2.75,0,0,NULL,'Cửa chính: Đóng');
CREATE TABLE sensors (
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
INSERT INTO sensors (id,room_id,name,sensor_type,x_m,y_m,angle_deg,fov_deg,status,battery_pct,rssi_dbm,last_seen_at) VALUES ('sen-02-radar','room-02','Radar 2D Phòng khách','RADAR_2D',3,0,90,120,'ONLINE',92,-59,1798500000000);
INSERT INTO sensors (id,room_id,name,sensor_type,x_m,y_m,angle_deg,fov_deg,status,battery_pct,rssi_dbm,last_seen_at) VALUES ('sen-03-radar','room-03','Radar 2D Trung tâm','RADAR_2D',2.75,0,90,120,'ONLINE',100,-51,1798500000000);
INSERT INTO sensors (id,room_id,name,sensor_type,x_m,y_m,angle_deg,fov_deg,status,battery_pct,rssi_dbm,last_seen_at) VALUES ('sen-01-radar','room-01','Radar 2D Chính','RADAR_2D',2.5,0,90,120,'ONLINE',98,-54,1798500000000);
CREATE TABLE devices (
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
INSERT INTO devices (device_id,room_id,status,last_heartbeat_at,rssi_dbm,battery_pct,offline_threshold_sec,firmware_version,maintenance_until) VALUES ('radar-room-01','room-01','ONLINE',1798500000000,-54,98,20,'v1.2.0-2d-xy',NULL);
INSERT INTO devices (device_id,room_id,status,last_heartbeat_at,rssi_dbm,battery_pct,offline_threshold_sec,firmware_version,maintenance_until) VALUES ('radar-room-02','room-02','ONLINE',1798500000000,-59,92,20,'v1.2.0-2d-xy',NULL);
INSERT INTO devices (device_id,room_id,status,last_heartbeat_at,rssi_dbm,battery_pct,offline_threshold_sec,firmware_version,maintenance_until) VALUES ('radar-room-03','room-03','ONLINE',1798500000000,-51,100,20,'v1.2.1-2d-xy',NULL);
CREATE TABLE room_zones (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  name TEXT NOT NULL,
  zone_type TEXT NOT NULL,
  polygon_json TEXT NOT NULL,
  max_idle_sec INTEGER NOT NULL DEFAULT 20,
  FOREIGN KEY (room_id) REFERENCES rooms(id)
);
INSERT INTO room_zones (id,room_id,name,zone_type,polygon_json,max_idle_sec) VALUES ('zone-bed','room-01','Giường ngủ','REST_ZONE','[[0.2,0.4],[1.8,0.4],[1.8,2.5],[0.2,2.5]]',14400);
INSERT INTO room_zones (id,room_id,name,zone_type,polygon_json,max_idle_sec) VALUES ('zone-sofa','room-01','Ghế đọc sách','REST_ZONE','[[0.2,2.9],[1.4,2.9],[1.4,3.8],[0.2,3.8]]',7200);
INSERT INTO room_zones (id,room_id,name,zone_type,polygon_json,max_idle_sec) VALUES ('zone-bath','room-01','Nhà vệ sinh','HIGH_RISK_ZONE','[[3.4,2.4],[4.9,2.4],[4.9,3.9],[3.4,3.9]]',12);
INSERT INTO room_zones (id,room_id,name,zone_type,polygon_json,max_idle_sec) VALUES ('zone-exit','room-01','Cửa ra vào','EXIT_ZONE','[[4.2,0.0],[5.0,0.0],[5.0,0.9],[4.2,0.9]]',30);
INSERT INTO room_zones (id,room_id,name,zone_type,polygon_json,max_idle_sec) VALUES ('zone-fan','room-01','Quạt cây (Nhiễu)','IGNORE_ZONE','[[2.9,0.2],[3.5,0.2],[3.5,0.8],[2.9,0.8]]',0);
INSERT INTO room_zones (id,room_id,name,zone_type,polygon_json,max_idle_sec) VALUES ('zone-r2-sofa','room-02','Bộ Sofa phòng khách','REST_ZONE','[[0.4,0.6],[2.3,0.6],[2.3,2.3],[0.4,2.3]]',10800);
INSERT INTO room_zones (id,room_id,name,zone_type,polygon_json,max_idle_sec) VALUES ('zone-r2-stairs','room-02','Cầu thang (Rủi ro cao)','HIGH_RISK_ZONE','[[4.5,2.6],[5.9,2.6],[5.9,4.4],[4.5,4.4]]',12);
INSERT INTO room_zones (id,room_id,name,zone_type,polygon_json,max_idle_sec) VALUES ('zone-r2-exit','room-02','Cửa sảnh tầng 2','EXIT_ZONE','[[5.1,0.0],[6.0,0.0],[6.0,0.9],[5.1,0.9]]',30);
INSERT INTO room_zones (id,room_id,name,zone_type,polygon_json,max_idle_sec) VALUES ('zone-r2-curtain','room-02','Rèm ban công','IGNORE_ZONE','[[0.2,3.7],[1.6,3.7],[1.6,4.4],[0.2,4.4]]',0);
INSERT INTO room_zones (id,room_id,name,zone_type,polygon_json,max_idle_sec) VALUES ('zone-r3-bed','room-03','Giường ngủ Bà Lan','REST_ZONE','[[0.3,0.4],[2.0,0.4],[2.0,2.2],[0.3,2.2]]',14400);
INSERT INTO room_zones (id,room_id,name,zone_type,polygon_json,max_idle_sec) VALUES ('zone-r3-bath','room-03','Phòng tắm trơn trượt','HIGH_RISK_ZONE','[[3.9,2.3],[5.3,2.3],[5.3,4.0],[3.9,4.0]]',12);
INSERT INTO room_zones (id,room_id,name,zone_type,polygon_json,max_idle_sec) VALUES ('zone-r3-kitchen','room-03','Bếp nấu','HIGH_RISK_ZONE','[[0.2,2.8],[1.7,2.8],[1.7,4.1],[0.2,4.1]]',18);
INSERT INTO room_zones (id,room_id,name,zone_type,polygon_json,max_idle_sec) VALUES ('zone-r3-exit','room-03','Cửa chính căn hộ','EXIT_ZONE','[[4.6,0.0],[5.5,0.0],[5.5,0.8],[4.6,0.8]]',30);
CREATE TABLE room_objects (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id),
  name TEXT NOT NULL,
  object_type TEXT NOT NULL,
  zone_role TEXT,
  polygon_json TEXT NOT NULL
);
INSERT INTO room_objects (id,room_id,name,object_type,zone_role,polygon_json) VALUES ('obj-ec26c266-61b4-49a5-b72d-1cded263d665','room-01','Ghế mây','CHAIR','REST_ZONE','[[2,2],[3,2],[3,3],[2,3]]');
CREATE TABLE caregivers (
  id TEXT PRIMARY KEY,
  elderly_id TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'ZALO',
  zalo_user_id TEXT NOT NULL,
  priority_order INTEGER NOT NULL,
  wait_seconds INTEGER NOT NULL DEFAULT 12,
  last_zalo_interaction_at INTEGER NOT NULL, zalo_bot_chat_id TEXT,
  FOREIGN KEY (elderly_id) REFERENCES elderly_profiles(id)
);
INSERT INTO caregivers (id,elderly_id,full_name,phone_e164,channel,zalo_user_id,priority_order,wait_seconds,last_zalo_interaction_at,zalo_bot_chat_id) VALUES ('cg-01','elderly-01','Chị Minh Anh (Con gái)','+84901234567','ZALO','zalo-uid-minhanh',1,12,1798500000000,'chat-A');
INSERT INTO caregivers (id,elderly_id,full_name,phone_e164,channel,zalo_user_id,priority_order,wait_seconds,last_zalo_interaction_at,zalo_bot_chat_id) VALUES ('cg-02','elderly-01','Anh Hoàng Nam (Con trai)','+84907654321','ZALO','zalo-uid-hoangnam',2,12,1798500000000,NULL);
INSERT INTO caregivers (id,elderly_id,full_name,phone_e164,channel,zalo_user_id,priority_order,wait_seconds,last_zalo_interaction_at,zalo_bot_chat_id) VALUES ('cg-03','elderly-02','Anh Minh Tuấn (Con trai)','+84912345678','ZALO','zalo-uid-minhtuan',1,15,1798500000000,NULL);
INSERT INTO caregivers (id,elderly_id,full_name,phone_e164,channel,zalo_user_id,priority_order,wait_seconds,last_zalo_interaction_at,zalo_bot_chat_id) VALUES ('cg-04','elderly-02','Chị Thu Hà (Con dâu)','+84987654321','SMS','zalo-uid-thuha',2,15,1798500000000,NULL);
CREATE TABLE zalo_pairing_codes (
  code_hash TEXT PRIMARY KEY,
  caregiver_id TEXT NOT NULL REFERENCES caregivers(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE fall_events (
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
INSERT INTO fall_events (id,room_id,event_type,status,last_x,last_y,zone_name,zone_type,snapshot_svg,triggered_at,ack_at,resolved_at,resolution_note,responder_id,arrival_deadline,reason_tag,trigger_reason,source,trajectory_json) VALUES ('evt-cu-dong','room-01','FALL_OR_IMMOBILITY','RESOLVED',4,3,'Nhà vệ sinh','HIGH_RISK_ZONE','<svg/>',1798500000000,NULL,NULL,NULL,NULL,NULL,NULL,'Nằm yên','RADAR',NULL);
INSERT INTO fall_events (id,room_id,event_type,status,last_x,last_y,zone_name,zone_type,snapshot_svg,triggered_at,ack_at,resolved_at,resolution_note,responder_id,arrival_deadline,reason_tag,trigger_reason,source,trajectory_json) VALUES ('evt-dang-mo','room-01','FALL_OR_IMMOBILITY','CONFIRMED_ALERT',4,3,'Nhà vệ sinh','HIGH_RISK_ZONE','<svg/>',1798500000000,NULL,NULL,NULL,NULL,NULL,NULL,'Nằm yên','RADAR',NULL);
CREATE TABLE webhook_events (
  id TEXT PRIMARY KEY,
  received_at INTEGER NOT NULL
);
CREATE TABLE alert_deliveries (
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
INSERT INTO alert_deliveries (id,event_id,caregiver_id,channel,delivery_status,message_text,user_action,sent_at,ack_at) VALUES ('del-69fb56e1','evt-cu-dong','cg-01','ZALO_BOT','PROVIDER_ACCEPTED','tin cũ',NULL,1798500000000,NULL);
INSERT INTO alert_deliveries (id,event_id,caregiver_id,channel,delivery_status,message_text,user_action,sent_at,ack_at) VALUES ('del-9b9b9dfd','evt-dang-mo','cg-01','ZALO_BOT','PENDING','tin cũ',NULL,1798500000000,NULL);
CREATE TABLE chat_messages (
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
CREATE TABLE telemetry_logs (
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
CREATE TABLE command_logs (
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
CREATE INDEX idx_telemetry_device_ts ON telemetry_logs (device_id, ts_ms);
