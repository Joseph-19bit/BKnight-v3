const { quantile } = require('./geometry');

/**
 * Gợi ý sơ đồ phòng từ việc đi thử. Dữ liệu vào là tọa độ thô của radar (mét, gốc tại radar, y hướng ra trước mặt radar).
 *  - empty: phòng trống. Chấm nào còn hiện là nhiễu (quạt, rèm) → gợi ý vùng bỏ qua.
 *  - walls: đi men theo tường → gợi ý kích thước, vị trí và hướng radar.
 *  - door: đứng ở cửa vài giây → gợi ý vùng cửa.
 * Chỉ là gợi ý: người dùng xem lại rồi mới lưu.
 */
const round = (n, step = 0.05) => Math.round(n / step) * step;
const tidy = n => Number(n.toFixed(2));
const BODY_M = 0.25; // người đi men tường vẫn cách tường khoảng 25 cm

const turn = (p, a) => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });
function box(points, trim) {
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  return { left: quantile(xs, trim), right: quantile(xs, 1 - trim), top: quantile(ys, trim), bottom: quantile(ys, 1 - trim) };
}

function suggestRoom(walls) {
  if (walls.length < 60) return { problem: 'Chưa đủ dữ liệu. Hãy đi chậm men theo tường ít nhất 20 giây, trong tầm nhìn của radar.' };
  // Thử mọi góc từ -45 đến 45 độ, chọn góc mà hình chữ nhật ôm sát đường đi nhất: đó là hướng của tường.
  let best = null;
  for (let deg = -45; deg <= 45; deg += 1) {
    const b = box(walls.map(p => turn(p, deg * Math.PI / 180)), 0.02), area = (b.right - b.left) * (b.bottom - b.top);
    if (!best || area < best.area - 1e-6 || (Math.abs(area - best.area) < 0.05 * best.area && Math.abs(deg) < Math.abs(best.deg))) best = { deg, area, b };
  }
  const { b, deg } = best, left = Math.min(b.left - BODY_M, 0), top = Math.min(b.top - BODY_M, 0); // radar nằm trên tường nên luôn thuộc phòng
  const width = Math.max(b.right + BODY_M, 0) - left, height = Math.max(b.bottom + BODY_M, 0) - top;
  if (width < 1 || height < 1) return { problem: 'Vùng đi thử quá nhỏ. Hãy đi hết các góc phòng mà radar nhìn thấy.' };
  if (width > 12 || height > 12) return { problem: 'Kết quả lớn bất thường, có thể do nhiễu. Hãy tắt quạt, chỉ để một người trong phòng rồi thử lại.' };
  return { width_m: tidy(round(width)), height_m: tidy(round(height)), radar_x: tidy(round(-left)), radar_y: tidy(round(-top)), radar_deg: deg };
}

const toRoom = (p, room) => { const q = turn(p, room.radar_deg * Math.PI / 180); return { x: q.x + room.radar_x, y: q.y + room.radar_y }; };
function square(center, half, room) {
  const x0 = Math.max(0, center.x - half), x1 = Math.min(room.width_m, center.x + half), y0 = Math.max(0, center.y - half), y1 = Math.min(room.height_m, center.y + half);
  return x1 - x0 < 0.2 || y1 - y0 < 0.2 ? null : [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(p => p.map(tidy));
}
function suggestDoor(door, room) {
  if (door.length < 20) return null;
  const c = { x: quantile(door.map(p => toRoom(p, room).x), 0.5), y: quantile(door.map(p => toRoom(p, room).y), 0.5) };
  // Dán vùng cửa vào bức tường gần nhất.
  const gaps = [['left', c.x], ['right', room.width_m - c.x], ['top', c.y], ['bottom', room.height_m - c.y]].sort((a, b) => a[1] - b[1]), wall = gaps[0][0], deep = 0.8, half = 0.5;
  const vertical = wall === 'left' || wall === 'right', at = wall === 'left' ? deep / 2 : wall === 'right' ? room.width_m - deep / 2 : wall === 'top' ? deep / 2 : room.height_m - deep / 2;
  const x = vertical ? at : c.x, y = vertical ? c.y : at, hx = vertical ? deep / 2 : half, hy = vertical ? half : deep / 2;
  const x0 = Math.max(0, x - hx), x1 = Math.min(room.width_m, x + hx), y0 = Math.max(0, y - hy), y1 = Math.min(room.height_m, y + hy);
  return { name: 'Cửa ra vào', polygon: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(p => p.map(tidy)) };
}
/** Gom các chấm xuất hiện khi phòng trống thành cụm; cụm nào hiện đủ nhiều thì là nguồn nhiễu. */
function suggestNoise(empty, frames, room) {
  const clusters = [];
  for (const p of empty.map(q => toRoom(q, room))) {
    const c = clusters.find(k => Math.hypot(k.x - p.x, k.y - p.y) < 0.6);
    if (c) { c.n++; c.x += (p.x - c.x) / c.n; c.y += (p.y - c.y) / c.n; } else clusters.push({ ...p, n: 1 });
  }
  return clusters.filter(c => c.n >= Math.max(8, frames * 0.08)).sort((a, b) => b.n - a.n).slice(0, 3).map(c => square(c, 0.4, room)).filter(Boolean).map((polygon, i) => ({ name: i ? `Nguồn nhiễu ${i + 1}` : 'Nguồn nhiễu', polygon }));
}

function suggestFromWalk({ empty = [], emptyFrames = 0, walls = [], door = [] }) {
  const room = suggestRoom(walls);
  if (room.problem) return room;
  return { room, door: suggestDoor(door, room), noise: suggestNoise(empty, emptyFrames, room) };
}
module.exports = { suggestFromWalk, toRoom };
