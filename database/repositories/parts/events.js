const crypto = require('node:crypto');

module.exports = {
  createFallEvent({ roomId, eventType, status, lastX, lastY, zoneName, zoneType, snapshotSvg, triggeredAt, source = null, reason = null, trail = null, evidence = null, fellAt = null, others = 0 }) {
    const id = `evt-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(
        `INSERT INTO fall_events
         (id, room_id, event_type, status, last_x, last_y, zone_name, zone_type, snapshot_svg, triggered_at, source, trigger_reason, trajectory_json, evidence_json, fell_at, others_present)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, roomId, eventType, status, lastX, lastY, zoneName, zoneType, snapshotSvg, triggeredAt, source || 'UNKNOWN', reason, trail ? JSON.stringify(trail) : null, evidence ? JSON.stringify(evidence) : null, fellAt, others);
    return this.getEventById(id);
  },

  getEventById(eventId) {
    return this.db.prepare('SELECT * FROM fall_events WHERE id = ?').get(eventId);
  },

  getActiveEvent(roomId) {
    return this.db
      .prepare(
        `SELECT * FROM fall_events
         WHERE room_id = ? AND status IN ('CONFIRMED_ALERT', 'ACKNOWLEDGED', 'ESCALATED')
         ORDER BY triggered_at DESC LIMIT 1`
      )
      .get(roomId);
  },

  listRecentEvents(roomId, limit = 15) {
    return this.db
      .prepare('SELECT * FROM fall_events WHERE room_id = ? ORDER BY triggered_at DESC LIMIT ?')
      .all(roomId, limit);
  },

  updateEventStatus(eventId, status, { ackAt = null, resolvedAt = null, resolutionNote = null } = {}) {
    const current = this.getEventById(eventId);
    if (!current) return null;
    this.db
      .prepare(
        `UPDATE fall_events
         SET status = ?,
             ack_at = COALESCE(?, ack_at),
             resolved_at = COALESCE(?, resolved_at),
             resolution_note = COALESCE(?, resolution_note)
         WHERE id = ?`
      )
      .run(status, ackAt, resolvedAt, resolutionNote, eventId);
    return this.getEventById(eventId);
  },

  recordDelivery({ eventId, caregiverId, channel, deliveryStatus, messageText, userAction = null, sentAt }) {
    const id = `del-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(
        `INSERT INTO alert_deliveries
         (id, event_id, caregiver_id, channel, delivery_status, message_text, user_action, sent_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, eventId, caregiverId, channel, deliveryStatus, messageText, userAction, sentAt);
    return id;
  },

  finishDelivery(id, result) {
    this.db.prepare('UPDATE alert_deliveries SET delivery_status = ? WHERE id = ?')
      .run(result.mode === 'FREE_ONLY' ? 'SKIPPED_OUTSIDE_48H_FREE_WINDOW' :
        !result.ok ? 'FAILED' : result.mode === 'SIMULATED' ? 'SIMULATED_SENT' : 'PROVIDER_ACCEPTED', id);
  },

  listDeliveriesForEvent(eventId) {
    return this.db
      .prepare(
        `SELECT d.*, c.full_name AS caregiver_name, c.priority_order
         FROM alert_deliveries d
         JOIN caregivers c ON c.id = d.caregiver_id
         WHERE d.event_id = ?
         ORDER BY d.sent_at ASC`
      )
      .all(eventId);
  },

  listOpenEvents() {
    return this.db.prepare("SELECT * FROM fall_events WHERE status IN ('CONFIRMED_ALERT', 'ACKNOWLEDGED', 'ESCALATED') ORDER BY triggered_at DESC").all();
  },
  /** Lịch sử theo ngày, có lọc. before: chỉ lấy các cảnh báo cũ hơn mốc này, để tải thêm khi cuộn. */
  listEvents({ roomIds = null, before = null, result = null, limit = 40 } = {}) {
    const where = [], args = [];
    if (roomIds) { where.push(`room_id IN (${roomIds.map(() => '?').join(',') || 'NULL'})`); args.push(...roomIds); }
    if (before) { where.push('triggered_at < ?'); args.push(before); }
    if (result === 'open') where.push("status <> 'RESOLVED'");
    if (result === 'safe') where.push("status = 'RESOLVED' AND reason_tag = 'ASSISTED_SAFE'");
    if (result === 'false') where.push("status = 'RESOLVED' AND COALESCE(reason_tag, '') <> 'ASSISTED_SAFE'");
    return this.db.prepare(`SELECT * FROM fall_events ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY triggered_at DESC LIMIT ?`).all(...args, limit);
  },
  lastClosedEvent(elderlyId, sinceMs) {
    return this.db.prepare(`SELECT e.* FROM fall_events e JOIN rooms r ON r.id = e.room_id WHERE r.elderly_id = ? AND e.status = 'RESOLVED' AND e.resolved_at >= ? ORDER BY e.resolved_at DESC LIMIT 1`).get(elderlyId, sinceMs);
  },
  setNextStep(eventId, atMs, round = null) {
    this.db.prepare('UPDATE fall_events SET next_step_at = ?, remind_round = COALESCE(?, remind_round) WHERE id = ?').run(atMs, round, eventId);
  },
  saveSuspicion(roomId, data, nowMs) {
    if (data) this.db.prepare('INSERT INTO open_suspicions VALUES (?, ?, ?) ON CONFLICT(room_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at').run(roomId, JSON.stringify(data), nowMs);
    else this.db.prepare('DELETE FROM open_suspicions WHERE room_id = ?').run(roomId);
  },
  takeSuspicions() {
    const rows = this.db.prepare('SELECT * FROM open_suspicions').all(); this.db.exec('DELETE FROM open_suspicions');
    return rows.map(r => ({ roomId: r.room_id, updatedAt: r.updated_at, ...JSON.parse(r.data_json) }));
  }
};
