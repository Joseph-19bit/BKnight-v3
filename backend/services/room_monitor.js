const { clampToRoom, toDetections, nearCoverageEdge } = require('../engine/calibration');
const { classifyZone } = require('../engine/zone_mapper');
const { FALL_TUNING, FallStateMachine } = require('../engine/fall_fsm');
const { makeIdleLimit } = require('../engine/idle_policy');
const { monoNow, toWall } = require('../config/clock');

const EMPTY = { speedMps: 0, peakSpeedMps: 0, dispersionM: 0, isImmobile: false, trail: [] };

/** Một phòng: bộ phát hiện riêng, trạng thái riêng. Các phòng không biết gì về nhau. */
class RoomMonitor {
  constructor(pipeline, roomId, fsm = new FallStateMachine()) {
    this.pipeline = pipeline; this.repo = pipeline.repo; this.roomId = roomId; this.fsm = fsm;
    this.simulated = false; this.lastFrameAt = 0; this.lastSeenAt = null; this.frameTimes = []; this.lastLogAt = 0; this.lastBeatAt = 0; this.lastSentAt = 0; this.lastSentState = '';
    this.coverage = { hour: 0, frames: 0, since: 0, seconds: 0 }; this.ctxAt = 0; this.engineOffset = 0;
    this.clearView();
  }
  clearView() { this.latestPoint = null; this.latestRawPoint = null; this.currentZone = null; this.latestFeatures = EMPTY; }
  reset() { this.fsm.reset(); this.clearView(); this.saveSuspicion(); }

  /** Sơ đồ phòng đọc lại mỗi giây là đủ; đọc mười lần mỗi giây chỉ tốn máy. Sửa sơ đồ xong thì refresh() gọi ngay. */
  context() {
    if (!this.ctx || Math.abs(monoNow() - this.ctxAt) > 1000) { this.ctx = this.repo.getRoomContext(this.roomId); this.ctxAt = monoNow(); }
    return this.ctx;
  }
  refresh() { this.ctx = null; }

  /** Đặt lại đốm sáng và vệt đi từ lần chạy trước, để vừa mở lên đã có gì đó trên bản đồ. */
  hydrate() {
    const ctx = this.context(), rows = ctx?.device ? this.repo.getRecentTelemetry(ctx.device.device_id, 25) : [];
    this.clearView();
    const last = rows.at(-1); if (!last) return;
    this.latestRawPoint = { x: last.raw_x, y: last.raw_y }; this.latestPoint = { x: last.room_x, y: last.room_y };
    this.currentZone = classifyZone(this.latestPoint, [...ctx.zones, ...ctx.objectZones]); this.lastSeenAt = last.ts_ms;
    this.latestFeatures = { ...EMPTY, speedMps: last.speed_mps, peakSpeedMps: Math.max(...rows.map(r => r.speed_mps)), trail: rows.map(r => ({ x: r.room_x, y: r.room_y, tsMs: r.ts_ms })) };
  }

  /** tsMs là mốc của đồng hồ đếm (config/clock.js), không phải giờ treo tường. */
  ingest({ tsMs = monoNow(), targets = null, roomPoint = null, roomPoints = null, hasTarget = true, reportedSpeedMps = null, rssiDbm = null, simulated = false, skipHeartbeatUpdate = false }) {
    const ctx = this.context(); if (!ctx) return null;
    const { room } = ctx, { hardwareMode } = this.pipeline;
    this.simulated = simulated; this.lastFrameAt = monoNow(); this.engineOffset = monoNow() - tsMs;
    this.frameTimes = [...this.frameTimes.filter(t => tsMs - t < 5000 && t <= tsMs), tsMs];
    if (!skipHeartbeatUpdate && ctx.device) this.beat(ctx.device, rssiDbm, simulated);

    let detections = [];
    if (Array.isArray(targets)) detections = toDetections(targets, room);
    else if (hasTarget) detections = (roomPoints || (roomPoint ? [{ ...roomPoint, speedMps: reportedSpeedMps }] : [])).map(p => ({ ...clampToRoom({ x: Number(p.x), y: Number(p.y) }, room), speedMps: Math.abs(p.speedMps || 0) }));

    const zones = [...ctx.zones, ...ctx.objectZones], before = this.fsm.state, wall = toWall(tsMs);
    const result = this.fsm.evaluate({
      nowMs: tsMs, detections, zones, sla: this.pipeline.sla, radar: { x: room.radar_mount_x || 0, y: room.radar_mount_y || 0 },
      maintenanceActive: Boolean(ctx.device?.maintenance_until > wall), idleLimit: makeIdleLimit(ctx.elderly, new Date(wall)),
      atEdge: p => hardwareMode && nearCoverageEdge(p, room),
      atWall: p => Math.min(p.x, p.y, room.width_m - p.x, room.height_m - p.y) < FALL_TUNING.WALL_M
    });
    this.updateView(detections, zones, tsMs, simulated, result.state, ctx);
    if (this.fsm.state !== before) this.onStateChange(before, ctx, simulated);
    if (result.triggerAlert) {
      this.pipeline.handleConfirmedAlert({ ctx, alertPoint: result.alertPoint, alertZone: result.alertZone, eventType: result.eventType, trail: result.trail, othersPresent: result.othersPresent,
        evidence: result.evidence, fellAt: toWall(result.fellAt), reason: this.fsm.reason, simulated, nowMs: wall });
    }
    if (result.secondPerson) this.pipeline.onSecondPerson(ctx, simulated);

    // Thuật toán chạy đủ mọi khung, còn màn hình chỉ cần 5 lần mỗi giây.
    if (result.triggerAlert || this.fsm.state !== this.lastSentState || Math.abs(tsMs - this.lastSentAt) >= 200) {
      this.lastSentAt = tsMs; this.lastSentState = this.fsm.state;
      this.pipeline.broadcastLive(this, result.triggerAlert);
    }
    return this.fsm.getSnapshot(tsMs);
  }

