import { h, fill } from '../app/dom.js';
import { bounds } from './radar_canvas.js';

const S = (tag, props, ...c) => h(tag, { ns: true, ...props }, ...c);
const CM = 100; // trong ảnh, 1 mét = 100 đơn vị
export const roleOf = z => z.zone_role ?? z.zone_type ?? null;
const ROLE_CLASS = { REST_ZONE: 'rest', HIGH_RISK_ZONE: 'risk', EXIT_ZONE: 'exit', IGNORE_ZONE: 'ignore' };

/** Vùng LD2450 nhìn thấy: xa 6 m, mỗi bên 60 độ. Góc 90 là quay vào phòng. */
function coverage(sensor) {
  const mid = (sensor.angle_deg ?? 90) * Math.PI / 180, points = [[sensor.x_m, sensor.y_m]];
  for (let a = -60; a <= 60; a += 6) { const r = mid + a * Math.PI / 180; points.push([sensor.x_m + Math.cos(r) * 6, sensor.y_m + Math.sin(r) * 6]); }
  return points.map(([x, y]) => `${(x * CM).toFixed(0)},${(y * CM).toFixed(0)}`).join(' ');
}
/** Chia tên thành các dòng vừa bề ngang của vật. */
function wrap(name, width, perChar) {
  const max = Math.max(3, Math.floor(width / perChar)), lines = ['']; 
  for (const word of String(name).split(/\s+/)) { const next = (lines.at(-1) + ' ' + word).trim(); if (next.length <= max || !lines.at(-1)) lines[lines.length - 1] = next; else lines.push(word); }
  return lines.map(l => (l.length > max + 1 ? l.slice(0, max) + '…' : l));
}

/**
 * Căn phòng nhìn từ trên xuống, vẽ bằng SVG. Đốm đèn di chuyển bằng CSS transform nên mượt cả trên máy yếu,
 * và sơ đồ phòng chỉ vẽ lại khi thật sự thay đổi.
 */
export class RoomMap {
  constructor({ label = 'Sơ đồ phòng', small = false } = {}) {
    this.small = small; this.people = new Map(); this.unit = 1;
    this.plan = S('g', { class: 'plan' }); this.trails = S('g', { class: 'trails' }); this.dots = S('g', { class: 'dots' }); this.over = S('g', { class: 'over' });
    this.svg = h('svg', { class: 'room-map', role: 'img', 'aria-label': label, preserveAspectRatio: 'xMidYMid meet' }, S('defs', {}, ['lamp', 'hot'].map(id => S('radialGradient', { id: id + '-glow' }, S('stop', { offset: '0', class: id + '-0' }), S('stop', { offset: '1', class: id + '-1' })))), this.plan, this.trails, this.dots, this.over);
    this.node = h('div', { class: 'map-frame' }, this.svg);
    new ResizeObserver(() => this.measure()).observe(this.node);
  }

  setPlan({ room, zones = [], objects = [], sensors = [], background = null }) {
    const key = JSON.stringify([room.width_m, room.height_m, zones, objects, sensors, background?.length]);
    if (key === this.key) return; this.key = key; this.data = { room, zones, objects, sensors, background }; this.drawPlan();
  }
  drawPlan() {
    const { room, zones, objects, sensors, background } = this.data, w = room.width_m * CM, hgt = room.height_m * CM, m = this.small ? 6 : 14;
    this.svg.setAttribute('viewBox', `${-m} ${-m} ${w + 2 * m} ${hgt + 2 * m}`); this.width = w + 2 * m;
    this.node.style.setProperty('--ratio', (w + 2 * m) / (hgt + 2 * m));
    const clip = 'c' + Math.random().toString(36).slice(2);
    fill(this.plan, S('clipPath', { id: clip }, S('rect', { width: w, height: hgt })), S('rect', { class: 'floor', width: w, height: hgt }),
      background && S('image', { href: background, width: w, height: hgt, preserveAspectRatio: 'none', class: 'photo' }),
      S('g', { 'clip-path': `url(#${clip})` }, sensors.map(s => S('polygon', { class: 'coverage', points: coverage(s) }))),
      [...zones, ...objects].filter(z => z.polygon?.length > 2).map(z => this.drawItem(z)),
      S('rect', { class: 'wall', width: w, height: hgt }), sensors.map(s => this.drawSensor(s)));
    this.measure();
  }
  drawItem(z) { return S('g', { class: 'item ' + (ROLE_CLASS[roleOf(z)] || 'plain') }, S('polygon', { points: z.polygon.map(p => p.map(v => v * CM).join(',')).join(' ') }), this.small ? null : S('text', { 'data-name': z.name, 'data-box': JSON.stringify(bounds(z.polygon)) })); }
  drawSensor(s) { return S('g', { class: 'sensor', transform: `translate(${s.x_m * CM} ${s.y_m * CM})` }, S('circle', { r: 6 })); }

