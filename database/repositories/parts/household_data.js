const crypto = require('node:crypto');

const TABLES = { // bảng → câu chọn theo nhà
  elderly_profiles: 'SELECT * FROM elderly_profiles WHERE id = :elderly', houses: 'SELECT * FROM houses WHERE id = :house', rooms: 'SELECT * FROM rooms WHERE house_id = :house',
  sensors: 'SELECT * FROM sensors WHERE room_id IN (SELECT id FROM rooms WHERE house_id = :house)', room_zones: 'SELECT * FROM room_zones WHERE room_id IN (SELECT id FROM rooms WHERE house_id = :house)',
  room_objects: 'SELECT * FROM room_objects WHERE room_id IN (SELECT id FROM rooms WHERE house_id = :house)', devices: 'SELECT * FROM devices WHERE room_id IN (SELECT id FROM rooms WHERE house_id = :house)',
  caregivers: 'SELECT * FROM caregivers WHERE elderly_id = :elderly', fall_events: 'SELECT * FROM fall_events WHERE room_id IN (SELECT id FROM rooms WHERE house_id = :house)',
  alert_deliveries: 'SELECT * FROM alert_deliveries WHERE event_id IN (SELECT id FROM fall_events WHERE room_id IN (SELECT id FROM rooms WHERE house_id = :house))'
};
const FORMAT = 'bknight-household';

/** Xuất, nhập, xóa toàn bộ dữ liệu của một gia đình. Không bao giờ gồm token, khóa thiết bị hay mã PIN. */
module.exports = {
  exportHousehold(houseId) {
    const house = this.db.prepare('SELECT * FROM houses WHERE id = ?').get(houseId);
    if (!house) return null;
    const args = { house: houseId, elderly: house.elderly_id }, tables = {};
    for (const [name, sql] of Object.entries(TABLES)) {
      const used = Object.fromEntries(Object.entries(args).filter(([k]) => sql.includes(':' + k)));
      tables[name] = this.db.prepare(sql).all(used);
    }
    for (const c of tables.caregivers) c.zalo_bot_chat_id = null; // định danh Zalo không đi theo tệp
    for (const r of tables.rooms) r.background_image = null;
    return { format: FORMAT, version: 1, exported_at: Date.now(), tables };
  },

  /** Luôn nhập thành một nhà MỚI với mã mới, không ghi đè nhà đang có. */
  importHousehold(data) {
    if (data?.format !== FORMAT || data.version !== 1 || !data.tables) throw new Error('Đây không phải tệp dữ liệu BKnight.');
    const ids = new Map(), fresh = old => { if (old == null) return null; if (!ids.has(old)) ids.set(old, String(old).split('-')[0].slice(0, 12) + '-' + crypto.randomUUID().slice(0, 8)); return ids.get(old); };
    const LINKS = ['id', 'house_id', 'elderly_id', 'room_id', 'event_id', 'caregiver_id', 'responder_id', 'device_id', 'closed_by'];
    let houseId;
    this.transaction(() => {
      for (const name of Object.keys(TABLES)) {
        const rows = data.tables[name]; if (!Array.isArray(rows)) throw new Error('Tệp thiếu phần ' + name + '.');
        if (rows.length > 20000) throw new Error('Tệp quá lớn.');
        const columns = this.db.prepare(`PRAGMA table_info(${name})`).all().map(c => c.name);
        for (const row of rows) {
          const keep = columns.filter(c => Object.hasOwn(row, c)), values = keep.map(c => LINKS.includes(c) ? fresh(row[c]) : row[c]);
          if (values.some(v => v !== null && !['string', 'number'].includes(typeof v))) throw new Error('Tệp có dữ liệu lạ ở phần ' + name + '.');
          this.db.prepare(`INSERT INTO ${name} (${keep.join(', ')}) VALUES (${keep.map(() => '?').join(', ')})`).run(...values);
          if (name === 'houses') houseId = fresh(row.id);
        }
      }
      // Nhà vừa nhập chưa gắn radar nào; cảnh báo dở dang ở máy cũ không được sống lại ở máy này.
      this.db.prepare("UPDATE devices SET provisioned = 0, status = 'OFFLINE' WHERE room_id IN (SELECT id FROM rooms WHERE house_id = ?)").run(houseId);
      this.db.prepare("UPDATE fall_events SET status = 'RESOLVED', resolution_note = COALESCE(resolution_note, 'IMPORTED') WHERE status <> 'RESOLVED' AND room_id IN (SELECT id FROM rooms WHERE house_id = ?)").run(houseId);
    });
    if (!houseId) throw new Error('Tệp không có thông tin nhà.');
    return houseId;
  },

  deleteHousehold(houseId) {
    const house = this.db.prepare('SELECT * FROM houses WHERE id = ?').get(houseId);
    if (!house) return false;
    for (const room of this.db.prepare('SELECT id FROM rooms WHERE house_id = ?').all(houseId)) this.deleteRoom(room.id);
    this.transaction(() => {
      const uids = this.getCaregivers(house.elderly_id);
      for (const c of uids) { this.db.prepare('DELETE FROM chat_messages WHERE recipient_id IN (?, ?)').run(c.zalo_user_id || c.id, c.id); this.db.prepare('DELETE FROM outbox WHERE caregiver_id = ?').run(c.id); this.db.prepare('UPDATE users SET caregiver_id = NULL WHERE caregiver_id = ?').run(c.id); }
      this.db.prepare("DELETE FROM chat_messages WHERE sender_role = 'USER'").run();
      this.db.prepare('DELETE FROM alert_deliveries WHERE caregiver_id IN (SELECT id FROM caregivers WHERE elderly_id = ?)').run(house.elderly_id);
      this.db.prepare('DELETE FROM caregivers WHERE elderly_id = ?').run(house.elderly_id);
      this.db.prepare('DELETE FROM houses WHERE id = ?').run(houseId);
      this.db.prepare('DELETE FROM elderly_profiles WHERE id = ? AND NOT EXISTS (SELECT 1 FROM houses WHERE elderly_id = elderly_profiles.id)').run(house.elderly_id);
    });
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    return true;
  }
};
