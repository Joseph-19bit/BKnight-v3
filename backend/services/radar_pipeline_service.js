const { renderRoomSnapshotSvg } = require('../engine/snapshot_renderer');
const { classifyZone } = require('../engine/zone_mapper');
const { FamilyNotifier } = require('./family_notifier');
const { SLA_PRESETS } = require('../config/constants');
const { demoEnabled } = require('../config/auth');
const { RoomMonitor } = require('./room_monitor');
const { buildLiveState } = require('./state_view');
const log = require('./logger');

/**
 * Nhận khung radar, giao cho đúng phòng, và lo phần chung khi có cảnh báo: tạo sự cố, báo người thân.
 * "Phòng đang chọn" chỉ còn nghĩa là phòng hiện trước trên màn hình; mọi phòng đều được theo dõi cùng lúc.
 */
class RadarPipelineService {
  constructor({ repo, fsm = null, escalationService, dispatcher, family, broadcast, hardwareMode = false, recordingEnabled = false, modelShadow = null }) {
    Object.assign(this, { repo, escalationService, dispatcher, broadcast, hardwareMode, recordingEnabled, modelShadow });
    this.family = family || new FamilyNotifier({ repo, dispatcher, broadcast });
    this.sla = { ...SLA_PRESETS[hardwareMode ? 'live' : demoEnabled() ? 'demo' : 'production'] };
    this.monitors = new Map(); this.lastStorageWarning = 0;
    this.activeRoomId = repo.db.prepare('SELECT id FROM rooms ORDER BY id = ? DESC, id LIMIT 1').get(repo.getSetting?.('main_room') || '')?.id || null;
    if (this.activeRoomId) { this.monitors.set(this.activeRoomId, new RoomMonitor(this, this.activeRoomId, fsm || undefined)); this.main.hydrate(); } else this.spareFsm = fsm;
  }

  /** Bộ theo dõi của một phòng, tạo khi cần. */
  monitor(roomId = this.activeRoomId) {
    if (!roomId) return null;
    if (!this.monitors.has(roomId)) { if (!this.repo.getRoomContext(roomId)) return null; const m = new RoomMonitor(this, roomId, this.spareFsm || undefined); this.spareFsm = null; this.monitors.set(roomId, m); m.hydrate(); }
    return this.monitors.get(roomId);
  }
  get main() { return this.monitor(); }
  get fsm() { return this.main?.fsm; }
  get latestPoint() { return this.main?.latestPoint ?? null; }
  get latestFeatures() { return this.main?.latestFeatures; }
  fsmFor(roomId) { return this.monitor(roomId)?.fsm || null; }
  /** Gọi sau khi sửa sơ đồ, người thân hay thiết bị. */
  refresh() { for (const [id, m] of this.monitors) { m.refresh(); if (!m.context()) this.monitors.delete(id); } if (!this.monitor()) { this.activeRoomId = null; this.activeRoomId = this.repo.db.prepare('SELECT id FROM rooms ORDER BY id LIMIT 1').get()?.id || null; } }

  setSlaMode(mode) { if (SLA_PRESETS[mode]) this.sla = { ...SLA_PRESETS[mode] }; return this.sla; }

  selectRoom(roomId) {
    if (!this.repo.getRoomContext(roomId)) throw new Error('Không tìm thấy phòng này.');
    this.activeRoomId = roomId; this.repo.setSetting('main_room', roomId); this.monitor(roomId);
    return this.buildLiveState();
  }
  resetMonitoring(roomId = this.activeRoomId) { this.monitor(roomId)?.reset(); }
  hydrateFromDatabase(roomId = this.activeRoomId) { this.monitor(roomId)?.hydrate(); }

  recordCommandLog(entry) { const saved = this.repo.addCommandLog(entry); this.broadcast('log', saved); return saved; }

  /** Việc phụ (ghi nhật ký, tọa độ) mà lỗi, ví dụ đĩa đầy, thì không được làm hỏng việc chính là phát hiện và báo. */
  quietly(work) {
    try { return work(); } catch (err) {
      if (Date.now() - this.lastStorageWarning > 60000) { this.lastStorageWarning = Date.now(); log.error('Không ghi được dữ liệu, vẫn tiếp tục theo dõi:', err.message); }
      this.storageError = { atMs: Date.now(), message: /full/i.test(err.message) ? 'Ổ đĩa đã đầy. Hãy xóa bớt tệp.' : 'Không ghi được dữ liệu xuống ổ đĩa.' };
      return null;
    }
  }

