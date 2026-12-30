const { monoNow } = require('../config/clock');

/**
 * Người ảo cho mục Trình diễn. Chỉ tạo ra tọa độ; mọi quyết định sau đó đi qua đúng bộ phát hiện dùng cho radar thật.
 */
class SimulatorService {
  constructor({ pipeline }) { this.pipeline = pipeline; this.timer = null; this.activeScenario = null; this.tickCount = 0; this.rooms = []; }

  getStatus() { return { running: Boolean(this.timer), scenario: this.activeScenario, tickCount: this.tickCount }; }

  stop() {
    clearInterval(this.timer); this.timer = null; this.activeScenario = null;
    // Dừng giữa chừng thì xóa nghi ngờ của người ảo, kẻo bộ canh kết nối tưởng là mất tín hiệu thật.
    for (const id of this.rooms) this.pipeline.fsmFor(id)?.cancelSuspicion(this.pipeline.fsmFor(id).lastTick ?? undefined);
    this.rooms = [];
  }

  /** Đóng mọi cảnh báo thử đang mở và làm trống các phòng. */
  reset(escalation) {
    this.stop();
    const { repo } = this.pipeline;
    for (const event of repo.listOpenEvents().filter(e => e.source === 'SIMULATED')) { escalation.cancelEscalation(event.id); repo.updateEventStatus(event.id, 'RESOLVED', { resolvedAt: Date.now(), resolutionNote: 'DEMO_RESET' }); }
    for (const d of repo.listAllDevices()) repo.updateDeviceHeartbeat(d.device_id, Date.now(), d.rssi_dbm);
    for (const id of this.pipeline.monitors.keys()) this.pipeline.resetMonitoring(id);
  }

  startScenario(scenario) {
    if (!module.exports.SCENARIO_NAMES.includes(scenario)) throw new Error('Không có tình huống này.');
    if (this.pipeline.repo.listOpenEvents().some(e => e.source === 'SIMULATED')) throw new Error('Còn cảnh báo thử chưa đóng. Bấm "Đặt lại" trước.');
    if (!this.pipeline.activeRoomId) throw new Error('Chưa có phòng nào để trình diễn.');
    this.stop();
    const others = this.pipeline.repo.listHousesWithRooms().flatMap(h => h.rooms.map(r => r.id)).filter(id => id !== this.pipeline.activeRoomId);
    this.rooms = [this.pipeline.activeRoomId, ...(scenario === 'fall_two_rooms' ? others.slice(0, 1) : [])];
    if (scenario === 'fall_two_rooms' && this.rooms.length < 2) throw new Error('Cần ít nhất hai phòng cho tình huống này.');
    this.rooms.forEach(id => this.pipeline.resetMonitoring(id));
    this.activeScenario = scenario; this.tickCount = 0; this.startedAt = monoNow();
    this.pipeline.recordCommandLog({ roomId: this.pipeline.activeRoomId, category: 'SYSTEM', commandType: 'SIM_' + scenario.toUpperCase(), actor: 'SIMULATOR', summary: 'Chạy tình huống mô phỏng: ' + scenario });
    this.runTick();
    this.timer = setInterval(() => this.runTick(), TICK_MS); this.timer.unref();
    return this.getStatus();
  }

  runTick() {
    const tick = this.tickCount++;
    for (const roomId of [...this.rooms]) {
      const frame = this.buildScenarioFrame(this.activeScenario === 'fall_two_rooms' ? 'fall_bathroom' : this.activeScenario, tick, roomId);
      if (frame === undefined) return this.stop();
      if (frame) this.pipeline.ingestFrame({ roomId, tsMs: monoNow(), simulated: true, ...frame });
    }
  }

