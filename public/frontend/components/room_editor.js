import { h, fill, field, input, select, button, toast } from '../app/dom.js';
import { RoomMap, roleOf } from './room_map.js';
import { bounds, moveZone, snapToWalls, rotateRect } from './radar_canvas.js';

const CM = 100;
export const PRESETS = [
  ['Giường', 'BED', 'REST_ZONE', 1.6, 2], ['Ghế', 'CHAIR', 'REST_ZONE', 0.8, 0.8], ['Cửa', 'DOOR', 'EXIT_ZONE', 0.9, 0.6], ['Nhà vệ sinh', 'TOILET', 'HIGH_RISK_ZONE', 1.5, 1.5], ['Quạt', 'FAN', 'IGNORE_ZONE', 0.6, 0.6], ['Rèm', 'CURTAIN', 'IGNORE_ZONE', 1.4, 0.3], ['Đồ khác', 'OTHER', null, 1, 0.6]
];
const ROLES = [['REST_ZONE', 'Chỗ nghỉ, không báo'], ['HIGH_RISK_ZONE', 'Chỗ dễ té'], ['EXIT_ZONE', 'Cửa ra vào'], ['IGNORE_ZONE', 'Bỏ qua, vì gây nhiễu'], ['', 'Không ảnh hưởng gì']];
const WARN = { HIGH_RISK_ZONE: 'Ở yên trong vùng này thì được nhắc sớm hơn chỗ khác.', EXIT_ZONE: 'Biến mất khỏi radar ở đây nghĩa là đã đi ra ngoài, không phải té.', '': 'Chỉ để nhìn bản đồ cho dễ.', IGNORE_ZONE: 'Người đứng trong vùng này cũng bị bỏ qua. Vẽ thật sát quạt hay rèm, đừng lấn ra lối đi.', REST_ZONE: 'Té đúng vào vùng này sẽ không được báo. Vẽ vừa khít giường, ghế.' };

/**
 * Sửa sơ đồ phòng bằng tay, chuột hay bàn phím. Vật tới gần tường thì tự dán vào, mọi thao tác hoàn tác được.
 * draft: { room, zones, objects, sensors }. Người gọi tự lưu.
 */
export class RoomEditor {
  constructor(draft, onChange = () => {}) {
    this.draft = structuredClone(draft); this.onChange = onChange; this.undoStack = []; this.redoStack = []; this.selected = null;
    this.map = new RoomMap({ label: 'Sơ đồ phòng đang sửa' }); this.map.node.classList.add('editing'); this.map.svg.removeAttribute('role');
    this.side = h('div', { class: 'item-panel' }); this.undoButton = button('Hoàn tác', () => this.undo()); this.redoButton = button('Làm lại', () => this.redo());
    this.node = h('div', { class: 'editor' }, h('div', { class: 'editor-map' }, this.map.node, h('div', { class: 'palette', role: 'group', 'aria-label': 'Thêm vào phòng' }, PRESETS.map(p => button('+ ' + p[0], () => this.addItem(p)))), h('div', { class: 'row' }, this.undoButton, this.redoButton)), this.side);
    const drawItem = this.map.drawItem.bind(this.map), drawSensor = this.map.drawSensor.bind(this.map);
    this.map.drawItem = z => this.makeActive(drawItem(z), z, z.name + (z.polygon ? this.sizeText(z) : '')); this.map.drawSensor = s => this.makeActive(drawSensor(s), s, 'Radar');
    this.map.svg.addEventListener('pointerdown', e => { if (e.target === this.map.svg || e.target.closest('.floor')) this.select(null); });
    this.render();
  }
  items() { return [...this.draft.zones, ...this.draft.objects]; }
  get size() { return [Number(this.draft.room.width_m), Number(this.draft.room.height_m)]; }
  sizeText(z) { const b = bounds(z.polygon), f = n => n.toFixed(1).replace('.', ','); return `, ${f(b.right - b.x)} x ${f(b.bottom - b.y)} mét`; }

  /* ---- Hoàn tác ---- */
  remember() { this.undoStack.push(JSON.stringify(this.draft)); if (this.undoStack.length > 60) this.undoStack.shift(); this.redoStack = []; }
  change(work) { this.remember(); work(); this.render(); this.onChange(); }
  swap(from, to) { if (!from.length) return; to.push(JSON.stringify(this.draft)); const index = this.items().indexOf(this.selected); this.draft = JSON.parse(from.pop()); this.selected = this.items()[index] || null; this.render(); this.onChange(); }
  undo() { this.swap(this.undoStack, this.redoStack); } redo() { this.swap(this.redoStack, this.undoStack); }