  /** Giữ chữ và nét vẽ luôn cùng cỡ trên màn hình, dù phòng to hay nhỏ. */
  measure() {
    const px = this.svg.clientWidth; if (!px || !this.width) return;
    const box = this.svg.viewBox.baseVal, unit = Math.max(box.width / this.svg.clientWidth, box.height / this.svg.clientHeight); this.unit = unit; this.svg.style.setProperty('--u', unit);
    for (const t of this.plan.querySelectorAll('text[data-name]')) {
      const b = JSON.parse(t.dataset.box), size = 12.5 * unit, lines = wrap(t.dataset.name, (b.right - b.x) * CM - 10 * unit, size * 0.56).slice(0, Math.max(1, Math.floor(((b.bottom - b.y) * CM - 4 * unit) / (size * 1.25))));
      fill(t, lines.map((line, i) => S('tspan', { x: b.x * CM + 6 * unit, y: b.y * CM + size * (1.15 + i * 1.25) }, line)));
    }
    if (this.last) this.setPeople(...this.last);
  }

  /** people: từ fsm.people. spot: chỗ cần tới khi có cảnh báo. */
  setPeople(people = [], { alarm = false, spot = null } = {}) {
    this.last = [people, { alarm, spot }]; const seen = new Set();
    for (const p of people) {
      seen.add(p.id); let d = this.people.get(p.id);
      if (!d) { d = { g: S('g', { class: 'person' }, S('circle', { class: 'glow', r: 1 }), S('circle', { class: 'core', r: 1 }), S('g', { class: 'tag' }, S('rect', {}), S('text', {}))), path: S('polyline', { class: 'trail' }) }; this.people.set(p.id, d); this.dots.append(d.g); this.trails.append(d.path); }
      const hot = alarm && p.focus, words = hot ? 'Nghi té ở đây' : p.state !== 'NORMAL' ? 'Đang để ý' : p.lost ? 'Tạm mất dấu' : '';
      d.g.setAttribute('class', 'person' + (hot ? ' hot' : '') + (p.lost ? ' lost' : ''));
      d.g.style.transform = `translate(${(p.x * CM).toFixed(1)}px, ${(p.y * CM).toFixed(1)}px)`;
      d.path.setAttribute('points', (p.trail || []).map(([x, y]) => `${(x * CM).toFixed(0)},${(y * CM).toFixed(0)}`).join(' ')); d.path.classList.toggle('hot', hot);
      this.tag(d.g.lastChild, words, p.x * CM, p.y * CM);
    }
    for (const [id, d] of this.people) if (!seen.has(id)) { d.g.remove(); d.path.remove(); this.people.delete(id); }
    // Có cảnh báo mà radar không còn thấy người: vẫn chỉ đúng chỗ cần tới.
    const showSpot = alarm && spot && !people.some(p => p.focus);
    fill(this.over, showSpot && S('g', { class: 'person hot spot', transform: `translate(${spot.x * CM} ${spot.y * CM})` }, S('circle', { class: 'glow', r: 1 }), S('circle', { class: 'ring', r: 1 }), S('g', { class: 'tag' }, S('rect', {}), S('text', {}))));
    if (showSpot) this.tag(this.over.querySelector('.tag'), 'Thấy lần cuối ở đây', spot.x * CM, spot.y * CM);
  }
  /** Nhãn luôn nằm trọn trong khung, kể cả khi người ở sát tường. */
  tag(g, words, x, y) {
    g.style.display = words ? '' : 'none'; if (!words) return;
    const u = this.unit, [rect, text] = g.children, below = y < 60 * u; if (text.textContent !== words) text.textContent = words;
    const w = words.length * 7.6 * u + 14 * u, top = below ? 18 * u : -44 * u, box = this.svg.viewBox.baseVal, mid = Math.max(box.x + w / 2 - x, Math.min(box.x + box.width - w / 2 - x, 0));
    for (const [k, v] of [['x', mid - w / 2], ['y', top], ['width', w], ['height', 25 * u]]) rect.setAttribute(k, v);
    text.setAttribute('x', mid); text.setAttribute('y', top + 17.5 * u);
  }
}
