const { FamilyNotifier } = require('./family_notifier');
const { messages } = require('../channels/family_messages');
const { THRESHOLDS } = require('../config/constants');
const { monoNow } = require('../config/clock');

const MAX_FAST_ROUNDS = 5, MAX_ROUNDS = 17; // 5 lần cách nhau 2 phút, rồi mỗi 15 phút một lần trong khoảng 3 giờ
const OPEN = ['CONFIRMED_ALERT', 'ESCALATED'];

/**
 * Báo người kế tiếp khi chưa ai nhận, và canh thiết bị mất kết nối.
 * Bước kế tiếp được ghi vào cơ sở dữ liệu (fall_events.next_step_at) chứ không nằm trong RAM,
 * nên tắt máy, máy ngủ hay khởi động lại thì vẫn đi tiếp đúng chỗ.
 */
class EscalationService {
  constructor({ repo, fsm = null, fsmFor = null, dispatcher, family, getSla, getLiveState, broadcast, getMonitor = () => null }) {
    Object.assign(this, { repo, dispatcher, getSla, getLiveState, broadcast, getMonitor });
    this.fsmFor = fsmFor || (() => fsm);
    this.family = family || new FamilyNotifier({ repo, dispatcher, broadcast });
    this.family.onUndeliverable = (event, caregiver) => this.skipAhead(event, caregiver);
    this.offlineNotified = new Set(); this.interval = null; this.hardwareMode = false;
    this.clockDrift = Date.now() - monoNow(); this.lastTickMono = monoNow(); this.graceUntil = 0;
  }

  /* ---------------- Vòng lặp ---------------- */
  startHeartbeatMonitor() {
    if (this.interval) return;
    this.interval = setInterval(() => { try { this.tick(); } catch (err) { require('./logger').error('Vòng canh:', err.message); } }, 1000);
    this.interval.unref();
  }
  stop() { clearInterval(this.interval); this.interval = null; }

  tick(nowMs = Date.now()) {
    nowMs = this.followClock(nowMs);
    this.checkArrivals(nowMs);
    this.runDueSteps(nowMs);
    if (++this.ticks % 2 !== 0) this.checkDeviceHealth(nowMs);
  }
  ticks = 0;

  /** Đồng hồ treo tường bị chỉnh thì dời các mốc hẹn theo. Máy vừa ngủ dậy thì cho radar 30 giây để nối lại. */
  followClock(nowMs) {
    const mono = monoNow(), drift = Date.now() - mono, moved = drift - this.clockDrift, idle = mono - this.lastTickMono;
    this.lastTickMono = mono;
    if (Math.abs(moved) > 2000) {
      this.clockDrift = drift;
      // Nhảy tới có thể là máy vừa ngủ dậy: khi đó thời gian thật đã trôi qua, không dời. Chỉ dời khi đồng hồ lùi hoặc nhảy mà không ngủ.
      if (moved < 0 || idle < 10000) this.repo.db.prepare("UPDATE fall_events SET next_step_at = next_step_at + ?, arrival_deadline = arrival_deadline + ? WHERE status <> 'RESOLVED'").run(moved, moved);
      if (moved < 0) this.repo.db.prepare("UPDATE outbox SET next_at = ? WHERE status = 'QUEUED' AND next_at > ?").run(nowMs, nowMs + 120000);
    }
    const slept = Math.max(idle, moved > 0 ? moved : 0);
    if (slept > 60000 && this.interval && idle > 5000) {
      this.graceUntil = mono + 30000;
      if (this.hardwareMode && slept > 300000) this.onHostSlept?.(nowMs - slept, nowMs);
    }
    return nowMs;
  }

