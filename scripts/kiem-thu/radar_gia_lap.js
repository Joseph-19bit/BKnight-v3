/**
 * Sinh dữ liệu LD2450 giả lập: tối đa 3 mục tiêu, 10 khung/giây, có nhiễu vị trí, vọt tọa độ,
 * vận tốc xuyên tâm (radar chỉ đo thành phần hướng về phía nó), rớt khung, bóng ma, hai người đứng sát bị nhập làm một,
 * và mất dấu khi người nằm yên. Đây là dữ liệu GIẢ LẬP, không thay cho đo radar thật.
 */
function rng(seed) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const r = { next, range: (lo, hi) => lo + (hi - lo) * next(), chance: p => next() < p,
    gauss: s => s * Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()), pick: list => list[Math.floor(next() * list.length)] };
  return r;
}
// Nhiễu vị trí = phần trôi chậm (điểm phản xạ chạy trên thân người) + phần rung từng khung.
// Mức rung thật của LD2450 trong phòng của nhóm CHƯA đo; đổi bằng biến NHIEU_CM để xem độ nhạy.
const NOISE = Number(process.env.NHIEU_CM ?? 3) / 100, DRIFT = NOISE * 1.5;
const RADAR = { x: 2.5, y: 0 }, STEP = 0.1;

/** Một người: xếp lần lượt các đoạn chuyển động, trả vị trí theo từng 0,1 giây (null = không ở trong phòng). */
class Person {
  constructor(r, x, y) { this.r = r; this.x = x; this.y = y; this.path = []; this.weakStill = false; }
  absent(sec) { for (let i = 0; i < sec / STEP; i++) this.path.push(null); return this; }
  /** Đứng/nằm yên: thân người đung đưa CHẬM (tương quan theo thời gian), không rung ngẫu nhiên từng khung. */
  stay(sec, sway = 0.02) {
    let dx = 0, dy = 0;
    for (let i = 0; i < sec / STEP; i++) {
      dx = 0.97 * dx + this.r.gauss(sway * 0.243); dy = 0.97 * dy + this.r.gauss(sway * 0.243);
      this.path.push({ x: this.x + dx, y: this.y + dy });
    }
    return this;
  }
  go(x, y, speed) {
    const d = Math.hypot(x - this.x, y - this.y), n = Math.max(1, Math.round(d / speed / STEP)), x0 = this.x, y0 = this.y;
    for (let i = 1; i <= n; i++) this.path.push({ x: x0 + (x - x0) * i / n, y: y0 + (y - y0) * i / n });
    this.x = x; this.y = y; return this;
  }
  wander(sec, speed = 0.7, box = [1.9, 1.0, 3.3, 3.0]) {
    const end = this.path.length + sec / STEP;
    while (this.path.length < end) this.go(this.r.range(box[0], box[2]), this.r.range(box[1], box[3]), speed * this.r.range(0.8, 1.2));
    return this;
  }
  /** Ngã: tăng tốc rồi dừng gấp, đỉnh vận tốc `peak` m/s. */
  fall(peak) {
    const dur = this.r.range(0.5, 0.8), n = Math.round(dur / STEP);
    let len = 0; for (let i = 1; i <= n; i++) len += peak * Math.sin(Math.PI * Math.min(1, i / n * 0.85)) * STEP;
    // Chọn hướng ngã rơi xuống sàn. Ngã trúng giường/ghế hoặc ngay cửa là trường hợp hệ thống cố ý không báo.
    let ux = 0, uy = 1;
    for (let k = 0; k < 60; k++) {
      const a = this.r.range(0, 2 * Math.PI), ex = this.x + Math.cos(a) * len, ey = this.y + Math.sin(a) * len;
      ux = Math.cos(a); uy = Math.sin(a);
      const inBed = ex < 2.0 && ey < 2.7, inChair = ex < 1.6 && ey > 2.7, inDoor = ex > 3.8 && ey < 1.3, inFan = ex > 2.7 && ex < 3.7 && ey < 1.0;
      const angle = Math.abs(Math.atan2(ex - RADAR.x, ey)) * 180 / Math.PI;
      if (ex > 0.3 && ex < 4.7 && ey > 0.6 && ey < 3.7 && angle < 52 && !inBed && !inChair && !inDoor && !inFan) break;
    }
    for (let i = 1; i <= n; i++) {
      const v = peak * Math.sin(Math.PI * Math.min(1, i / n * 0.85));
      this.x += ux * v * STEP; this.y += uy * v * STEP; this.path.push({ x: this.x, y: this.y });
    }
    this.fallEnd = this.path.length; return this;
  }
}

