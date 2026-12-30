/** Hàng đợi tin gửi ra ngoài. dedupe_key là duy nhất nên cùng một tin không bao giờ vào hàng hai lần. */
module.exports = {
  enqueue({ dedupeKey, eventId = null, deliveryId = null, caregiverId, channel, kind, payload, nowMs = Date.now() }) {
    const info = this.db.prepare(`INSERT OR IGNORE INTO outbox (dedupe_key, event_id, delivery_id, caregiver_id, channel, kind, payload_json, next_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(dedupeKey, eventId, deliveryId, caregiverId, channel, kind, JSON.stringify(payload), nowMs, nowMs);
    return info.changes ? Number(info.lastInsertRowid) : null;
  },
  dueMessages(nowMs, limit = 20) {
    return this.db.prepare("SELECT * FROM outbox WHERE status = 'QUEUED' AND next_at <= ? ORDER BY kind = 'ALERT' DESC, id LIMIT ?").all(nowMs, limit).map(r => ({ ...r, payload: JSON.parse(r.payload_json) }));
  },
  /** Giữ chỗ trước khi gửi. Trả về false nếu có nơi khác đã lấy tin này. */
  claimMessage(id) { return this.db.prepare("UPDATE outbox SET status = 'SENDING', attempts = attempts + 1 WHERE id = ? AND status = 'QUEUED'").run(id).changes > 0; },
  finishMessage(id, status, { nextAt = null, error = null, sentAt = null } = {}) {
    this.db.prepare('UPDATE outbox SET status = ?, next_at = COALESCE(?, next_at), last_error = ?, sent_at = ? WHERE id = ?').run(status, nextAt, error, sentAt, id);
  },
  /**
   * Máy tắt đúng lúc đang gửi thì không biết tin đã đi chưa. Cảnh báo: gửi lại, thà trùng một tin còn hơn mất.
   * Tin thông tin thường: bỏ qua.
   */
  recoverMessages() {
    this.db.prepare("UPDATE outbox SET status = CASE WHEN kind = 'ALERT' THEN 'QUEUED' ELSE 'UNKNOWN' END WHERE status = 'SENDING'").run();
  },
  cancelMessages(eventId) {
    const rows = this.db.prepare("SELECT delivery_id FROM outbox WHERE event_id = ? AND kind = 'ALERT' AND status = 'QUEUED'").all(eventId);
    this.db.prepare("UPDATE outbox SET status = 'CANCELLED' WHERE event_id = ? AND kind = 'ALERT' AND status = 'QUEUED'").run(eventId);
    for (const r of rows) this.db.prepare("UPDATE alert_deliveries SET delivery_status = 'CANCELLED' WHERE id = ? AND delivery_status = 'PENDING'").run(r.delivery_id);
  },
  outboxSummary() {
    const q = this.db.prepare("SELECT COUNT(*) AS n, MIN(created_at) AS oldest FROM outbox WHERE status IN ('QUEUED', 'SENDING')").get();
    const last = this.db.prepare("SELECT last_error FROM outbox WHERE last_error IS NOT NULL AND status IN ('QUEUED', 'FAILED') AND created_at > ? ORDER BY id DESC LIMIT 1").get(Date.now() - 86400000);
    return { waiting: q.n, oldest: q.oldest, lastError: last?.last_error || null };
  }
};