  /* ---------------- Báo lần lượt ---------------- */
  /** Cảnh báo vừa sinh ra: báo người đầu tiên (hoặc tất cả, nếu gia đình chọn vậy) rồi hẹn bước kế tiếp. */
  begin(event, ctx, { others = 0, nowMs = Date.now() } = {}) {
    const simulated = event.source !== 'RADAR', order = this.family.callOrder(ctx.caregivers, nowMs, simulated);
    const first = ctx.elderly?.alert_mode === 'ALL' ? order : order.slice(0, 1);
    for (const caregiver of first) void this.family.sendAlert({ ctx, caregiver, event, simulated, others, nowMs });
    // Chưa bật gửi thật thì không có ai được báo, nên cũng không giả vờ chuyển tiếp.
    if (simulated || this.family.liveAlerts) this.scheduleEscalation(event, ctx, null, nowMs);
  }
  /** Người chưa nối Zalo thì không có gì để chờ. */
  waitFor(caregiver, event = null) { if (event?.source === 'RADAR' && caregiver && !this.family.reachable(caregiver)) return 0; const s = this.getSla(); return Math.min(s.maxWaitMs ?? 900000, Math.max(s.minWaitMs ?? 30000, (caregiver?.wait_seconds || 60) * 1000)); }

  scheduleEscalation(event, ctx, _snapshot = null, nowMs = Date.now()) {
    const told = new Set(this.repo.listDeliveriesForEvent(event.id).map(d => d.caregiver_id));
    const last = this.family.callOrder(ctx.caregivers, nowMs, event.source !== 'RADAR').filter(c => told.has(c.id)).at(-1) || ctx.caregivers[0];
    this.repo.setNextStep(event.id, nowMs + this.waitFor(last, event));
  }
  cancelEscalation(eventId) { this.repo.setNextStep(eventId, null); this.repo.cancelMessages(eventId); }

  runDueSteps(nowMs = Date.now()) {
    const due = this.repo.db.prepare("SELECT * FROM fall_events WHERE status IN ('CONFIRMED_ALERT', 'ESCALATED') AND next_step_at <= ?").all(nowMs);
    for (const event of due) this.nextStep(event, nowMs);
  }
  nextStep(event, nowMs) {
    const ctx = this.repo.getRoomContext(event.room_id); if (!ctx) return;
    const told = new Set(this.repo.listDeliveriesForEvent(event.id).map(d => d.caregiver_id));
    const next = this.family.callOrder(ctx.caregivers, nowMs, event.source !== 'RADAR').find(c => !told.has(c.id));
    if (next) { this.escalateToCaregiver(event, ctx, next, null, nowMs); this.repo.setNextStep(event.id, nowMs + this.waitFor(next, event)); } else this.remindAll(event, ctx, nowMs);
  }
  /** Gửi mãi không được cho người này: không ngồi đợi hết giờ, báo luôn người sau. */
  skipAhead(event, caregiver) {
    if (!OPEN.includes(event.status) || !event.next_step_at) return;
    const told = this.repo.listDeliveriesForEvent(event.id), last = told.at(-1);
    if (last?.caregiver_id === caregiver?.id && event.next_step_at > Date.now() + 1000) this.repo.setNextStep(event.id, Date.now());
  }

  escalateToCaregiver(event, ctx, caregiver, _snapshot = null, nowMs = Date.now()) {
    const told = this.repo.listDeliveriesForEvent(event.id), previous = ctx.caregivers.find(c => c.id === told.at(-1)?.caregiver_id) || null;
    this.repo.updateEventStatus(event.id, 'ESCALATED');
    this.fsmFor(event.room_id)?.markEscalated(event.id, monoNow(), `Chưa ai nhận, đã báo tiếp ${caregiver.full_name}`);
    void this.family.sendAlert({ ctx, caregiver, event, escalation: true, previous, simulated: event.source !== 'RADAR', nowMs });
    this.broadcast('log', this.repo.addCommandLog({ roomId: ctx.room.id, category: 'NOTIFIER', commandType: 'ESCALATE_CAREGIVER', actor: 'BKnight', summary: `Chưa ai nhận, báo tiếp ${caregiver.full_name}`, status: 'WARN', createdAt: nowMs }));
    this.broadcast('state', this.getLiveState());
  }