/** Ghép quỹ đạo thật thành các khung radar có nhiễu. */
function frames(r, people, { ghosts = 0, stillLoss = 0, drop = 1, edgeJitter = 0, hold = 0 } = {}) {
  const len = Math.max(...people.map(p => p.path.length)), out = [];
  const st = people.map(() => ({ stillFor: 0, off: false, goneAt: r.range(1, 6), dx: 0, dy: 0, last: null, held: 0 }));
  let ghost = null;
  for (let k = 0; k < len; k++) {
    const seen = [];
    people.forEach((p, i) => {
      const now = p.path[k], prev = p.path[k - 1] || now, s = st[i];
      // Một số radar còn giữ vị trí cuối thêm chút sau khi người đã đi mất.
      if (!now) { if (hold && s.last && s.held++ < hold * 10) seen.push({ ...s.last, v: 0 }); return; }
      const vx = (now.x - prev.x) / STEP, vy = (now.y - prev.y) / STEP, speed = Math.hypot(vx, vy);
      s.dx = 0.95 * s.dx + r.gauss(DRIFT * 0.312); s.dy = 0.95 * s.dy + r.gauss(DRIFT * 0.312);
      s.stillFor = speed < 0.35 ? s.stillFor + STEP : 0;
      if (s.stillFor === 0) s.goneAt = r.range(1, 6);
      const still = s.stillFor > 1.5;
      s.off = s.off ? !r.chance(still ? 0.35 : 0.6) : r.chance((still ? 0.03 : 0.02) * drop);
      if (s.off || (p.weakStill && s.stillFor > s.goneAt)) return;
      if (stillLoss && still && r.chance(stillLoss)) return;
      const dx = now.x - RADAR.x, dy = now.y - RADAR.y, dist = Math.hypot(dx, dy) || 0.01;
      const angle = Math.abs(Math.atan2(dx, dy)) * 180 / Math.PI;
      if (dist > 6 || angle > 62) return;
      const radial = speed < 0.1 ? 0 : (vx * dx + vy * dy) / dist, jump = drop && r.chance(0.008) ? r.gauss(0.9) : 0;
      // Sắp ra khỏi tầm thì tín hiệu yếu, tọa độ hay giật: dễ tạo ra vận tốc giả.
      const leaving = edgeJitter && !p.path[k + 12], ex = leaving ? r.gauss(edgeJitter) : 0, ey = leaving ? r.gauss(edgeJitter) : 0;
      if (hold) { s.last = { x: now.x + s.dx, y: now.y + s.dy }; s.held = 0; }
      seen.push({ x: ex + now.x + s.dx + r.gauss(NOISE) + jump, y: ey + now.y + s.dy + r.gauss(NOISE), v: radial + r.gauss(0.03) });
    });
    for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) {
      if (Math.hypot(seen[i].x - seen[j].x, seen[i].y - seen[j].y) < 0.45) { seen.splice(j, 1); j--; }
    }
    if (!ghost && ghosts && r.chance(ghosts)) ghost = { x: r.range(-0.8, 5.8), y: r.range(0.5, 4.8), left: Math.round(r.range(2, 12)) };
    if (ghost) {
      seen.push({ x: ghost.x + r.gauss(0.12), y: ghost.y + r.gauss(0.12), v: r.gauss(0.25) });
      if (--ghost.left <= 0) ghost = null;
    }
    out.push(seen.slice(0, 3).map(t => ({
      x_mm: Math.round((t.x - RADAR.x) * 1000), y_mm: Math.round((t.y - RADAR.y) * 1000), speed_cms: Math.round(t.v * 100 / 8) * 8 })));
  }
  return out;
}