  /* ---- Chọn, kéo, bàn phím ---- */
  select(item, focus = false) { this.selected = item; this.render(); if (focus) this.map.svg.querySelector('.picked')?.focus(); }
  makeActive(g, item, label) {
    const isRadar = !item.polygon, picked = item === this.selected;
    g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button'); g.setAttribute('aria-label', label); g.setAttribute('aria-pressed', String(picked)); g.classList.toggle('picked', picked);
    if (isRadar) g.append(this.dot(0, 0, 'grab-area', 22));
    if (picked && !isRadar) { const b = bounds(item.polygon); g.append(this.dot(b.right * CM, b.bottom * CM, 'grab-area corner', 22), this.dot(b.right * CM, b.bottom * CM, 'corner-dot', 8)); }
    g.addEventListener('pointerdown', e => this.startDrag(e, item, e.target.classList.contains('corner') || e.target.classList.contains('corner-dot')));
    g.addEventListener('focus', () => { if (this.selected !== item && g.matches(':focus-visible')) this.select(item, true); });
    g.addEventListener('keydown', e => this.key(e, item));
    return g;
  }
  dot(x, y, cls, r) { const c = h('circle', { ns: true, cx: x, cy: y, class: cls }); c.style.r = `calc(${r}px * var(--u))`; return c; }