  updateView(detections, zones, tsMs, simulated, state, ctx) {
    const main = this.fsm.focus(), visible = main && !main.lost(tsMs) && detections.length > 0, zone = main ? classifyZone(main.point, zones) : null;
    this.latestPoint = visible ? main.point : null;
    this.latestRawPoint = visible ? detections[0].raw || main.point : null;
    this.currentZone = visible ? zone : null;
    this.latestFeatures = main ? { ...EMPTY, speedMps: visible ? main.speed : 0, peakSpeedMps: main.peak, isImmobile: Boolean(main.stillSince), trail: main.trail } : EMPTY;
    if (!visible) return;
    this.lastSeenAt = toWall(tsMs);
    if (Math.abs(tsMs - this.lastLogAt) < 1000 || !ctx.device) return;
    this.lastLogAt = tsMs;
    this.pipeline.quietly(() => this.repo.logTelemetry({ deviceId: ctx.device.device_id, tsMs: toWall(tsMs), rawX: this.latestRawPoint.x, rawY: this.latestRawPoint.y,
      roomX: main.point.x, roomY: main.point.y, speedMps: main.speed, zoneType: zone.zone_type, fsmState: state, source: simulated ? 'SIMULATED' : 'RADAR' }));
  }

  /** Ghi "thiết bị còn sống" mỗi giây một lần, và cộng dồn thời gian radar nhìn được. */
  beat(device, rssiDbm, simulated) {
    const now = monoNow();
    if (now - this.lastBeatAt < 1000 && device.status === 'ONLINE') { this.coverage.frames++; return; }
    const wall = Date.now(), hour = Math.floor(wall / 3600000) * 3600000, seconds = Math.min(2, Math.round((now - (this.lastBeatAt || now)) / 1000));
    this.lastBeatAt = now;
    this.pipeline.quietly(() => {
      this.repo.updateDeviceHeartbeat(device.device_id, wall, rssiDbm ?? device.rssi_dbm, 'ONLINE');
      if (!simulated && !device.provisioned && this.pipeline.hardwareMode) this.repo.db.prepare('UPDATE devices SET provisioned = 1 WHERE device_id = ?').run(device.device_id);
      if (!simulated) this.repo.addCoverage(device.device_id, hour, this.coverage.frames + 1, seconds);
    });
    this.coverage.frames = 0; device.status = 'ONLINE';
    this.pipeline.escalationService?.clearOfflineFlag(device.device_id);
  }

  onStateChange(before, ctx, simulated) {
    const { state, reason } = this.fsm;
    if (state === 'PRE_ALERT') this.pipeline.quietly(() => this.pipeline.recordCommandLog({ roomId: this.roomId, category: 'ALERT', commandType: 'PRE_ALERT', actor: 'BKnight', summary: reason, status: 'WARN' }));
    if (['SUSPECT', 'PRE_ALERT'].includes(state) || ['SUSPECT', 'PRE_ALERT'].includes(before)) this.saveSuspicion(simulated);
  }
  /** Ghi nghi ngờ đang dở xuống đĩa. Máy chủ có sập giữa lúc đếm ngược thì mở lại vẫn báo được. */
  saveSuspicion(simulated = this.simulated) {
    const s = this.fsm.state === 'PRE_ALERT' && !simulated ? this.fsm.suspicion() : null;
    if (!s && !this.suspicionSaved) return;
    this.suspicionSaved = Boolean(s);
    this.pipeline.quietly(() => this.repo.saveSuspicion(this.roomId, s && { point: s.point, trail: s.trail.slice(-60), evidence: s.evidence, fellAt: toWall(s.spikeAt) }, Date.now()));
  }

  /** Số khung radar nhận được mỗi giây. Dưới 5 thì khó bắt kịp cú té. */
  fps() {
    const now = monoNow() - this.engineOffset, recent = this.frameTimes.filter(t => now - t < 5000);
    return recent.length < 3 ? null : +((recent.length - 1) * 1000 / (recent.at(-1) - recent[0] || 1)).toFixed(1);
  }
  get connected() { return this.lastFrameAt > 0 && monoNow() - this.lastFrameAt < 5000; }

  /** Phần thay đổi liên tục, gửi 5 lần mỗi giây. Giữ thật nhỏ. */
  live() {
    return { roomId: this.roomId, nowMs: Date.now(), fsm: this.fsm.getSnapshot(monoNow() - this.engineOffset), latestPoint: this.latestPoint, currentZone: this.currentZone && { name: this.currentZone.name, zone_type: this.currentZone.zone_type },
      radarFps: this.fps(), connected: this.connected, simulated: this.simulated, lastSeenAt: this.lastSeenAt };
  }
}

module.exports = { RoomMonitor, EMPTY };