const P = (r, x = r.range(2, 3), y = r.range(1.2, 2.6)) => new Person(r, x, y);
/** alert: true = phải báo, false = không được báo, null = chỉ theo dõi (radar tọa độ không phân biệt nổi). */
const SCENARIOS = {
  'Ngã một mình, tín hiệu sạch': { alert: true, make: r => { const a = P(r).wander(10).fall(r.range(1.9, 2.9)); a.stay(45); return { p: [a], o: { drop: 0 } }; } },
  'Ngã một mình, thỉnh thoảng rớt khung': { alert: true, make: r => { const a = P(r).wander(10).fall(r.range(1.9, 2.9)); a.stay(45); return { p: [a], o: { drop: 0.25 } }; } },
  'Ngã một mình, radar vẫn thấy': { alert: true, make: r => { const a = P(r).wander(10).fall(r.range(1.9, 2.9)); a.stay(45); return { p: [a] }; } },
  'Ngã một mình, nằm yên nên mất dấu': { alert: true, make: r => { const a = P(r).wander(10).fall(r.range(1.9, 2.9)); a.stay(45); a.weakStill = true; return { p: [a] }; } },
  'Ngã, tín hiệu chập chờn': { alert: true, make: r => { const a = P(r).wander(10).fall(r.range(1.9, 2.9)); a.stay(45); return { p: [a], o: { stillLoss: 0.45, ghosts: 0.01 } }; } },
  'Ngã khi có người khác ngồi yên': { alert: true, make: r => { const a = P(r).wander(12).fall(r.range(1.9, 2.9)); a.stay(45); return { p: [a, P(r, 1.0, 3.3).stay(a.path.length * STEP)] }; } },
  'Ngã khi có người khác đi lại': { alert: true, make: r => { const a = P(r, 3.2, 2.8).wander(12, 0.6, [2.6, 2.0, 3.6, 3.2]).fall(r.range(1.9, 2.9)); a.stay(45); return { p: [a, P(r, 1.5, 1.2).wander(a.path.length * STEP, 0.6, [1.2, 0.8, 2.2, 1.6])] }; } },
  'Ngã, người nhà chạy tới đỡ': { alert: true, make: r => { const a = P(r).wander(10).fall(r.range(1.9, 2.9)); a.stay(45); const b = new Person(r, 4.4, 0.6); b.absent(a.fallEnd * STEP + r.range(6, 10)); b.go(a.x + 0.3, a.y, 1.2).stay(35); return { p: [a, b] }; } },
  'Đi lại bình thường': { alert: false, make: r => ({ p: [P(r).wander(60, 0.8)], o: { ghosts: 0.01 } }) },
  'Hai người đi lại, cắt ngang nhau': { alert: false, make: r => ({ p: [P(r).wander(60, 0.8), P(r).wander(60, 0.7)] }) },
  'Đi nhanh rồi đứng yên': { alert: false, make: r => { const a = P(r); for (let i = 0; i < 4; i++) a.go(i % 2 ? 1.9 : 3.3, r.range(1.2, 2.8), 1.4).stay(12); return { p: [a] }; } },
  'Vào giường ngủ, trở mình': { alert: false, make: r => { const a = P(r).wander(8).go(1.0, 1.5, 0.7).stay(15); for (let i = 0; i < 3; i++) a.go(1 + r.gauss(0.15), 1.5 + r.gauss(0.2), 0.8).stay(10); a.weakStill = r.chance(0.5); return { p: [a] }; } },
  'Nằm phịch xuống giường': { alert: false, make: r => { const a = P(r, 2.0, 1.5).wander(8, 0.7, [2.0, 1.2, 2.6, 2.0]).go(2.0, 1.5, 0.7).go(1.0, 1.5, 2.0).stay(40); a.weakStill = r.chance(0.5); return { p: [a] }; } },
  'Vấp rồi đứng dậy đi tiếp': { alert: false, make: r => { const a = P(r).wander(8).fall(r.range(1.9, 2.5)); a.stay(r.range(1, 4)).wander(30); return { p: [a] }; } },
  'Đi ra khỏi phòng': { alert: false, make: r => { const a = P(r).wander(8).go(4.3, 0.75, r.range(0.8, 1.4)); a.absent(40); return { p: [a] }; } },
  'Khách vào chơi rồi về': { alert: false, make: r => { const a = P(r, 1.0, 3.3).stay(60), b = new Person(r, 4.3, 0.75); b.absent(5).go(2.6, 2.2, 0.9).wander(25).go(4.3, 0.75, 1.0).absent(25); return { p: [a, b] }; } },
  'Phòng trống có nhiễu bóng ma': { alert: false, make: r => { const a = P(r); a.absent(60); return { p: [a], o: { ghosts: 0.04 } }; } },
  'Đi ra ngoài góc quét': { alert: false, make: r => { const a = P(r).wander(8).go(4.6, 1.15, 1.0).go(4.8, 0.95, 0.8).stay(30); return { p: [a] }; } },
  // Lỗi do radar thật phát hiện ngày 26/12: đi vào vùng dễ té rồi bước ra khỏi tầm radar.
  'Qua nhà vệ sinh rồi ra khỏi tầm': { alert: false, make: r => { const a = P(r).wander(8).go(4.0, 2.9, 0.9); a.go(...r.pick([[6.2, 3.2], [4.4, 5.2], [5.8, 4.8]]), r.range(0.8, 1.5)); a.absent(40); return { p: [a], o: { edgeJitter: 0.1 } }; } },
  'Bước vội qua nhà vệ sinh rồi mất dấu': { alert: false, make: r => { const a = P(r).wander(8).go(3.7, 2.7, 0.7); a.go(...r.pick([[5.6, 3.2], [4.2, 4.9], [4.5, 3.4]]), r.range(1.7, 2.3)); a.absent(40); return { p: [a], o: { edgeJitter: 0.1 } }; } },
  'Ra khỏi tầm, radar giữ điểm cuối 1 giây': { alert: false, make: r => { const a = P(r).wander(8).go(3.7, 2.7, 0.7).go(...r.pick([[4.9, 3.1], [4.2, 3.9]]), r.range(1.4, 2.2)); a.absent(40); return { p: [a], o: { hold: 1 } }; } },
  'Ra khỏi tầm rồi quay lại ngay': { alert: false, make: r => { const a = P(r).wander(8).go(4.0, 2.9, 0.9).go(5.8, 3.3, r.range(1, 2)); a.absent(r.range(3, 7)).go(3.9, 2.7, 1).wander(25); return { p: [a], o: { edgeJitter: 0.1 } }; } },
  'Ngã trong nhà vệ sinh, 1,5 đến 4 giây sau mất dấu': { alert: true, make: r => { const a = P(r).wander(8).go(3.2, 2.2, 0.7); a.stay(1).go(4.1 + r.gauss(0.1), 3.1 + r.gauss(0.1), r.range(2.1, 2.7)); a.fallEnd = a.path.length; a.stay(r.range(1.5, 4)).absent(40); return { p: [a] }; } },
  'Ngã trong nhà vệ sinh, radar vẫn thấy': { alert: true, make: r => { const a = P(r).wander(8).go(3.2, 2.2, 0.7); a.stay(1).go(4.1 + r.gauss(0.1), 3.1 + r.gauss(0.1), r.range(2.1, 2.7)); a.fallEnd = a.path.length; a.stay(40); return { p: [a] }; } },
  'Ngồi phịch xuống ghế CHƯA khai báo': { alert: null, make: r => { const a = P(r).wander(8).fall(r.range(1.8, 2.2)); a.stay(40); return { p: [a] }; } },
  'Trượt ngã chậm (khoảng 1,2 m/s)': { alert: null, make: r => { const a = P(r).wander(8).fall(r.range(1.0, 1.4)); a.stay(45); return { p: [a] }; } },

  // ---- Bộ mở rộng của bản 3.0. Bộ phía trên giữ nguyên để so sánh công bằng với bản 2.1. ----
  'Té từ giường xuống sàn': { set: 'moi', alert: true, make: r => { const a = P(r).wander(6).go(1.5, 1.6, 0.7).stay(15); lunge(r, a, r.range(2.5, 2.8), 1.6 + r.gauss(0.2), r.range(1.9, 2.6)); a.stay(45); return { p: [a] }; } },
  'Té sát tường': { set: 'moi', alert: true, make: r => { const a = P(r, 2.8, 2.6).wander(8, 0.7, [2.2, 2.0, 3.2, 2.9]).go(2.8, 2.7, 0.7); lunge(r, a, 2.8 + r.gauss(0.15), r.range(3.65, 3.85), r.range(1.9, 2.7)); a.stay(45); return { p: [a] }; } },
  'Té rồi bò một đoạn, nằm lại': { set: 'moi', alert: true, make: r => { const a = P(r, 2.5, 1.6).wander(8, 0.7, [2.1, 1.2, 2.9, 2.0]).fall(r.range(1.9, 2.8)); a.stay(r.range(1.5, 3)).go(a.x + r.range(-0.3, 0.3), a.y + 0.35, 0.2).stay(45); return { p: [a] }; } },
  'Té khi có hai người khác (ba người)': { set: 'moi', alert: true, make: r => { const a = P(r, 3.2, 2.8).wander(12, 0.6, [2.7, 2.2, 3.6, 3.2]).fall(r.range(1.9, 2.8)); a.stay(45); const n = a.path.length * STEP; return { p: [a, P(r, 1.0, 3.3).stay(n), P(r, 1.6, 1.2).wander(n, 0.6, [1.2, 0.8, 2.1, 1.5])] }; } },
  'Té, mạng chập chờn (firmware cũ)': { set: 'moi', alert: true, make: r => { const a = P(r).wander(10).fall(r.range(1.9, 2.9)); a.stay(45); return { p: [a], o: { netGaps: 0.03 } }; } },
  'Đi lại, mạng chập chờn (firmware cũ)': { set: 'moi', alert: false, make: r => ({ p: [P(r).wander(60, 0.8)], o: { netGaps: 0.03 } }) },
  'Cúi nhặt đồ': { set: 'moi', alert: false, make: r => { const a = P(r).wander(8); for (let i = 0; i < 4; i++) { const x = a.x, y = a.y; a.go(x + r.gauss(0.1), y + 0.35, r.range(0.7, 1.1)).stay(r.range(1, 4)).go(x, y, 0.7).stay(r.range(2, 10)); } return { p: [a] }; } },
  'Ngồi bệt xuống sàn từ tốn': { set: 'moi', alert: false, make: r => { const a = P(r).wander(8).go(2.6, 2.0, 0.7).stay(1); lunge(r, a, 2.6 + r.gauss(0.1), 2.35, r.range(0.7, 1.0)); a.stay(50); return { p: [a] }; } },
  'Tập thể dục rồi đứng nghỉ': { set: 'moi', alert: false, make: r => { const a = P(r, 2.5, 2.0).stay(4); for (let i = 0; i < 24; i++) lunge(r, a, i % 2 ? 2.2 : 2.8, 2.0 + r.gauss(0.05), r.range(1.0, 1.5)); a.stay(30); return { p: [a] }; } },
  'Trẻ con chạy rồi dừng ngắn': { set: 'moi', alert: false, make: r => { const a = P(r); for (let i = 0; i < 14; i++) a.go(r.range(1.9, 3.4), r.range(1.0, 3.2), r.range(1.8, 2.6)).stay(r.range(0.5, 3)); return { p: [a] }; } },
  'Quạt quay trong vùng bỏ qua': { set: 'moi', alert: false, make: r => { const a = P(r).wander(50, 0.7, [1.9, 1.6, 2.6, 3.0]), f = new Person(r, 3.2, 0.5); while (f.path.length < 500) f.path.push({ x: 3.2 + r.range(-0.2, 0.2), y: 0.5 + r.range(-0.2, 0.2) }); return { p: [a, f] }; } },
  'Rèm bay gần tường, phòng trống': { set: 'moi', alert: false, make: r => { const f = new Person(r, 4.5, 1.8); f.absent(4); for (let i = 0; i < 6; i++) { const n = r.range(20, 80), k = r.range(1.5, 4); for (let j = 0; j < n; j++) f.path.push({ x: 4.5 + 0.18 * Math.sin(j * STEP * k), y: 1.8 + 0.12 * Math.sin(j * STEP * k * 0.7) }); f.absent(r.range(2, 6)); } return { p: [f] }; } },
  'Người thân đỡ dậy ngay': { set: 'moi', alert: false, make: r => { const a = P(r).wander(8).fall(r.range(1.9, 2.6)), b = new Person(r, a.x + 1.2, a.y - 0.6); b.stay(a.path.length * STEP).go(a.x + 0.5, a.y, 1.2).stay(1.5); a.stay(b.path.length * STEP - a.path.length * STEP); const tx = r.range(2.0, 2.4), ty = r.range(1.0, 1.4); a.go(tx, ty, 0.5).wander(25, 0.6, [1.9, 1.0, 2.6, 1.8]); b.go(tx + 0.6, ty, 0.5).wander(25, 0.6, [2.6, 1.0, 3.3, 1.8]); return { p: [a, b] }; } },
  'Đi ra ngoài lúc đang nhanh, quay lại sau 20 giây': { set: 'moi', alert: false, make: r => { const a = P(r).wander(8).go(4.4, 0.6, r.range(1.3, 1.8)); a.absent(20).go(3.4, 1.4, 1.0).wander(20); return { p: [a] }; } },
  'Té rồi mất dấu ngay lập tức': { set: 'moi', alert: null, make: r => { const a = P(r).wander(10).fall(r.range(1.9, 2.8)); a.absent(40); return { p: [a] }; } },
  'Thú nuôi phóng rồi nằm': { set: 'moi', alert: null, make: r => { const a = P(r); for (let i = 0; i < 5; i++) a.go(r.range(1.9, 3.4), r.range(1.0, 3.2), r.range(1.8, 3.0)).stay(r.range(3, 15)); return { p: [a] }; } }
};
/** Lao tới một điểm cho trước theo đúng hình dạng vận tốc của cú té: tăng tốc rồi dừng gấp. */
function lunge(r, person, x, y, peak) {
  const x0 = person.x, y0 = person.y, d = Math.hypot(x - x0, y - y0) || 0.01;
  const n = Math.max(3, Math.round(d / (peak * 0.72) / STEP)), w = [];
  let sum = 0; for (let i = 1; i <= n; i++) { sum += Math.sin(Math.PI * i / n * 0.85); w.push(sum); }
  for (const k of w) person.path.push({ x: x0 + (x - x0) * k / sum, y: y0 + (y - y0) * k / sum });
  person.x = x; person.y = y; person.fallEnd = person.path.length; return person;
}
/** Khung bằng null nghĩa là máy tính không nhận được gì ở nhịp đó (mạng khựng), khác với "radar không thấy ai" (mảng rỗng). */
function build(name, seed) {
  const r = rng(seed), scenario = SCENARIOS[name], { p, o } = scenario.make(r), list = frames(r, p, o);
  if (o?.netGaps) for (let k = 0; k < list.length; k++) if (r.chance(o.netGaps)) { const n = Math.round(r.range(3, 9)); for (let j = 0; j < n && k < list.length; j++) list[k++] = null; }
  return { frames: list, fallAt: scenario.alert !== false && p[0].fallEnd ? p[0].fallEnd * STEP : null };
}
module.exports = { SCENARIOS, build, STEP };
