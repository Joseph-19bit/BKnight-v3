module.exports = {
  listAllDevices() {
    return this.db
      .prepare(
        `SELECT d.*, r.name AS room_name, r.house_id, h.name AS house_name
         FROM devices d
         JOIN rooms r ON r.id = d.room_id
         LEFT JOIN houses h ON h.id = r.house_id
         ORDER BY r.id ASC`
      )
      .all();
  },

  updateDeviceHeartbeat(deviceId, timestampMs, rssiDbm = -54, status = 'ONLINE', batteryPct = null) {
    this.db
      .prepare(
        `UPDATE devices
         SET last_heartbeat_at = ?, rssi_dbm = ?, status = ?, battery_pct = COALESCE(?, battery_pct)
         WHERE device_id = ?`
      )
      .run(timestampMs, rssiDbm, status, batteryPct, deviceId);
    this.db
      .prepare(
        `UPDATE sensors
         SET last_seen_at = ?, status = ?, rssi_dbm = ?
         WHERE room_id = (SELECT room_id FROM devices WHERE device_id = ?)`
      )
      .run(timestampMs, status, rssiDbm, deviceId);
  },

  setDeviceStatus(deviceId, status) {
    this.db.prepare('UPDATE devices SET status = ? WHERE device_id = ?').run(status, deviceId);
    this.db
      .prepare('UPDATE sensors SET status = ? WHERE room_id = (SELECT room_id FROM devices WHERE device_id = ?)')
      .run(status, deviceId);
  },

  setDeviceThreshold(deviceId, offlineThresholdSec) {
    this.db
      .prepare('UPDATE devices SET offline_threshold_sec = ? WHERE device_id = ?')
      .run(Math.max(5, Number(offlineThresholdSec) || 20), deviceId);
  },

  setMaintenanceUntil(deviceId, untilMs) {
    this.db.prepare('UPDATE devices SET maintenance_until = ? WHERE device_id = ?').run(untilMs, deviceId);
  },

  logTelemetry({ deviceId, tsMs, rawX, rawY, roomX, roomY, speedMps, zoneType, fsmState, source = 'UNKNOWN' }) {
    this.db.prepare(`INSERT INTO telemetry_logs
      (device_id, ts_ms, raw_x, raw_y, room_x, room_y, speed_mps, zone_type, fsm_state, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(deviceId, tsMs, rawX, rawY, roomX, roomY, speedMps, zoneType, fsmState, source);
  },

  getRecentTelemetry(deviceId, limit = 20) {
    return this.db
      .prepare('SELECT * FROM telemetry_logs WHERE device_id = ? ORDER BY ts_ms DESC LIMIT ?')
      .all(deviceId, limit)
      .reverse();
  },

  /** Gắn một radar thật vào phòng. Phòng chưa gắn radar thì không bao giờ bị báo "mất kết nối". */
  provisionDevice(deviceId, roomId, on = true) {
    this.db.prepare('DELETE FROM devices WHERE room_id = ? AND device_id <> ? AND provisioned = 0').run(roomId, deviceId);
    this.db.prepare(`INSERT INTO devices (device_id, room_id, status, last_heartbeat_at, provisioned) VALUES (?, ?, 'OFFLINE', 0, ?)
      ON CONFLICT(device_id) DO UPDATE SET room_id = excluded.room_id, provisioned = excluded.provisioned`).run(deviceId, roomId, Number(on));
  },
  getDevice(deviceId) { return this.db.prepare('SELECT * FROM devices WHERE device_id = ?').get(deviceId); },
  removeDevice(deviceId) { this.db.prepare("UPDATE devices SET provisioned = 0, status = 'OFFLINE' WHERE device_id = ?").run(deviceId); },
  setDeviceHealth(deviceId, health) {
    this.db.prepare('UPDATE devices SET health_json = ?, firmware_version = COALESCE(?, firmware_version) WHERE device_id = ?').run(JSON.stringify(health), health.fw || null, deviceId);
  },
  setPause(deviceId, untilMs, nowMs = Date.now()) {
    this.db.prepare('UPDATE devices SET maintenance_until = ?, pause_started_at = CASE WHEN ? IS NULL THEN NULL WHEN maintenance_until > ? THEN COALESCE(pause_started_at, ?) ELSE ? END, pause_reminded_at = NULL WHERE device_id = ?')
      .run(untilMs, untilMs, nowMs, nowMs, nowMs, deviceId);
  },
  /** Cộng dồn số giây radar nhìn được trong mỗi giờ. */
  addCoverage(deviceId, hourMs, frames, seconds) {
    this.db.prepare(`INSERT INTO device_hours (device_id, hour_ms, frames, seconds_ok) VALUES (?, ?, ?, ?)
      ON CONFLICT(device_id, hour_ms) DO UPDATE SET frames = frames + excluded.frames, seconds_ok = MIN(3600, seconds_ok + excluded.seconds_ok)`).run(deviceId, hourMs, frames, seconds);
  },
  coverage(deviceId, fromMs, toMs) {
    return this.db.prepare('SELECT COALESCE(SUM(seconds_ok), 0) AS s FROM device_hours WHERE device_id = ? AND hour_ms >= ? AND hour_ms < ?').get(deviceId, fromMs, toMs).s;
  }
};
