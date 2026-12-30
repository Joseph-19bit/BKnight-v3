-- Seed Multi-House Demo Data (Idempotent with INSERT OR IGNORE)

INSERT OR IGNORE INTO elderly_profiles (id, full_name, sleep_start_hour, sleep_end_hour, immobility_threshold_sec)
VALUES
  ('elderly-01', 'Bác Nguyễn Văn Minh (76 tuổi)', 22, 6, 12),
  ('elderly-02', 'Bà Trần Thị Lan (73 tuổi)', 21, 6, 15);

INSERT OR IGNORE INTO houses (id, elderly_id, name, address)
VALUES
  ('house-01', 'elderly-01', 'Nhà Bác Minh', '128 Láng Hạ, Đống Đa, Hà Nội'),
  ('house-02', 'elderly-02', 'Căn hộ Bà Lan', 'Chung cư Sunrise, Quận 7, TP.HCM');

INSERT OR IGNORE INTO rooms (id, house_id, elderly_id, name, floor_label, width_m, height_m, radar_mount_x, radar_mount_y, radar_angle_deg, background_image, door_status)
VALUES
  ('room-01', 'house-01', 'elderly-01', 'Phòng ngủ tầng 1', 'Tầng 1', 5.0, 4.0, 2.5, 0.0, 0.0, NULL, 'Đóng (An toàn)'),
  ('room-02', 'house-01', 'elderly-01', 'Phòng khách tầng 2', 'Tầng 2', 6.0, 4.5, 3.0, 0.0, 0.0, NULL, 'Cửa ban công: Khóa'),
  ('room-03', 'house-02', 'elderly-02', 'Phòng sinh hoạt chính', 'Tầng 8 - Căn 804', 5.5, 4.2, 2.75, 0.0, 0.0, NULL, 'Cửa chính: Đóng');

INSERT OR IGNORE INTO devices (device_id, room_id, status, last_heartbeat_at, rssi_dbm, battery_pct, offline_threshold_sec, firmware_version, maintenance_until)
VALUES
  ('radar-room-01', 'room-01', 'ONLINE', unixepoch() * 1000, -54, 98, 20, 'v1.2.0-2d-xy', NULL),
  ('radar-room-02', 'room-02', 'ONLINE', unixepoch() * 1000, -59, 92, 20, 'v1.2.0-2d-xy', NULL),
  ('radar-room-03', 'room-03', 'ONLINE', unixepoch() * 1000, -51, 100, 20, 'v1.2.1-2d-xy', NULL);

INSERT OR IGNORE INTO sensors (id, room_id, name, sensor_type, x_m, y_m, angle_deg, fov_deg, status, battery_pct, rssi_dbm, last_seen_at)
VALUES
  ('sen-01-radar', 'room-01', 'Radar 2D Chính', 'RADAR_2D', 2.5, 0.0, 90, 120, 'ONLINE', 98, -54, unixepoch() * 1000),
  ('sen-02-radar', 'room-02', 'Radar 2D Phòng khách', 'RADAR_2D', 3.0, 0.0, 90, 120, 'ONLINE', 92, -59, unixepoch() * 1000),
  ('sen-03-radar', 'room-03', 'Radar 2D Trung tâm', 'RADAR_2D', 2.75, 0.0, 90, 120, 'ONLINE', 100, -51, unixepoch() * 1000);