  /** Trả về null khi muốn giả làm mất tín hiệu: không có khung nào gửi tới. */
  buildScenarioFrame(scenario, tick, roomId = this.pipeline.activeRoomId) {
    const ctx = this.pipeline.monitor(roomId).context();
    const w = ctx?.room?.width_m || 5, h = ctx?.room?.height_m || 4, zones = [...(ctx?.zones || []), ...(ctx?.objectZones || [])], t = tick * TICK_MS / 1000;
    const zone = (type, fallback) => {
      const z = zones.find(q => q.zone_type === type && q.polygon?.length >= 3);
      return z ? { x: z.polygon.reduce((a, p) => a + p[0], 0) / z.polygon.length, y: z.polygon.reduce((a, p) => a + p[1], 0) / z.polygon.length } : fallback;
    };
    const mid = { x: w * 0.48, y: h * 0.4 }, bed = zone('REST_ZONE', { x: w * 0.2, y: h * 0.4 }), risk = zone('HIGH_RISK_ZONE', { x: w * 0.8, y: h * 0.75 });
    const door = zone('EXIT_ZONE', { x: w * 0.9, y: h * 0.1 }), fan = zone('IGNORE_ZONE', { x: w * 0.64, y: h * 0.12 });
    const sway = (p, k = 0) => ({ x: p.x + Math.sin(t * 0.9 + k) * 0.02, y: p.y + Math.cos(t * 0.7 + k) * 0.02 });
    const loop = (c, rx, ry, period, k = 0) => ({ x: c.x + Math.cos(2 * Math.PI * t / period + k) * rx, y: c.y + Math.sin(2 * Math.PI * t / period + k) * ry });
    /** Đi bộ tới gần đích trong `walkSec` giây rồi ngã 0,6 giây vào đích. */
    const fallInto = (from, to, walkSec) => {
      const d = Math.hypot(to.x - from.x, to.y - from.y) || 1, near = { x: to.x - (to.x - from.x) / d * Math.min(1.25, d * 0.6), y: to.y - (to.y - from.y) / d * Math.min(1.25, d * 0.6) };
      if (t < walkSec) return lerp(from, near, t / walkSec);
      if (t < walkSec + 0.6) return lerp(near, to, (1 - Math.cos(Math.PI * (t - walkSec) / 0.6)) / 2);
      return sway(to);
    };
    switch (scenario) {
      case 'walk': return people(loop({ x: w * 0.52, y: h * 0.48 }, w * 0.14, h * 0.18, 7));
      case 'sleep_bed': return people(t < 3 ? lerp(mid, bed, t / 3) : sway(bed));
      case 'fall_bathroom': return people(fallInto(mid, risk, 1.4));
      // Người thứ hai vẫn ngồi trên ghế/giường: bản cũ ngừng xét khi thấy hai người, bản này thì không.
      case 'fall_two_people': return people(fallInto(mid, risk, 1.4), sway(bed, 2));
      case 'two_walk': return people(loop({ x: w * 0.42, y: h * 0.45 }, w * 0.08, h * 0.14, 8), loop({ x: w * 0.62, y: h * 0.62 }, w * 0.08, h * 0.12, 9, 2));
      case 'stumble_recover': {
        const spot = { x: w * 0.56, y: h * 0.62 };
        if (t < 4.8) return people(fallInto({ x: w * 0.4, y: h * 0.25 }, spot, 1.4));
        return people(t < 8 ? lerp(spot, mid, (t - 4.8) / 3.2) : loop({ x: mid.x - w * 0.1, y: mid.y }, w * 0.1, h * 0.12, 8));
      }
      case 'target_lost_room': return t < 5.4 ? people(fallInto({ x: w * 0.4, y: h * 0.25 }, { x: w * 0.56, y: h * 0.62 }, 3.2)) : { hasTarget: false, roomPoints: [] };
      case 'link_lost': return t < 6.2 ? people(fallInto({ x: w * 0.4, y: h * 0.25 }, { x: w * 0.56, y: h * 0.62 }, 3.2)) : null;
      case 'exit_room': return t < 3.5 ? people(lerp(mid, door, t / 3.5)) : { hasTarget: false, roomPoints: [] };
      case 'fan_noise': return people({ x: fan.x + (tick % 2 ? 0.18 : -0.18), y: fan.y + (tick % 3 ? -0.14 : 0.14), speedMps: 2.6 });
      default: return undefined;
    }
  }
}

const TICK_MS = 100;
const lerp = (a, b, r) => ({ x: a.x + (b.x - a.x) * r, y: a.y + (b.y - a.y) * r });
const people = (...points) => ({ hasTarget: true, roomPoints: points });

module.exports = { SimulatorService, SCENARIO_NAMES: ['walk', 'sleep_bed', 'fall_bathroom', 'fall_two_people', 'two_walk', 'stumble_recover', 'target_lost_room', 'link_lost', 'fall_two_rooms', 'exit_room', 'fan_noise'] };
