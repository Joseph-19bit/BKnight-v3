/** Phép tính khi kéo, đổi cỡ đồ đạc trên sơ đồ phòng. Đơn vị là mét. */
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const round = v => Math.round(v * 100) / 100;
export const bounds = polygon => { const xs = polygon.map(p => p[0]), ys = polygon.map(p => p[1]); return { x: Math.min(...xs), y: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }; };

export function moveZone(polygon, dx, dy, width, height, resize = false) {
  const { x, y, right, bottom } = bounds(polygon);
  if (resize) {
    const w = right - x, h = bottom - y;
    if (!w || !h) return polygon;
    const sx = clamp(right + dx, Math.min(right, x + .25), width) - x, sy = clamp(bottom + dy, Math.min(bottom, y + .25), height) - y;
    return polygon.map(([a, b]) => [round(x + (a - x) * sx / w), round(y + (b - y) * sy / h)]);
  }
  dx = clamp(dx, -x, width - right); dy = clamp(dy, -y, height - bottom);
  return polygon.map(([a, b]) => [round(a + dx), round(b + dy)]);
}
/** Tới gần tường trong 15 cm thì dán hẳn vào tường. */
export function snapToWalls(polygon, width, height, near = 0.15) {
  const b = bounds(polygon), dx = b.x < near ? -b.x : width - b.right < near ? width - b.right : 0, dy = b.y < near ? -b.y : height - b.bottom < near ? height - b.bottom : 0;
  return dx || dy ? moveZone(polygon, dx, dy, width, height) : polygon;
}
export function rotateRect(polygon, width, height) {
  const b = bounds(polygon), w = Math.min(b.bottom - b.y, width), h = Math.min(b.right - b.x, height), x = clamp((b.x + b.right - w) / 2, 0, width - w), y = clamp((b.y + b.bottom - h) / 2, 0, height - h);
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(p => p.map(round));
}