INSERT OR IGNORE INTO room_zones (id, room_id, name, zone_type, polygon_json, max_idle_sec)
VALUES
  ('zone-bed', 'room-01', 'Giường ngủ', 'REST_ZONE', '[[0.2,0.4],[1.8,0.4],[1.8,2.5],[0.2,2.5]]', 14400),
  ('zone-sofa', 'room-01', 'Ghế đọc sách', 'REST_ZONE', '[[0.2,2.9],[1.4,2.9],[1.4,3.8],[0.2,3.8]]', 7200),
  ('zone-bath', 'room-01', 'Nhà vệ sinh', 'HIGH_RISK_ZONE', '[[3.4,2.4],[4.9,2.4],[4.9,3.9],[3.4,3.9]]', 12),
  ('zone-exit', 'room-01', 'Cửa ra vào', 'EXIT_ZONE', '[[4.2,0.0],[5.0,0.0],[5.0,0.9],[4.2,0.9]]', 30),
  ('zone-fan', 'room-01', 'Quạt cây (Nhiễu)', 'IGNORE_ZONE', '[[2.9,0.2],[3.5,0.2],[3.5,0.8],[2.9,0.8]]', 0),

  ('zone-r2-sofa', 'room-02', 'Bộ Sofa phòng khách', 'REST_ZONE', '[[0.4,0.6],[2.3,0.6],[2.3,2.3],[0.4,2.3]]', 10800),
  ('zone-r2-stairs', 'room-02', 'Cầu thang (Rủi ro cao)', 'HIGH_RISK_ZONE', '[[4.5,2.6],[5.9,2.6],[5.9,4.4],[4.5,4.4]]', 12),
  ('zone-r2-exit', 'room-02', 'Cửa sảnh tầng 2', 'EXIT_ZONE', '[[5.1,0.0],[6.0,0.0],[6.0,0.9],[5.1,0.9]]', 30),
  ('zone-r2-curtain', 'room-02', 'Rèm ban công', 'IGNORE_ZONE', '[[0.2,3.7],[1.6,3.7],[1.6,4.4],[0.2,4.4]]', 0),

  ('zone-r3-bed', 'room-03', 'Giường ngủ Bà Lan', 'REST_ZONE', '[[0.3,0.4],[2.0,0.4],[2.0,2.2],[0.3,2.2]]', 14400),
  ('zone-r3-bath', 'room-03', 'Phòng tắm trơn trượt', 'HIGH_RISK_ZONE', '[[3.9,2.3],[5.3,2.3],[5.3,4.0],[3.9,4.0]]', 12),
  ('zone-r3-kitchen', 'room-03', 'Bếp nấu', 'HIGH_RISK_ZONE', '[[0.2,2.8],[1.7,2.8],[1.7,4.1],[0.2,4.1]]', 18),
  ('zone-r3-exit', 'room-03', 'Cửa chính căn hộ', 'EXIT_ZONE', '[[4.6,0.0],[5.5,0.0],[5.5,0.8],[4.6,0.8]]', 30);

INSERT OR IGNORE INTO caregivers (id, elderly_id, full_name, phone_e164, channel, zalo_user_id, priority_order, wait_seconds, last_zalo_interaction_at)
VALUES
  ('cg-01', 'elderly-01', 'Chị Minh Anh (Con gái)', '+84901234567', 'ZALO', 'zalo-uid-minhanh', 1, 12, unixepoch() * 1000),
  ('cg-02', 'elderly-01', 'Anh Hoàng Nam (Con trai)', '+84907654321', 'ZALO', 'zalo-uid-hoangnam', 2, 12, unixepoch() * 1000),
  ('cg-03', 'elderly-02', 'Anh Minh Tuấn (Con trai)', '+84912345678', 'ZALO', 'zalo-uid-minhtuan', 1, 15, unixepoch() * 1000),
  ('cg-04', 'elderly-02', 'Chị Thu Hà (Con dâu)', '+84987654321', 'SMS', 'zalo-uid-thuha', 2, 15, unixepoch() * 1000);

INSERT OR IGNORE INTO chat_messages (id, sender_role, recipient_id, text, buttons_json, snapshot_svg, channel_type, event_id, created_at)
VALUES (
  'msg-welcome-01',
  'OA_BOT',
  'zalo-uid-minhanh',
  'MÔ PHỎNG · BKnight OA đang giám sát hệ thống đa nhà (Nhà Bác Minh & Căn hộ Bà Lan). Gõ /trangthai hoặc bấm nút bên dưới để kiểm tra nhanh.',
  '[{"title":"Kiểm tra trạng thái","type":"oa.query.show","payload":"/trangthai"},{"title":"Xem nhật ký hôm nay","type":"oa.query.show","payload":"/lichsu"}]',
  NULL,
  'OA_CS',
  NULL,
  unixepoch() * 1000
);
