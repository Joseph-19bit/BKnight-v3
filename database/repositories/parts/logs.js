const crypto = require('node:crypto');

module.exports = {
  addChatMessage({ senderRole, recipientId, text, buttons = null, snapshotSvg = null, channelType = 'OA_CS', eventId = null, createdAt = Date.now() }) {
    const id = `msg-${crypto.randomUUID().slice(0, 8)}`;
    const buttonsJson = buttons ? JSON.stringify(buttons) : null;
    this.db
      .prepare(
        `INSERT INTO chat_messages
         (id, sender_role, recipient_id, text, buttons_json, snapshot_svg, channel_type, event_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, senderRole, recipientId, text, buttonsJson, snapshotSvg, channelType, eventId, createdAt);
    return {
      id,
      sender_role: senderRole,
      recipient_id: recipientId,
      text,
      buttons: buttons || [],
      snapshot_svg: snapshotSvg,
      channel_type: channelType,
      event_id: eventId,
      created_at: createdAt
    };
  },

  listChatMessages(limit = 50) {
    const rows = this.db
      .prepare('SELECT * FROM chat_messages ORDER BY created_at DESC LIMIT ?')
      .all(limit)
      .reverse();
    return rows.map((row) => ({
      ...row,
      buttons: row.buttons_json ? JSON.parse(row.buttons_json) : []
    }));
  },

  addCommandLog({ roomId = null, category, commandType, actor = 'SYSTEM', summary, status = 'SUCCESS', details = null, createdAt = Date.now() }) {
    const detailsJson = details ? JSON.stringify(details) : null;
    const info = this.db
      .prepare(
        `INSERT INTO command_logs (created_at, room_id, category, command_type, actor, summary, status, details_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(createdAt, roomId, category, commandType, actor, summary, status, detailsJson);
    return {
      id: Number(info.lastInsertRowid),
      created_at: createdAt,
      room_id: roomId,
      category,
      command_type: commandType,
      actor,
      summary,
      status,
      details
    };
  },

  listCommandLogs({ category = null, limit = 100 } = {}) {
    const rows = category && category !== 'ALL'
      ? this.db
          .prepare('SELECT * FROM command_logs WHERE category = ? ORDER BY created_at DESC, id DESC LIMIT ?')
          .all(category, limit)
      : this.db
          .prepare('SELECT * FROM command_logs ORDER BY created_at DESC, id DESC LIMIT ?')
          .all(limit);
    return rows.reverse().map((r) => ({
      ...r,
      details: r.details_json ? JSON.parse(r.details_json) : null
    }));
  },

  /** Dọn dữ liệu cũ. Tọa độ sinh hoạt là dữ liệu nhạy cảm nên chỉ giữ 7 ngày, nhật ký 90 ngày. Lịch sử cảnh báo giữ tới khi gia đình xóa. */
  prune(nowMs = Date.now()) {
    const day = 86400000;
    this.db.prepare('DELETE FROM telemetry_logs WHERE ts_ms < ?').run(nowMs - 7 * day);
    this.db.prepare('DELETE FROM command_logs WHERE created_at < ? OR id <= (SELECT MAX(id) FROM command_logs) - 20000').run(nowMs - 90 * day);
    this.db.prepare('DELETE FROM chat_messages WHERE created_at < ?').run(nowMs - 90 * day);
    this.db.prepare('DELETE FROM webhook_events WHERE received_at < ?').run(nowMs - 7 * day);
    this.db.prepare('DELETE FROM device_hours WHERE hour_ms < ?').run(nowMs - 40 * day);
    this.db.prepare("DELETE FROM outbox WHERE status NOT IN ('QUEUED', 'SENDING') AND created_at < ?").run(nowMs - 30 * day);
    this.db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(nowMs);
  }
};