  /** Đã báo hết mọi người mà chưa ai trả lời: nhắc lại tất cả. */
  remindAll(event, ctx, nowMs = Date.now()) {
    const round = (event.remind_round || 0) + 1, simulated = event.source !== 'RADAR', fast = this.getSla().remindMs ?? 120000;
    if (!ctx.caregivers.length || round > (simulated ? 3 : MAX_ROUNDS)) return this.repo.setNextStep(event.id, null, round);
    const who = simulated ? ctx.caregivers : ctx.caregivers.filter(c => this.family.reachable(c)); if (!who.length) return this.repo.setNextStep(event.id, nowMs + 60000); // chưa ai nối Zalo: thử lại sau, lỡ có người vừa nối
    for (const caregiver of who) void this.family.sendAlert({ ctx, caregiver, event, reminder: true, round, simulated, nowMs });
    this.repo.setNextStep(event.id, nowMs + (round < MAX_FAST_ROUNDS ? fast : 900000), round);
    this.broadcast('log', this.repo.addCommandLog({ roomId: ctx.room.id, category: 'ALERT', commandType: 'REMIND_ALL', actor: 'BKnight', summary: `Chưa ai phản hồi, nhắc lại tất cả người thân (lần ${round})`, status: 'WARN', createdAt: nowMs }));
    this.broadcast('state', this.getLiveState());
  }

  /** Có người nhận "đang tới" nhưng quá lâu chưa xác nhận an toàn: báo tiếp người khác. */
  scheduleArrival() { /* hạn tới nơi nằm ở fall_events.arrival_deadline, checkArrivals() đọc mỗi giây */ }
  checkArrivals(nowMs = Date.now()) {
    const overdue = this.repo.db.prepare("SELECT * FROM fall_events WHERE status = 'ACKNOWLEDGED' AND arrival_deadline <= ?").all(nowMs);
    for (const event of overdue) {
      const ctx = this.repo.getRoomContext(event.room_id);
      this.repo.db.prepare('UPDATE fall_events SET arrival_deadline = NULL WHERE id = ?').run(event.id);
      const next = this.family.callOrder(ctx.caregivers, nowMs, event.source !== 'RADAR').find(c => c.id !== event.responder_id);
      if (next) { this.escalateToCaregiver(event, ctx, next, null, nowMs); this.repo.setNextStep(event.id, nowMs + this.waitFor(next, event)); }
      else { this.repo.updateEventStatus(event.id, 'ESCALATED'); this.fsmFor(event.room_id)?.markEscalated(event.id, monoNow()); this.remindAll(event, ctx, nowMs); }
    }
  }

  /** Mở máy lại: dựng lại trạng thái của các phòng còn cảnh báo. Việc hẹn giờ đã có sẵn trong cơ sở dữ liệu. */
  recover(_activeRoomId, nowMs = Date.now()) {
    for (const event of this.repo.listOpenEvents()) {
      if (event.source === 'SIMULATED') { this.repo.updateEventStatus(event.id, 'RESOLVED', { resolvedAt: nowMs, resolutionNote: 'DEMO_RESET' }); this.repo.cancelMessages(event.id); continue; }
      const ctx = this.repo.getRoomContext(event.room_id); if (!ctx) continue;
      const fsm = this.fsmFor(event.room_id);
      if (event.status === 'ACKNOWLEDGED') fsm?.markAcknowledged(event.id, monoNow()); else fsm?.markEscalated(event.id, monoNow(), 'Cảnh báo còn mở từ trước khi khởi động lại');
      if (event.status === 'ACKNOWLEDGED' || !this.family.liveAlerts) continue;
      // Cảnh báo tạo xong mà chưa kịp gửi cho ai, hoặc từ bản 2.1 chưa có mốc hẹn: làm tiếp ngay.
      this.repo.recoverMessages();
      const deliveries = this.repo.listDeliveriesForEvent(event.id), queued = this.repo.db.prepare("SELECT delivery_id FROM outbox WHERE event_id = ? AND status = 'QUEUED'").all(event.id).map(r => r.delivery_id);
      const stuck = deliveries.filter(d => d.delivery_status === 'PENDING' && !queued.includes(d.id));
      for (const d of stuck) { this.repo.db.prepare("UPDATE alert_deliveries SET delivery_status = 'FAILED' WHERE id = ?").run(d.id); const caregiver = ctx.caregivers.find(c => c.id === d.caregiver_id); if (caregiver) void this.family.sendAlert({ ctx, caregiver, event, nowMs }); }
      if (!deliveries.length) this.begin(event, ctx, { nowMs });
      else if (!event.next_step_at) this.scheduleEscalation(event, ctx, null, nowMs);
    }
  }

