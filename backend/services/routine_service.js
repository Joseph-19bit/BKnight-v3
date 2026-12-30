const { messages, clock, lower } = require('../channels/family_messages');
const log = require('./logger');

const HOUR = 3600000;
const dayKey = date => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;

/** Việc làm đều đặn: bản tin sáng, nhắc khi tạm dừng quá lâu, nhắn hỏi thăm khi ở yên quá lâu, dọn dữ liệu, sao lưu. */
class RoutineService {
  constructor({ repo, family, pipeline, hardwareMode, backup = null }) { Object.assign(this, { repo, family, pipeline, hardwareMode, backup }); this.idleTold = new Map(); }
  start() { this.timer = setInterval(() => this.tick(), 20000); this.timer.unref(); this.tick(); }
  stop() { clearInterval(this.timer); }

  tick(nowMs = Date.now()) {
    for (const [name, work] of [['bản tin sáng', () => this.reports(nowMs)], ['nhắc tạm dừng', () => this.pauses(nowMs)], ['nhắc hỏi thăm', () => this.idleNotes(nowMs)], ['dọn dữ liệu', () => this.housekeeping(nowMs)]]) {
      try { work(); } catch (err) { log.error(`Lỗi khi ${name}:`, err.message); }
    }
  }

  reports(nowMs) {
    const now = new Date(nowMs), today = dayKey(now);
    for (const elderly of this.repo.db.prepare('SELECT * FROM elderly_profiles WHERE report_hour IS NOT NULL').all()) {
      // Mở máy trễ thì vẫn gửi, nhưng quá 3 tiếng thì thôi: không ai cần bản tin sáng vào buổi chiều.
      if (elderly.report_last_day === today || now.getHours() < elderly.report_hour || now.getHours() >= elderly.report_hour + 3) continue;
      this.repo.db.prepare('UPDATE elderly_profiles SET report_last_day = ? WHERE id = ?').run(today, elderly.id);
      const caregivers = this.family.callOrder(this.repo.getCaregivers(elderly.id), nowMs).slice(0, 1), report = this.nightReport(elderly, nowMs);
      if (caregivers.length && report) void this.family.sendInfo({ caregivers, simulated: !this.hardwareMode, kind: 'REPORT', text: messages.report({ elderly, ...report }), nowMs, dedupe: `report:${elderly.id}:${today}` });
    }
  }
  /** Đêm qua tính từ giờ đi ngủ hôm trước tới giờ dậy hôm nay. Chỉ nói "bình thường" khi radar nhìn được gần như cả đêm. */
  nightReport(elderly, nowMs) {
    const end = new Date(nowMs); end.setHours(elderly.sleep_end_hour, 0, 0, 0);
    if (end.getTime() > nowMs) end.setTime(Math.floor(nowMs / HOUR) * HOUR);
    const start = new Date(end); start.setHours(elderly.sleep_start_hour, 0, 0, 0); if (start >= end) start.setDate(start.getDate() - 1);
    const rooms = this.repo.db.prepare('SELECT r.*, d.device_id, d.provisioned FROM rooms r JOIN devices d ON d.room_id = r.id WHERE r.elderly_id = ?').all(elderly.id).filter(r => r.provisioned || !this.hardwareMode);
    if (!rooms.length) return null;
    const total = (end - start) / 1000; let ok = true;
    const lines = rooms.map(r => {
      const share = this.hardwareMode ? this.repo.coverage(r.device_id, Math.floor(start.getTime() / HOUR) * HOUR, end.getTime()) / total : 1, missing = Math.round(total * (1 - share) / 60);
      if (share < 0.95) ok = false;
      return share >= 0.95 ? `${r.name}: theo dõi liên tục từ ${clock(start)} đến ${clock(end)}.` : `${r.name}: có khoảng ${missing} phút không theo dõi được. Hãy kiểm tra nguồn điện và Wi-Fi của radar.`;
    });
    const events = this.repo.listEvents({ roomIds: rooms.map(r => r.id), limit: 50 }).filter(e => e.triggered_at >= start.getTime() && e.resolution_note !== 'DEMO_RESET');
    lines.push(events.length ? `Có ${events.length} cảnh báo trong đêm.` : 'Không có cảnh báo nào.');
    return { lines, ok };
  }

  pauses(nowMs) {
    for (const d of this.repo.listAllDevices()) {
      if (!(d.maintenance_until > nowMs) || !d.pause_started_at || nowMs - Math.max(d.pause_started_at, d.pause_reminded_at || 0) < HOUR) continue;
      this.repo.db.prepare('UPDATE devices SET pause_reminded_at = ? WHERE device_id = ?').run(nowMs, d.device_id);
      const ctx = this.repo.getRoomContext(d.room_id), to = this.family.callOrder(ctx.caregivers, nowMs).slice(0, 1);
      void this.family.sendInfo({ caregivers: to, simulated: !this.hardwareMode, kind: 'PAUSE_LONG', nowMs, text: messages.pauseLong({ room: ctx.room, sinceMs: d.pause_started_at, untilMs: d.maintenance_until }) });
    }
  }

  /** Mức nhẹ, chỉ nhắn khi gia đình đã bật "Nhắn hỏi thăm khi ở yên quá lâu". Mỗi lần ở yên chỉ nhắn một lần. */
  idleNotes(nowMs) {
    for (const m of this.pipeline.monitors.values()) {
      const a = m.fsm.attention, ctx = m.context();
      if (!a || !['LONG_STILL', 'SOFT_STOP', 'NOT_SEEN'].includes(a.kind)) { this.idleTold.delete(m.roomId); continue; }
      if (!ctx?.elderly?.idle_notify || this.idleTold.get(m.roomId) === a.kind || !ctx.caregivers.length) continue;
      this.idleTold.set(m.roomId, a.kind);
      void this.family.sendInfo({ caregivers: this.family.callOrder(ctx.caregivers, nowMs).slice(0, 1), simulated: m.simulated || !this.hardwareMode, kind: 'IDLE', nowMs, text: messages.idle({ elderly: ctx.elderly, room: ctx.room, text: lower(a.text).replace(/^./, c => c.toLocaleUpperCase('vi')) }) });
    }
  }

  housekeeping(nowMs) {
    if (nowMs - (this.cleanedAt || 0) >= HOUR || nowMs < this.cleanedAt) { this.cleanedAt = nowMs; this.repo.prune(nowMs); }
    const today = dayKey(new Date(nowMs));
    if (this.backup && this.repo.getSetting('last_backup') !== today) { this.repo.setSetting('last_backup', today); this.backup(); }
  }
}
module.exports = { RoutineService };
