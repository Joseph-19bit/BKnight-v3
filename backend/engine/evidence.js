const { dist, median, clamp01 } = require('./geometry');

/** Vận tốc tại một thời điểm bằng hồi quy tuyến tính trên các điểm trong ±200 ms: ít bị nhiễu hơn lấy hiệu hai điểm. */
function slopeAt(points, at, half = 210) {
  const w = points.filter(p => Math.abs(p.tsMs - at) <= half);
  if (w.length < 3) return null;
  const n = w.length, mt = w.reduce((a, p) => a + p.tsMs, 0) / n, mx = w.reduce((a, p) => a + p.x, 0) / n, my = w.reduce((a, p) => a + p.y, 0) / n;
  let tt = 0, tx = 0, ty = 0;
  for (const p of w) { const dt = (p.tsMs - mt) / 1000; tt += dt * dt; tx += dt * (p.x - mx); ty += dt * (p.y - my); }
  return tt ? { vx: tx / tt, vy: ty / tt } : null;
}

/** Bỏ các khung mà tọa độ nhảy vọt rồi trở lại: ở xa cả khung trước lẫn khung sau, trong khi hai khung đó gần nhau. */
function withoutJumps(points) {
  return points.filter((p, i) => {
    const a = points[i - 1], b = points[i + 1];
    return !a || !b || dist(a, b) > 0.35 || Math.min(dist(p, a), dist(p, b)) <= 0.4;
  });
}

/**
 * Bước 3: nhìn lại cả đoạn chuyển động quanh lúc tăng tốc và rút ra vài con số dễ hiểu.
 * Doppler chỉ đo thành phần hướng về phía radar nên chỉ dùng cho thành phần đó, phần ngang lấy từ tọa độ.
 */
function measureMotion(history, spikeAt, radar = null) {
  const points = withoutJumps(history.filter(p => p.tsMs >= spikeAt - 2200 && p.tsMs <= spikeAt + 1300));
  if (points.length < 5) return null;
  // Mạng chậm thì khung thưa hơn: nới cửa sổ hồi quy để vẫn có đủ điểm.
  const steps = points.slice(1).map((p, i) => p.tsMs - points[i].tsMs), half = Math.max(210, median(steps) * 1.1);
  const useDoppler = radar && points.filter(p => p.doppler > 0.15).length >= 3;
  const speeds = [];
  if (median(steps) > 170) {
    // Mạng chậm, dưới 6 khung mỗi giây: hồi quy sẽ san phẳng cú té, nên lấy vận tốc giữa hai khung liền nhau.
    for (let i = 1; i < points.length; i++) if (steps[i - 1] < 250 * 1.4) speeds.push({ tsMs: (points[i].tsMs + points[i - 1].tsMs) / 2, v: dist(points[i], points[i - 1]) / (steps[i - 1] / 1000), x: (points[i].x + points[i - 1].x) / 2, y: (points[i].y + points[i - 1].y) / 2 });
  } else for (const p of points) {
    const s = slopeAt(points, p.tsMs, half);
    if (!s) continue;
    let speed = Math.hypot(s.vx, s.vy);
    if (useDoppler) {
      const d = Math.hypot(p.x - radar.x, p.y - radar.y) || 1, ux = (p.x - radar.x) / d, uy = (p.y - radar.y) / d;
      const near = points.filter(q => Math.abs(q.tsMs - p.tsMs) <= half * 0.55).map(q => q.doppler);
      const radial = (Math.abs(s.vx * ux + s.vy * uy) + median(near)) / 2, across = Math.abs(-s.vx * uy + s.vy * ux);
      speed = Math.hypot(radial, across);
    }
    speeds.push({ tsMs: p.tsMs, v: speed, x: p.x, y: p.y });
  }
  // Khung bị thiếu giữa cú té: lấy vận tốc trung bình bắc qua chỗ thiếu. Số này chỉ có thể thấp hơn thực tế.
  for (let i = 1; i < points.length; i++) {
    const dt = points[i].tsMs - points[i - 1].tsMs;
    if (dt >= Math.max(250, median(steps) * 1.6) && dt <= 1100) speeds.push({ tsMs: (points[i].tsMs + points[i - 1].tsMs) / 2, v: dist(points[i], points[i - 1]) / (dt / 1000), x: points[i].x, y: points[i].y });
  }
  speeds.sort((a, b) => a.tsMs - b.tsMs);
  if (speeds.length < 4) return null;
  // Đỉnh vận tốc phải nằm sát lúc nảy sinh nghi ngờ, không lấy của một lần đi nhanh khác.
  const near = speeds.filter(s => s.tsMs >= spikeAt - 700 && s.tsMs <= spikeAt + 500);
  if (!near.length) return null;
  const top = near.reduce((a, s) => (s.v > a.v ? s : a)), i0 = speeds.indexOf(top), floor = Math.max(0.5, top.v * 0.55);
  let a = i0, b = i0;
  while (a > 0 && speeds[a - 1].v >= floor && speeds[a].tsMs - speeds[a - 1].tsMs <= 600) a--;
  while (b < speeds.length - 1 && speeds[b + 1].v >= floor && speeds[b + 1].tsMs - speeds[b].tsMs <= 600) b++;
  // Nội suy đúng lúc vượt qua mức sàn, để thời lượng không bị làm tròn theo nhịp khung.
  const cross = (inside, outside) => outside ? inside.tsMs + (outside.tsMs - inside.tsMs) * clamp01((inside.v - floor) / Math.max(0.01, inside.v - outside.v)) : inside.tsMs;
  const from = cross(speeds[a], speeds[a - 1]), to = cross(speeds[b], speeds[b + 1]);
  const before = speeds.filter(s => s.tsMs < from - 100 && s.tsMs >= from - 1150).map(s => s.v);
  return { peakMps: top.v, burstMs: Math.round(to - from), beforeMps: before.length ? median(before) : 0, movedM: dist(speeds[a], speeds[b]) };
}

/**
 * Bước 4: điểm nghi ngờ 0 đến 100, cộng từ nhiều dấu hiệu thay vì một ngưỡng cứng.
 * Mỗi dấu hiệu kèm một câu tiếng thường để người nhà hiểu vì sao hệ thống báo.
 */
function scoreMotion(m) {
  if (!m) return { score: 0, parts: [], text: 'Không đủ dữ liệu quanh lúc di chuyển nhanh' };
  const vn = (n, d = 1) => n.toFixed(d).replace('.', ',');
  const parts = [
    { key: 'speed', points: 55 * clamp01((m.peakMps - 1.1) / 0.75), text: `di chuyển nhanh tới ${vn(m.peakMps)} m/s` },
    { key: 'short', points: 30 * clamp01((900 - m.burstMs) / 350), text: `chỉ kéo dài khoảng ${vn(m.burstMs / 1000)} giây rồi dừng gấp` },
    { key: 'sudden', points: 15 * clamp01((m.peakMps - m.beforeMps - 0.3) / 1.0), text: `trước đó chậm hơn nhiều (${vn(m.beforeMps)} m/s)` }
  ].map(p => ({ ...p, points: Math.round(p.points) }));
  const score = parts.reduce((s, p) => s + p.points, 0);
  const said = parts.filter(p => p.points >= 8).map(p => p.text);
  return { score, parts, measured: m, text: said.length ? 'Có người ' + said.join(', ') : 'Chuyển động chưa giống té' };
}

module.exports = { measureMotion, scoreMotion, slopeAt };