  /* ---------------- Thiết bị mất kết nối ---------------- */
  /** Thiết bị gửi dữ liệu trở lại: nếu trước đó đã báo mất kết nối thì báo lại là đã ổn. */
  clearOfflineFlag(deviceId) {
    if (!this.offlineNotified.delete(deviceId)) return;
    const dev = this.repo.getDevice(deviceId), ctx = dev && this.repo.getRoomContext(dev.room_id);
    if (ctx?.caregivers[0]) void this.family.sendInfo({ caregivers: [this.family.callOrder(ctx.caregivers)[0]], simulated: !this.hardwareMode, kind: 'DEVICE_ONLINE', text: messages.online({ room: ctx.room }) });
    this.broadcast('state', this.getLiveState());
  }

  checkDeviceHealth(nowMs = Date.now()) {
    this.checkArrivals(nowMs);
    if (monoNow() < this.graceUntil) return;
    const sla = this.getSla(); let changed = false;
    for (const dev of this.repo.listAllDevices()) {
      if (this.hardwareMode && !dev.provisioned) continue; // phòng chưa gắn radar thật thì không có gì để mất kết nối
      const limit = (dev.offline_threshold_sec || 20) * 1000, timeoutMs = sla.mode === 'production' ? Math.max(sla.heartbeatTimeoutMs, limit) : Math.min(sla.heartbeatTimeoutMs, limit);
      const monitor = this.hardwareMode ? this.getMonitor(dev.room_id) : null, ageMs = monitor?.lastFrameAt ? monoNow() - monitor.lastFrameAt : nowMs - dev.last_heartbeat_at;
      if (ageMs > timeoutMs && dev.status !== 'OFFLINE') { this.repo.setDeviceStatus(dev.device_id, 'OFFLINE'); changed = true; if (!this.offlineNotified.has(dev.device_id)) this.announceOffline(dev, nowMs - ageMs, nowMs); }
      else if (ageMs <= timeoutMs && dev.status === 'OFFLINE') { this.repo.setDeviceStatus(dev.device_id, 'ONLINE'); changed = true; }
    }
    if (changed) this.broadcast('state', this.getLiveState());
  }
  announceOffline(dev, sinceMs, nowMs) {
    this.offlineNotified.add(dev.device_id);
    const ctx = this.repo.getRoomContext(dev.room_id), primary = ctx && this.family.callOrder(ctx.caregivers, nowMs)[0], open = this.repo.getActiveEvent(dev.room_id);
    if (primary) void this.family.sendInfo({ caregivers: [primary], simulated: !this.hardwareMode, nowMs, kind: 'DEVICE_OFFLINE', text: (open ? messages.offlineDuringAlert : messages.offline)({ elderly: ctx.elderly, room: ctx.room, sinceMs }) });
    this.broadcast('log', this.repo.addCommandLog({ roomId: dev.room_id, category: 'DEVICE', commandType: 'DEVICE_OFFLINE_ALERT', actor: 'BKnight', summary: `Mất kết nối radar ở ${dev.room_name}${open ? ', trong lúc đang có cảnh báo' : ''}`, status: 'WARN', createdAt: nowMs }));
  }
}

module.exports = { EscalationService };