  ingestFrame({ roomId = null, deviceId = null, ...frame }) {
    const m = this.monitor(roomId || (deviceId && this.repo.getDevice(deviceId)?.room_id) || this.activeRoomId);
    if (!m) return null;
    if (this.hardwareMode && !frame.simulated && m.roomId === this.activeRoomId) this.modelShadow?.feed(frame.targets, frame.tsMs ?? Date.now());
    return m.ingest(frame);
  }

  broadcastLive(monitor, withState) {
    if (withState) this.broadcast('state', this.buildLiveState());
    else this.broadcast('live', monitor.live());
  }

  handleConfirmedAlert({ ctx, alertPoint, alertZone, eventType, trail, othersPresent = 0, evidence = null, fellAt = null, reason = null, nowMs, simulated = false }) {
    const snapshotSvg = renderRoomSnapshotSvg({ room: ctx.room, zones: ctx.zones, objects: ctx.objects, sensors: ctx.sensors, trail, alertPoint, zoneName: alertZone.name, statusLabel: 'NGHI NGỜ TÉ NGÃ' });
    const fields = { roomId: ctx.room.id, eventType, status: 'CONFIRMED_ALERT', lastX: alertPoint.x, lastY: alertPoint.y, zoneName: alertZone.name, zoneType: alertZone.zone_type, snapshotSvg, triggeredAt: nowMs,
      source: simulated ? 'SIMULATED' : 'RADAR', reason: reason || this.fsmFor(ctx.room.id)?.reason, trail, evidence: evidence && { score: evidence.score, parts: evidence.parts }, fellAt, others: othersPresent };
    const event = this.quietly(() => this.repo.createFallEvent(fields));
    if (!event) return this.family.sendWithoutStorage(ctx, fields); // đĩa hỏng hay đầy: vẫn phải báo bằng được
    const fsm = this.fsmFor(ctx.room.id);
    if (fsm) { if (!fsm.latched) fsm.markAlerting(event.id, fsm.lastTick ?? nowMs, fields.reason); fsm.activeEventId = event.id; }
    this.quietly(() => this.recordCommandLog({ roomId: ctx.room.id, category: 'ALERT', commandType: eventType, actor: 'BKnight', summary: `Nghi ngờ té ngã ở ${ctx.room.name}, ${alertZone.name}. ${fields.reason || ''}`, status: 'WARN', details: { eventId: event.id } }));

    if (this.escalationService?.begin) this.escalationService.begin(event, ctx, { others: othersPresent, nowMs });
    else if (ctx.caregivers[0]) void this.family.sendAlert({ ctx, caregiver: ctx.caregivers[0], event, simulated, others: othersPresent, nowMs });
    return event;
  }

  /** Radar im bặt hoặc máy chủ vừa sập trong lúc đang nghi té: không biết chuyện gì xảy ra tiếp, nên phải báo. */
  alertAfterBlackout(roomId, suspicion, eventType, nowMs = Date.now()) {
    const ctx = this.repo.getRoomContext(roomId); if (!ctx) return null;
    const zone = classifyZone(suspicion.point, [...ctx.zones, ...ctx.objectZones]);
    return this.handleConfirmedAlert({ ctx, alertPoint: suspicion.point, alertZone: zone, eventType, trail: suspicion.trail || [], evidence: suspicion.evidence, fellAt: suspicion.fellAt, simulated: Boolean(suspicion.simulated), nowMs,
      reason: `${suspicion.evidence?.text || 'Có di chuyển nhanh đột ngột'}. Ngay sau đó ${eventType === 'LINK_LOST_SUSPECT' ? 'mất kết nối với radar' : 'máy chủ bị tắt'} nên không biết tình hình tiếp theo` });
  }

  onSecondPerson(ctx, simulated) {
    const event = this.repo.getActiveEvent(ctx.room.id); if (!event) return;
    this.recordCommandLog({ roomId: ctx.room.id, category: 'ALERT', commandType: 'SECOND_PERSON', actor: 'BKnight', summary: 'Có thêm một người nghi té trong cùng phòng', status: 'WARN' });
    void this.family.sendInfo({ caregivers: this.family.othersAlerted(event, ctx, null), event, simulated, kind: 'SECOND_PERSON', urgent: true, text: require('../channels/family_messages').messages.secondPerson({ elderly: ctx.elderly, room: ctx.room }) });
  }

  buildLiveState(nowMs = Date.now(), roomId = this.activeRoomId) { return buildLiveState(this, nowMs, roomId); }
}

module.exports = { RadarPipelineService };
