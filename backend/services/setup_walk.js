const { monoNow } = require('../config/clock');
const { suggestFromWalk } = require('../engine/room_from_walk');

const PHASES = { empty: 20000, walls: 45000, door: 8000 };

/** Buổi đi thử khi lắp radar: thu tọa độ thô theo từng bước, rồi đưa ra gợi ý sơ đồ. Không tự lưu gì. */
class SetupWalk {
  constructor() { this.clear(); }
  clear() { this.roomId = null; this.phase = null; this.data = { empty: [], emptyFrames: 0, walls: [], door: [] }; this.most = 0; }

  start(roomId, phase) {
    if (this.roomId !== roomId) this.clear();
    this.roomId = roomId; this.phase = phase; this.endsAt = monoNow() + PHASES[phase]; this.data[phase] = []; if (phase === 'empty') this.data.emptyFrames = 0; this.most = 0;
    return this.status();
  }
  finish() { this.phase = null; return this.status(); }

  add(roomId, targets) {
    if (!this.phase || roomId !== this.roomId || !Array.isArray(targets)) return;
    if (monoNow() > this.endsAt) { this.phase = null; return; }
    this.most = Math.max(this.most, targets.length);
    const points = targets.map(t => ({ x: t.x_mm / 1000, y: t.y_mm / 1000 }));
    if (this.phase === 'empty') { this.data.emptyFrames++; this.data.empty.push(...points); } else if (points.length === 1) this.data[this.phase].push(points[0]); // hai người thì không biết ai là ai
  }
  status() {
    if (this.phase && monoNow() > this.endsAt) this.phase = null;
    return { room_id: this.roomId, phase: this.phase, secondsLeft: this.phase ? Math.ceil((this.endsAt - monoNow()) / 1000) : 0, crowded: this.phase !== 'empty' && this.most > 1,
      counts: { empty: this.data.emptyFrames, walls: this.data.walls.length, door: this.data.door.length }, suggestion: !this.phase && this.data.walls.length ? suggestFromWalk(this.data) : null };
  }
}
module.exports = { SetupWalk, PHASES };
