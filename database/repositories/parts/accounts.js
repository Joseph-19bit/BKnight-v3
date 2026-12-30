const crypto = require('node:crypto');

/** Người dùng và phiên đăng nhập. Mã PIN chỉ lưu dạng băm; mã phiên cũng chỉ lưu dạng băm. */
module.exports = {
  getSetting(key, fallback = null) { return this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? fallback; },
  setSetting(key, value) { this.db.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value)); },

  listUsers() { return this.db.prepare('SELECT id, name, role, caregiver_id, created_at FROM users ORDER BY created_at').all(); },
  usersWithHash() { return this.db.prepare('SELECT * FROM users').all(); },
  countAdmins() { return this.db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'ADMIN'").get().n; },
  createUser({ name, role, pinHash, caregiverId = null }) {
    const id = 'usr-' + crypto.randomUUID().slice(0, 8);
    this.db.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?, ?)').run(id, name, role, pinHash, caregiverId, Date.now());
    return id;
  },
  setUserPin(id, pinHash) { this.db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(pinHash, id); this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id); },
  deleteUser(id) { this.db.prepare('DELETE FROM users WHERE id = ?').run(id); },

  saveSession({ idHash, userId, csrf, label, nowMs, expiresAt }) { this.db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?)').run(idHash, userId, csrf, label, nowMs, nowMs, expiresAt); },
  findSession(idHash, nowMs) {
    return this.db.prepare('SELECT s.*, u.name, u.role, u.caregiver_id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ? AND s.expires_at > ?').get(idHash, nowMs);
  },
  touchSession(idHash, nowMs) { this.db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id_hash = ?').run(nowMs, idHash); },
  listSessions() { return this.db.prepare('SELECT s.id_hash, s.device_label, s.created_at, s.last_seen_at, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id ORDER BY s.last_seen_at DESC').all(); },
  deleteSession(idHash) { return this.db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(idHash).changes > 0; },
  deleteOtherSessions(idHash) { this.db.prepare('DELETE FROM sessions WHERE id_hash <> ?').run(idHash || ''); }
};