  startDrag(e, item, resize) {
    e.preventDefault(); e.stopPropagation(); const svg = this.map.svg, inverse = svg.getScreenCTM().inverse(), at = ev => { const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(inverse); return { x: p.x / CM, y: p.y / CM }; };
    if (this.selected !== item) this.select(item);
    const start = at(e), before = JSON.stringify(this.draft), origin = structuredClone(item), [w, hgt] = this.size; let moved = false;
    const move = ev => {
      const p = at(ev), dx = p.x - start.x, dy = p.y - start.y; if (!moved && Math.hypot(dx, dy) < 0.03) return; moved = true;
      if (item.polygon) { const next = moveZone(origin.polygon, dx, dy, w, hgt, resize); item.polygon = resize ? next : snapToWalls(next, w, hgt); } else this.placeRadar(item, origin.x_m + dx, origin.y_m + dy);
      this.draw();
    };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); if (moved) { this.undoStack.push(before); this.redoStack = []; this.onChange(); } this.render(); };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  /** Radar luôn nằm trên tường: tới gần tường nào thì dán vào tường đó. */
  placeRadar(s, x, y) { const [w, hgt] = this.size, c = (v, max) => Math.max(0, Math.min(max, v)), r = v => Math.round(v * 100) / 100; x = c(x, w); y = c(y, hgt); const gaps = [[x, () => { x = 0; }], [w - x, () => { x = w; }], [y, () => { y = 0; }], [hgt - y, () => { y = hgt; }]].sort((a, b) => a[0] - b[0]); if (gaps[0][0] < 0.4) gaps[0][1](); s.x_m = r(x); s.y_m = r(y); }
  key(e, item) {
    const step = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[e.key], [w, hgt] = this.size;
    if (step) { e.preventDefault(); this.selected = item; this.change(() => { if (item.polygon) item.polygon = moveZone(item.polygon, ...step, w, hgt, e.shiftKey); else { item.x_m = Math.max(0, Math.min(w, item.x_m + step[0])); item.y_m = Math.max(0, Math.min(hgt, item.y_m + step[1])); } }); this.map.svg.querySelector('.picked')?.focus(); }
    if ((e.key === 'Delete' || e.key === 'Backspace') && item.polygon) { e.preventDefault(); this.remove(item); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); }
  }

  addItem([name, type, role, width, deep]) {
    const [w, hgt] = this.size, iw = Math.min(width, w * 0.8), ih = Math.min(deep, hgt * 0.8), used = new Set(this.items().map(i => i.name)); let label = name; for (let n = 2; used.has(label); n++) label = name + ' ' + n;
    const shift = (this.items().length % 5) * 0.15, x = Math.min(w - iw, (w - iw) / 2 + shift), y = Math.min(hgt - ih, (hgt - ih) / 2 + shift), r = v => Math.round(v * 100) / 100;
    this.change(() => { const item = { name: label, object_type: type, zone_role: role, polygon: [[x, y], [x + iw, y], [x + iw, y + ih], [x, y + ih]].map(p => p.map(r)) }; this.draft.objects.push(item); this.selected = item; });
  }
  remove(item) { this.change(() => { this.draft.zones = this.draft.zones.filter(z => z !== item); this.draft.objects = this.draft.objects.filter(z => z !== item); this.selected = null; }); toast(`Đã xóa ${item.name}. Bấm "Hoàn tác" nếu lỡ tay.`); }

  /** Phòng đổi cỡ: kéo mọi thứ vào trong tường, để không có gì nằm ngoài phòng. */
  resizeRoom(width, height) {
    if (!(width >= 1 && width <= 20 && height >= 1 && height <= 20)) return false;
    this.change(() => { Object.assign(this.draft.room, { width_m: width, height_m: height }); for (const z of this.items()) { const b = bounds(z.polygon), w = Math.min(b.right - b.x, width), d = Math.min(b.bottom - b.y, height), sx = w / (b.right - b.x || 1), sy = d / (b.bottom - b.y || 1); z.polygon = moveZone(z.polygon.map(([x, y]) => [Math.min(b.x, width - w) + (x - b.x) * sx, Math.min(b.y, height - d) + (y - b.y) * sy]), 0, 0, width, height); } for (const s of this.draft.sensors) { s.x_m = Math.min(s.x_m, width); s.y_m = Math.min(s.y_m, height); } });
    return true;
  }

  /** Vật đang chọn nằm trên cùng, để luôn nắm được chấm đổi cỡ. */
  draw() { this.map.key = null; this.map.setPlan(this.draft); const picked = this.map.plan.querySelector('.picked'); if (picked) this.map.plan.append(picked); }
  render() {
    this.draw(); this.undoButton.disabled = !this.undoStack.length; this.redoButton.disabled = !this.redoStack.length;
    const z = this.selected, focused = this.side.contains(document.activeElement) ? document.activeElement.dataset.keep : null;
    if (!z) return void fill(this.side, h('p', { class: 'hint' }, 'Chạm vào một vật để sửa. Kéo để di chuyển, kéo chấm ở góc để đổi cỡ. Dùng bàn phím: Tab để chọn, phím mũi tên để dời, giữ Shift để đổi cỡ, Delete để xóa.'));
    if (!z.polygon) return void fill(this.side, h('h3', {}, 'Radar'), h('p', {}, 'Kéo chấm trắng tới đúng chỗ treo. Vùng sáng là phần radar nhìn thấy, phải phủ được chỗ hay đi lại.'), h('div', { class: 'row' }, button('Xoay trái', () => this.change(() => { z.angle_deg = ((z.angle_deg ?? 90) - 15 + 360) % 360; })), button('Xoay phải', () => this.change(() => { z.angle_deg = ((z.angle_deg ?? 90) + 15) % 360; }))));
    const name = input({ value: z.name, maxlength: 60, dataset: { keep: 'name' } }), role = select(ROLES, roleOf(z) || ''), warn = h('p', { class: 'hint' }, WARN[roleOf(z) || ''] || ''), idle = input({ type: 'number', min: 1, max: 1440, value: z.idle_remind_min ?? '', placeholder: 'theo cài đặt chung' });
    name.addEventListener('change', () => { if (name.value.trim()) this.change(() => { z.name = name.value.trim(); }); }); role.addEventListener('change', () => this.change(() => { if (z.object_type) z.zone_role = role.value || null; else z.zone_type = role.value || 'WALK_ZONE'; }));
    idle.addEventListener('change', () => this.change(() => { z.idle_remind_min = idle.value ? Math.max(1, Math.min(1440, Math.round(Number(idle.value)))) : null; }));
    fill(this.side, h('h3', {}, z.name), field('Tên', name), field('Vai trò', role), warn, ['IGNORE_ZONE', 'EXIT_ZONE'].includes(roleOf(z)) || !roleOf(z) ? null : field('Nhắc khi ở yên quá (phút)', idle), h('div', { class: 'row' }, button('Xoay 90 độ', () => this.change(() => { z.polygon = rotateRect(z.polygon, ...this.size); })), button('Xóa', () => this.remove(z), 'danger')));
    if (focused) this.side.querySelector(`[data-keep="${focused}"]`)?.focus();
  }
  /** Dữ liệu gửi lên máy chủ. */
  payload() { const { room, zones, objects, sensors } = this.draft; return { name: room.name, floor_label: room.floor_label, width_m: room.width_m, height_m: room.height_m, flip_x: room.radar_flip_x == null ? null : Boolean(room.radar_flip_x), zones: zones.map(({ id, name, zone_type, polygon, max_idle_sec, idle_remind_min }) => ({ id, name, zone_type, polygon, max_idle_sec, idle_remind_min })), objects: objects.map(({ id, name, object_type, zone_role, polygon, idle_remind_min }) => ({ ...(id ? { id } : {}), name, object_type, zone_role: zone_role ?? null, polygon, idle_remind_min: idle_remind_min ?? null })), sensors: sensors.map(({ id, name, x_m, y_m, angle_deg, fov_deg }) => ({ id, name, x_m, y_m, angle_deg, fov_deg })) }; }
}
