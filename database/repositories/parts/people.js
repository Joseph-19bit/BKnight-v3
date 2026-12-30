const crypto = require('node:crypto');

module.exports = {
  getCaregivers(elderlyId = 'elderly-01') {
    return this.db
      .prepare('SELECT * FROM caregivers WHERE elderly_id = ? ORDER BY priority_order ASC, id ASC')
      .all(elderlyId);
  },

  createCaregiver({ elderlyId, fullName, phoneE164, channel = 'ZALO', zaloUserId, priorityOrder, waitSeconds = 60, dutyDays = null, dutyFrom = null, dutyTo = null }) {
    const id = `cg-${crypto.randomUUID().slice(0, 8)}`;
    const existing = this.getCaregivers(elderlyId);
    const nextPriority = priorityOrder ? Number(priorityOrder) : existing.length + 1;
    const zUid = zaloUserId || '';
    this.db
      .prepare(
        `INSERT INTO caregivers (id, elderly_id, full_name, phone_e164, channel, zalo_user_id, priority_order, wait_seconds, last_zalo_interaction_at, duty_days, duty_from, duty_to)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, elderlyId, fullName, phoneE164, channel, zUid, nextPriority, Number(waitSeconds) || 60, 0, dutyDays, dutyFrom, dutyTo);
    this.normalizeCaregiverPriorities(elderlyId);
    return this.getCaregivers(elderlyId);
  },

  updateCaregiver(id, { fullName, phoneE164, channel, zaloUserId, priorityOrder, waitSeconds, dutyDays, dutyFrom, dutyTo }) {
    const current = this.db.prepare('SELECT * FROM caregivers WHERE id = ?').get(id);
    if (!current) throw new Error('Không tìm thấy người thân');
    this.db
      .prepare(
        `UPDATE caregivers
         SET full_name = ?, phone_e164 = ?, channel = ?, zalo_user_id = ?, priority_order = ?, wait_seconds = ?,
             duty_days = ?, duty_from = ?, duty_to = ?
         WHERE id = ?`
      )
      .run(
        fullName ?? current.full_name,
        phoneE164 ?? current.phone_e164,
        channel ?? current.channel,
        zaloUserId ?? current.zalo_user_id,
        priorityOrder !== undefined ? Number(priorityOrder) : current.priority_order,
        waitSeconds !== undefined ? Number(waitSeconds) : current.wait_seconds,
        dutyDays === undefined ? current.duty_days : dutyDays,
        dutyFrom === undefined ? current.duty_from : dutyFrom,
        dutyTo === undefined ? current.duty_to : dutyTo,
        id
      );
    this.normalizeCaregiverPriorities(current.elderly_id);
    return this.getCaregivers(current.elderly_id);
  },

  deleteCaregiver(id) {
    const current = this.db.prepare('SELECT * FROM caregivers WHERE id = ?').get(id);
    if (!current) throw new Error('Không tìm thấy người thân');
    this.db.prepare('DELETE FROM alert_deliveries WHERE caregiver_id = ?').run(id);
    this.db.prepare('DELETE FROM outbox WHERE caregiver_id = ?').run(id);
    this.db.prepare('UPDATE users SET caregiver_id = NULL WHERE caregiver_id = ?').run(id);
    this.db.prepare('DELETE FROM caregivers WHERE id = ?').run(id);
    this.normalizeCaregiverPriorities(current.elderly_id);
    return this.getCaregivers(current.elderly_id);
  },

  reorderCaregivers(elderlyId, orderedIds) {
    const updateStmt = this.db.prepare('UPDATE caregivers SET priority_order = ? WHERE id = ? AND elderly_id = ?');
    orderedIds.forEach((id, idx) => {
      updateStmt.run(idx + 1, id, elderlyId);
    });
    return this.getCaregivers(elderlyId);
  },

  normalizeCaregiverPriorities(elderlyId) {
    const list = this.db
      .prepare('SELECT id FROM caregivers WHERE elderly_id = ? ORDER BY priority_order ASC, id ASC')
      .all(elderlyId);
    const stmt = this.db.prepare('UPDATE caregivers SET priority_order = ? WHERE id = ?');
    list.forEach((row, index) => stmt.run(index + 1, row.id));
  },

  updateCaregiverInteraction(zaloUserId, timestampMs) {
    this.db
      .prepare('UPDATE caregivers SET last_zalo_interaction_at = ? WHERE zalo_user_id = ?')
      .run(timestampMs, zaloUserId);
  },
};
