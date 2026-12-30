const fs = require('node:fs');
const path = require('node:path');
const { LOCAL_DIR, writeJson, readJson } = require('../config/secrets');

/**
 * Sổ thiết bị: .local/devices.json, mỗi dòng một ESP32 cùng khóa của nó. Khóa không nằm trong cơ sở dữ liệu
 * để tệp xuất dữ liệu và bản sao lưu không bao giờ chứa khóa.
 */
class DeviceRegistry {
  constructor(dir = LOCAL_DIR) { this.file = path.join(dir, 'devices.json'); this.legacy = path.join(dir, 'radar-link.json'); this.devices = this.load(); }

  load() {
    if (fs.existsSync(this.file)) return readJson(this.file).devices || [];
    // Bản 2.1 chỉ có một thiết bị trong radar-link.json. Đọc sang, giữ nguyên tệp cũ để còn quay lại được.
    const old = readJson(this.legacy, null);
    if (!old?.deviceIp || !old.token) return [];
    return [{ id: 'radar-room-01', name: 'Radar 1', host: old.deviceIp, port: old.devicePort || 3443, token: old.token, roomId: null }];
  }
  /** Khóa do NAP-ESP32.bat tạo ra trên chính máy này. Có rồi thì người dùng không phải nhập. */
  localToken() { const t = readJson(this.legacy, {}).token; return /^[0-9a-f]{64}$/i.test(t || '') ? t.toLowerCase() : null; }
  save() { writeJson(this.file, { version: 1, devices: this.devices }); }
  list() { return this.devices; }
  get(id) { return this.devices.find(d => d.id === id) || null; }
  put(device) { this.devices = [...this.devices.filter(d => d.id !== device.id && d.roomId !== device.roomId), device]; this.save(); }
  update(id, fields) { this.devices = this.devices.map(d => (d.id === id ? { ...d, ...fields } : d)); this.save(); }
  remove(id) { this.devices = this.devices.filter(d => d.id !== id); this.save(); }
  static shown(d) { return { id: d.id, name: d.name, host: d.host, port: d.port, room_id: d.roomId }; }
}
module.exports = { DeviceRegistry };
