const crypto = require('node:crypto');

module.exports = {
  listHousesWithRooms() {
    const houses = this.db.prepare('SELECT * FROM houses ORDER BY id ASC').all();
    const rooms = this.db.prepare('SELECT * FROM rooms ORDER BY house_id ASC, id ASC').all();
    return houses.map((h) => ({
      ...h,
      rooms: rooms.filter((r) => r.house_id === h.id)
    }));
  },

  createHouse({ name, address = '', elderlyName }) {
    const elderlyId = `elderly-${crypto.randomUUID().slice(0, 8)}`;
    const houseId = `house-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare('INSERT INTO elderly_profiles (id, full_name, sleep_start_hour, sleep_end_hour, immobility_threshold_sec) VALUES (?, ?, 22, 6, 15)')
      .run(elderlyId, elderlyName || `Chủ nhà ${name}`);
    this.db
      .prepare('INSERT INTO houses (id, elderly_id, name, address) VALUES (?, ?, ?, ?)')
      .run(houseId, elderlyId, name, address);
    return this.db.prepare('SELECT * FROM houses WHERE id = ?').get(houseId);
  },

  createRoom({ houseId, name, floorLabel = 'Tầng 1', widthM = 5.0, heightM = 4.0 }) {
    const house = this.db.prepare('SELECT * FROM houses WHERE id = ?').get(houseId);
    if (!house) throw new Error('Không tìm thấy ngôi nhà đã chọn');

    const roomId = `room-${crypto.randomUUID().slice(0, 8)}`;
    const deviceId = `radar-${roomId}`;
    const mountX = Number((widthM / 2).toFixed(2));
    const mountY = 0;

    this.db
      .prepare(
        `INSERT INTO rooms (id, house_id, elderly_id, name, floor_label, width_m, height_m, radar_mount_x, radar_mount_y, radar_angle_deg)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
      )
      .run(roomId, houseId, house.elderly_id, name, floorLabel, widthM, heightM, mountX, mountY);

    this.db
      .prepare(
        `INSERT INTO devices (device_id, room_id, status, last_heartbeat_at, rssi_dbm, battery_pct, offline_threshold_sec, firmware_version)
         VALUES (?, ?, 'ONLINE', ?, -55, 100, 20, 'v1.2.0-2d-xy')`
      )
      .run(deviceId, roomId, Date.now());

    this.db
      .prepare(
        `INSERT INTO sensors (id, room_id, name, sensor_type, x_m, y_m, angle_deg, fov_deg, status, battery_pct, rssi_dbm, last_seen_at)
         VALUES (?, ?, 'Radar 2D Chính', 'RADAR_2D', ?, ?, 90, 120, 'ONLINE', 100, -55, ?)`
      )
      .run(`sen-${crypto.randomUUID().slice(0, 8)}`, roomId, mountX, mountY, Date.now());

    return this.getRoomContext(roomId);
  },

  getRoomContext(roomId = 'room-01') {
    let room = this.db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId);
    if (!room) return null;

    const house = this.db.prepare('SELECT * FROM houses WHERE id = ?').get(room.house_id);
    const elderly = this.db.prepare('SELECT * FROM elderly_profiles WHERE id = ?').get(room.elderly_id);
    const device = this.db.prepare('SELECT * FROM devices WHERE room_id = ?').get(room.id);
    const sensors = this.getSensors(room.id);
    const zones = this.getZones(room.id);
    const caregivers = this.getCaregivers(room.elderly_id);
    const objects = this.db.prepare('SELECT * FROM room_objects WHERE room_id = ? ORDER BY id').all(room.id)
      .map(({ polygon_json, ...object }) => ({ ...object, polygon: JSON.parse(polygon_json) }));
    const objectZones = objects.filter(o => o.zone_role).map(o => ({
      id: 'object-zone-' + o.id, name: o.name, zone_type: o.zone_role, polygon: o.polygon, idle_remind_min: o.idle_remind_min
    }));
    return { house, room, elderly, device, sensors, zones, objects, objectZones, caregivers };
  },

  getHouseSettings(id) {
    const house = this.db.prepare('SELECT * FROM houses WHERE id = ?').get(id);
    if (!house) return null;
    return { house, elderly: this.db.prepare('SELECT * FROM elderly_profiles WHERE id = ?').get(house.elderly_id),
      rooms: this.db.prepare('SELECT * FROM rooms WHERE house_id = ? ORDER BY floor_label, name').all(id) };
  },

  updateHouseSettings(id, name, address, elderlyName) {
    const current = this.getHouseSettings(id);
    if (!current) return null;
    this.db.exec('BEGIN');
    try {
      this.db.prepare('UPDATE houses SET name = ?, address = ? WHERE id = ?').run(name, address, id);
      this.db.prepare('UPDATE elderly_profiles SET full_name = ? WHERE id = ?').run(elderlyName, current.house.elderly_id);
      this.db.exec('COMMIT');
    } catch (err) { this.db.exec('ROLLBACK'); throw err; }
    return this.getHouseSettings(id);
  },

  updateRoomSettings(id, name, floorLabel) {
    return this.db.prepare('UPDATE rooms SET name = ?, floor_label = ? WHERE id = ?').run(name, floorLabel, id).changes > 0;
  },

  getSensors(roomId) {
    return this.db.prepare('SELECT * FROM sensors WHERE room_id = ? ORDER BY sensor_type DESC, id ASC').all(roomId);
  },

  getZones(roomId) {
    const rows = this.db.prepare('SELECT * FROM room_zones WHERE room_id = ? ORDER BY id ASC').all(roomId);
    return rows.map((row) => ({
      ...row,
      polygon: JSON.parse(row.polygon_json)
    }));
  },

  addZone({ roomId, name, zoneType, polygon, maxIdleSec = 20 }) {
    const id = `zone-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(
        'INSERT INTO room_zones (id, room_id, name, zone_type, polygon_json, max_idle_sec) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(id, roomId, name, zoneType, JSON.stringify(polygon), maxIdleSec);
    return this.getZones(roomId);
  },

  deleteZone(roomId, zoneId) {
    this.db.prepare('DELETE FROM room_zones WHERE room_id = ? AND id = ?').run(roomId, zoneId);
    return this.getZones(roomId);
  },

  deleteCustomZones(roomId) {
    this.db
      .prepare(
        "DELETE FROM room_zones WHERE room_id = ? AND id NOT IN ('zone-bed','zone-sofa','zone-bath','zone-exit','zone-fan','zone-r2-sofa','zone-r2-stairs','zone-r2-exit','zone-r2-curtain','zone-r3-bed','zone-r3-bath','zone-r3-kitchen','zone-r3-exit')"
      )
      .run(roomId);
    return this.getZones(roomId);
  },

  /**
   * Persist floorplan dimensions, radar placement and zones.
   */
  saveRoomLayout(roomId, { name, floorLabel, widthM, heightM, backgroundImage, doorStatus, sensors, zones, objects, flipX }) {
    this.db.exec('BEGIN');
    try {
      this.writeRoomLayout(roomId, { name, floorLabel, widthM, heightM, backgroundImage, doorStatus, sensors, zones, flipX });
      if (Array.isArray(objects)) {
        this.db.prepare('DELETE FROM room_objects WHERE room_id = ?').run(roomId);
        const insert = this.db.prepare('INSERT INTO room_objects (id, room_id, name, object_type, zone_role, polygon_json, idle_remind_min) VALUES (?, ?, ?, ?, ?, ?, ?)');
        for (const o of objects) insert.run(o.id || `obj-${crypto.randomUUID()}`, roomId, o.name, o.object_type, o.zone_role || null, JSON.stringify(o.polygon), o.idle_remind_min ?? null);
      }
      this.db.exec('COMMIT');
      return this.getRoomContext(roomId);
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  },

  writeRoomLayout(roomId, { name, floorLabel, widthM, heightM, backgroundImage, doorStatus, sensors, zones, flipX }) {
    if (sensors?.some(s => s.sensor_type && s.sensor_type !== 'RADAR_2D')) throw new Error('Chỉ hỗ trợ radar 2D');
    const current = this.db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId);
    if (!current) throw new Error('Không tìm thấy sơ đồ phòng');

    const primaryRadar = Array.isArray(sensors) ? sensors.find((s) => s.sensor_type === 'RADAR_2D') || sensors[0] : null;
    const mountX = primaryRadar ? Number(primaryRadar.x_m) : current.radar_mount_x;
    const mountY = primaryRadar ? Number(primaryRadar.y_m) : current.radar_mount_y;
    // sensors.angle_deg vẽ hướng quét trên bản đồ (90 = quay vào phòng); rooms.radar_angle_deg là góc xoay tọa độ (0 = quay vào phòng).
    const angleDeg = primaryRadar ? Number(primaryRadar.angle_deg ?? 90) - 90 : current.radar_angle_deg;

    this.db
      .prepare(
        `UPDATE rooms
         SET name = ?, floor_label = ?, width_m = ?, height_m = ?,
             radar_mount_x = ?, radar_mount_y = ?, radar_angle_deg = ?,
             background_image = ?, door_status = ?, radar_flip_x = ?
         WHERE id = ?`
      )
      .run(
        name || current.name,
        floorLabel || current.floor_label,
        Number(widthM) || current.width_m,
        Number(heightM) || current.height_m,
        mountX,
        mountY,
        angleDeg,
        backgroundImage === undefined ? current.background_image : backgroundImage,
        doorStatus || current.door_status,
        flipX === undefined ? current.radar_flip_x : flipX == null ? null : Number(Boolean(flipX)),
        roomId
      );

    if (Array.isArray(sensors)) {
      this.db.prepare('DELETE FROM sensors WHERE room_id = ?').run(roomId);
      const insertSen = this.db.prepare(
        `INSERT INTO sensors (id, room_id, name, sensor_type, x_m, y_m, angle_deg, fov_deg, status, battery_pct, rssi_dbm, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const now = Date.now();
      for (const s of sensors) {
        insertSen.run(
          s.id || `sen-${crypto.randomUUID().slice(0, 8)}`,
          roomId,
          s.name || 'Cảm biến mới',
          'RADAR_2D',
          Math.max(0, Math.min(Number(widthM) || current.width_m, Number(s.x_m) || 0)),
          Math.max(0, Math.min(Number(heightM) || current.height_m, Number(s.y_m) || 0)),
          ((Number(s.angle_deg ?? 90) % 360) + 360) % 360,
          Number(s.fov_deg ?? 110),
          s.status || 'ONLINE',
          Number(s.battery_pct ?? 100),
          Number(s.rssi_dbm ?? -55),
          s.last_seen_at || now
        );
      }
    }

    if (Array.isArray(zones)) {
      this.db.prepare('DELETE FROM room_zones WHERE room_id = ?').run(roomId);
      const insertZone = this.db.prepare(
        'INSERT INTO room_zones (id, room_id, name, zone_type, polygon_json, max_idle_sec, idle_remind_min) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
      for (const z of zones) {
        insertZone.run(
          z.id || `zone-${crypto.randomUUID().slice(0, 8)}`,
          roomId,
          z.name || 'Khu vực',
          z.zone_type || 'WALK_ZONE',
          JSON.stringify(z.polygon || []),
          Number(z.max_idle_sec || 20),
          z.idle_remind_min ?? null
        );
      }
    }

    return this.getRoomContext(roomId);
  },

  updateRoomBackground(roomId, backgroundImage) {
    this.db.prepare('UPDATE rooms SET background_image = ? WHERE id = ?').run(backgroundImage, roomId);
    return this.getRoomContext(roomId);
  },

  /** Xóa phòng cùng mọi thứ thuộc về nó. Không cho xóa khi còn cảnh báo đang mở. */
  deleteRoom(roomId) {
    if (this.getActiveEvent(roomId)) throw new Error('Phòng này còn cảnh báo chưa đóng.');
    this.transaction(() => {
      const devices = this.db.prepare('SELECT device_id FROM devices WHERE room_id = ?').all(roomId).map(d => d.device_id);
      for (const id of devices) { this.db.prepare('DELETE FROM telemetry_logs WHERE device_id = ?').run(id); this.db.prepare('DELETE FROM device_hours WHERE device_id = ?').run(id); }
      this.db.prepare('DELETE FROM alert_deliveries WHERE event_id IN (SELECT id FROM fall_events WHERE room_id = ?)').run(roomId);
      for (const table of ['fall_events', 'devices', 'sensors', 'room_zones', 'room_objects', 'open_suspicions', 'command_logs']) this.db.prepare(`DELETE FROM ${table} WHERE room_id = ?`).run(roomId);
      this.db.prepare('DELETE FROM rooms WHERE id = ?').run(roomId);
    });
  },

  setHomePhone(elderlyId, phone) { this.db.prepare('UPDATE elderly_profiles SET phone = ? WHERE id = ?').run(phone || null, elderlyId); },

  updateHousehold(elderlyId, { sleep_start_hour, sleep_end_hour, idle_remind_min, idle_notify, alert_mode, report_hour }) {
    this.db.prepare(`UPDATE elderly_profiles SET sleep_start_hour = COALESCE(?, sleep_start_hour), sleep_end_hour = COALESCE(?, sleep_end_hour),
      idle_remind_min = ?, idle_notify = ?, alert_mode = ?, report_hour = ? WHERE id = ?`)
      .run(sleep_start_hour ?? null, sleep_end_hour ?? null, idle_remind_min ?? null, Number(Boolean(idle_notify)), alert_mode === 'ALL' ? 'ALL' : 'SEQUENCE', report_hour ?? null, elderlyId);
  }
};
