import { apiClient } from '../services/api_client.js';
import { store } from '../app/store.js';
import { h, fill, head, button, select, toast } from '../app/dom.js';
import { clock, dayTitle, low, eventResult, deliveryText, ago, EVENT_WHY } from '../app/words.js';
import { RoomMap } from '../components/room_map.js';
import { openDialog } from '../components/dialog.js';

/** Chi tiết một cảnh báo, xem lại được đường di chuyển trước lúc báo. */
export async function eventDialog(id) {
  const d = await apiClient.get('/api/events/' + encodeURIComponent(id)), e = d.event, map = new RoomMap({ label: 'Đường di chuyển trước lúc báo' }), trail = d.trail;
  const isZone = z => z.zone_type && !z.object_type; map.setPlan({ room: d.room, zones: d.zones.filter(isZone), objects: d.zones.filter(z => !isZone(z)), sensors: d.sensors });
  const range = h('input', { type: 'range', min: 0, max: Math.max(1, trail.length - 1), value: trail.length - 1, 'aria-label': 'Thời điểm' }), when = h('span', { class: 'when' }); let timer;
  const at = i => { const p = trail[i], end = i >= trail.length - 1; range.value = i; if (!p) return map.setPeople([], { alarm: true, spot: { x: e.last_x, y: e.last_y } }); map.setPeople([{ id: 1, x: p.x, y: p.y, state: 'NORMAL', focus: end, trail: trail.slice(Math.max(0, i - 60), i + 1).map(q => [q.x, q.y]) }], { alarm: end }); when.textContent = end ? 'lúc báo' : ago(trail.at(-1).tsMs - p.tsMs) + ' trước lúc báo'; range.setAttribute('aria-valuetext', when.textContent); };
  const play = button('Xem lại', async () => { clearInterval(timer); let i = 0; timer = setInterval(() => { at(i++); if (i >= trail.length) clearInterval(timer); }, 100); });
  range.addEventListener('input', () => { clearInterval(timer); at(Number(range.value)); });
  const line = (term, text) => (text ? [h('dt', {}, term), h('dd', {}, text)] : null);
  const box = openDialog(`${dayTitle(e.triggered_at)}, ${clock(e.triggered_at)}`, h('div', { class: 'event-detail' }, h('div', {}, map.node, trail.length > 5 ? h('div', { class: 'replay' }, play, range, when) : null),
    h('dl', {}, line('Ở đâu', `${d.room?.name || 'Phòng đã xóa'}, ${low(e.zone_name)}`), line('Vì sao báo', (e.trigger_reason || EVENT_WHY[e.event_type] || '') + '.'), e.evidence ? line('Mức nghi ngờ', `${e.evidence.score} trên 100, từ 70 trở lên thì báo`) : null, line('Kết quả', eventResult(e) + (d.closed_by_name ? `, ${d.closed_by_name} xác nhận` : '') + (e.resolved_at ? ' lúc ' + clock(e.resolved_at) : '') + '.'),
      line('Nguồn', e.source === 'RADAR' ? 'Radar thật' : 'Mô phỏng'), h('dt', {}, 'Đã báo'), h('dd', {}, d.deliveries.length ? h('ul', { class: 'told' }, d.deliveries.map(x => h('li', {}, h('span', {}, `${x.caregiver_name}, ${clock(x.sent_at)}`), h('span', {}, deliveryText(x))))) : 'Chưa báo cho ai.'))), { wide: true });
  box.addEventListener('close', () => clearInterval(timer)); requestAnimationFrame(() => at(trail.length - 1));
}

export default function history(root, { param }) {
  const filters = { roomId: '', result: '' }, list = h('div', { class: 'history' }), more = h('div', {}); let events = [], load = 0;
  const pick = (label, key, options) => { const s = select(options, ''); s.setAttribute('aria-label', label); s.addEventListener('change', () => { filters[key] = s.value; void fresh(); }); return s; };
  fill(root, head('Lịch sử'), h('div', { class: 'filters' }, store.state.rooms.length > 1 ? pick('Phòng', 'roomId', [['', 'Mọi phòng'], ...store.state.rooms.map(r => [r.id, r.name])]) : null, pick('Kết quả', 'result', [['', 'Mọi kết quả'], ['open', 'Đang mở'], ['safe', 'Đã an toàn'], ['false', 'Báo nhầm']])), list, more);
  function draw(hasMore) {
    if (!events.length) return fill(list, h('p', { class: 'empty' }, filters.roomId || filters.result ? 'Không có cảnh báo nào khớp với lựa chọn này.' : 'Chưa có cảnh báo nào. Khi hệ thống nghi ngờ có người té, chuyện đó sẽ được ghi lại ở đây.')), fill(more);
    const days = Map.groupBy ? Map.groupBy(events, e => dayTitle(e.triggered_at)) : events.reduce((m, e) => m.set(dayTitle(e.triggered_at), [...(m.get(dayTitle(e.triggered_at)) || []), e]), new Map());
    fill(list, [...days].map(([day, items]) => h('section', { class: 'part' }, h('h2', {}, day), h('ul', { class: 'lines' }, items.map(e => h('li', {}, button('', () => eventDialog(e.id), 'line')))))));
    list.querySelectorAll('.line').forEach((b, i) => { const e = [...days.values()].flat()[i]; fill(b, h('span', {}, clock(e.triggered_at)), h('span', {}, `${store.state.rooms.find(r => r.id === e.room_id)?.name || 'Phòng đã xóa'}, ${low(e.zone_name)}`), h('span', {}, eventResult(e) + (e.source === 'RADAR' ? '' : ' (mô phỏng)'))); });
    fill(more, hasMore ? button('Xem cũ hơn', () => fetchPage(events.at(-1).triggered_at)) : null);
  }
  async function fetchPage(before) {
    const n = ++load, q = new URLSearchParams(Object.entries({ ...filters, before: before || '' }).filter(([, v]) => v)), r = await apiClient.get('/api/events' + (q.size ? '?' + q : '')); if (n !== load) return;
    events = before ? [...events, ...r.events] : r.events; draw(r.more);
  }
  async function fresh() { fill(list, h('p', { class: 'loading' }, 'Đang tải lịch sử…')); try { await fetchPage(); } catch (err) { fill(list, h('p', { class: 'problem' }, err.message), button('Thử lại', fresh)); } }
  void fresh(); if (param[0]) eventDialog(param[0]).catch(err => toast(err.message, 'bad'));
  let seen = JSON.stringify(store.state.rooms.map(r => r.event?.status));
  return { update(what) { if (what !== 'state') return; const now = JSON.stringify(store.state.rooms.map(r => r.event?.status)); if (now !== seen) { seen = now; fetchPage().catch(() => {}); } } };
}
