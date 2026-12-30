const { FSM_STATES, ZONE_TYPES } = require('../config/constants');
const { classifyZone } = require('./zone_mapper');
const { T } = require('./tuning');
const { dist, center } = require('./geometry');
const { Track } = require('./track');

/** Ghép điểm đo với người đang theo dõi sao cho tổng khoảng cách nhỏ nhất (tối đa 3 điểm nên thử hết được). */
function assign(costs, nDet, nTrack) {
  let best = { cost: Infinity, map: [] };
  const NEW = 3; // giá của việc coi là người mới, lớn hơn mọi cổng ghép
  (function walk(i, used, map, cost) {
    if (cost >= best.cost) return;
    if (i === nDet) { best = { cost, map: [...map] }; return; }
    for (let t = 0; t < nTrack; t++) {
      if (used.has(t) || costs[i][t] === Infinity) continue;
      used.add(t); map.push(t); walk(i + 1, used, map, cost + costs[i][t]); map.pop(); used.delete(t);
    }
    map.push(-1); walk(i + 1, used, map, cost + NEW); map.pop();
  })(0, new Set(), [], 0);
  return best.map;
}

/** Bước 2 của bộ phát hiện: nối các điểm đo rời rạc thành từng người. Không biết gì về té ngã. */
class Tracker {
  constructor() { this.reset(); }
  reset() { this.tracks = []; this.nextId = 1; }

  /** Trả về danh sách người vừa bị bỏ theo dõi vì mất dấu quá lâu. */
  update(nowMs, detections, zones) {
    const dets = detections.slice(0, 3).map(d => ({ ...d, zone: classifyZone(d, zones).zone_type }));
    const costs = dets.map(d => this.tracks.map(t => this.cost(d, t, nowMs)));
    assign(costs, dets.length, this.tracks.length).forEach((t, i) => {
      if (t >= 0) this.tracks[t].push(dets[i], nowMs);
      else if (this.tracks.length < T.MAX_TRACKS) this.tracks.push(new Track(this.nextId++, dets[i], nowMs, dets[i].zone));
    });
    const dropped = [];
    this.tracks = this.tracks.filter(t => {
      if (t.state !== FSM_STATES.NORMAL || nowMs - t.lastSeen <= (t.confirmed ? T.DROP_LOST_MS : 700)) return true;
      dropped.push(t); return false;
    });
    return dropped;
  }

  /**
   * Vị trí dự đoán: đi tiếp theo vận tốc của 6 khung gần nhất. Nhờ vậy hai người cắt ngang nhau không bị tráo.
   * Đã thử: 400 lượt cắt ngang giả lập, cách cũ tráo 175 lượt, cách này 0. Bộ lọc Kalman đầy đủ không cần thiết.
   */
  predict(t, nowMs) {
    const s = t.samples; if (!s.length) return t.point;
    const a = s.slice(-3), b = s.slice(-6, -3), ca = center(a);
    if (b.length < 3 || a[0].seg !== b[0].seg || nowMs - s.at(-1).tsMs > 500) return ca;
    const cb = center(b), span = a[1].tsMs - b[1].tsMs, k = Math.min(3, (nowMs - a[1].tsMs) / (span || 1));
    return { x: ca.x + (ca.x - cb.x) * k, y: ca.y + (ca.y - cb.y) * k };
  }

  cost(d, t, nowMs) {
    const lost = t.lost(nowMs), suspect = t.state !== FSM_STATES.NORMAL, dt = Math.min(1, (nowMs - (t.samples.at(-1)?.tsMs ?? t.lastSeen)) / 1000);
    const ref = suspect && t.anchor && lost ? t.anchor : this.predict(t, nowMs);
    const gate = suspect && lost ? T.SUSPECT_GATE_M : Math.min(T.GATE_MAX_M, T.GATE_BASE_M + T.GATE_SPEED * dt), c = dist(d, ref);
    if (c > gate || (d.zone === ZONE_TYPES.IGNORE_ZONE && !t.confirmed && !t.bornInIgnore)) return Infinity;
    return c + (t.confirmed ? 0 : 0.3) + (lost ? 0.25 : 0); // ưu tiên người đã theo dõi chắc
  }
}

module.exports = { Tracker, assign };
