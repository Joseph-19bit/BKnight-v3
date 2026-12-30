import { apiClient } from '../services/api_client.js';
import { store } from '../app/store.js';
import { h, fill, button, toast, busy } from '../app/dom.js';
import { describe, secondsLeft, clock, ago, deliveryText, low, plainName, EVENT_WHY } from '../app/words.js';
import { RoomMap } from '../components/room_map.js';
import { ask, openDialog } from '../components/dialog.js';
import { planOf } from '../app/plans.js';

export const act = async (event, action, extra = {}) => { const r = await apiClient.post('/api/family/action', { event_id: event.id, action, ...extra }); store.setState(await apiClient.getState()); return r; };
export async function cancelCountdown(roomId) {
  const r = await apiClient.post('/api/family/cancel', { room_id: roomId });
  toast(r.cancelled ? 'Đã hủy, không báo người thân.' : 'Lúc này không có gì để hủy.'); store.setState(await apiClient.getState());
}

/** Hỏi vì sao báo nhầm; nếu do ngồi xuống thì đề nghị khai báo chỗ ngồi ngay tại đó. */
export function falseAlarmDialog(event, who) {
  const finish = async tag => {
    await act(event, 'false', { reason_tag: tag, caregiver_id: who }); box.close(); toast('Đã ghi là báo nhầm. Hệ thống tiếp tục theo dõi.');
    if (tag === 'SITTING_PICKUP' && store.isAdmin && await ask({ title: 'Khai báo chỗ ngồi ở đây?', text: 'Nếu chỗ này có ghế, đi văng hay chiếu, hãy khai báo để lần sau ngồi xuống không bị báo nhầm. Đổi lại, té đúng vào chỗ này sẽ không được báo.', yes: 'Khai báo chỗ ngồi', no: 'Không, chỗ này không có ghế' })) { await apiClient.post(`/api/events/${event.id}/seat`, { name: 'Chỗ ngồi' }); toast('Đã thêm "Chỗ ngồi" vào sơ đồ phòng.'); }
  };
  const box = openDialog('Vì sao báo nhầm?', h('div', { class: 'choices' }, h('p', {}, 'Câu trả lời giúp gia đình biết nên chỉnh gì.'),
    [['Do ngồi xuống, nằm xuống hoặc nhặt đồ', 'SITTING_PICKUP'], ['Do thú nuôi, quạt hoặc rèm', 'ANIMAL_FAN'], ['Lý do khác, hoặc không rõ', 'OTHER']].map(([text, tag]) => button(text, () => finish(tag)))));
}

/**
 * Lớp cảnh báo nằm trên mọi màn hình. Có cảnh báo chưa ai nhận thì chiếm trọn màn hình; đã có người nhận thì thu lại.
 * Ở trang khác trang chủ, đang đếm ngược hay đã có người nhận thì hiện một thanh nhỏ.
 */
export function alertLayer(root, { go }) {
  let shown = null, map = null, hiddenFor = new Set(), key = '', who = null, stripKey = '';

  /** Cảnh báo chiếm màn hình: phần phía sau không bấm hay Tab tới được nữa. */
  function lock(on) { document.body.classList.toggle('alarming', on); for (const id of ['bar', 'screen', 'tabs']) document.getElementById(id).inert = on; }
  const onStage = () => document.body.classList.contains('on-stage'), atHome = () => ['', '#home'].includes(location.hash) || onStage();
  function openRoom() {
    if (onStage()) return null; // trang trình diễn tự hiện cảnh báo của nó
    return store.state.rooms.find(r => r.event && r.event.status !== 'ACKNOWLEDGED' && !hiddenFor.has(r.event.id)) || null;
  }
  /** Ở trang khác trang chủ vẫn phải thấy phòng nào đang có chuyện. */
  function strip() {
    const s = store.state, room = atHome() ? null : s.rooms.map(r => [r, describe(r, s)]).filter(([, d]) => ['alarm', 'count', 'coming'].includes(d.tone)).sort((a, b) => ['alarm', 'count', 'coming'].indexOf(a[1].tone) - ['alarm', 'count', 'coming'].indexOf(b[1].tone))[0];
    const now = room ? room[0].id + room[1].tone + room[1].title : ''; if (now !== stripKey) { stripKey = now; fill(root, room && note(...room)); }
    const b = root.querySelector('.count-note b'); if (b && room) b.textContent = secondsLeft(room[0], s) + ' giây';
  }
  function note(room, d) {
    return h('div', { class: 'count-note' + (d.tone === 'alarm' ? ' is-alarm' : '') }, h('p', {}, h('strong', {}, d.title + '. '), d.tone === 'count' ? [room.name + '. ' + d.text + ' ', h('b', {})] : d.text), d.tone === 'count' ? button('Không sao, đừng báo', () => cancelCountdown(room.id)) : button('Mở', () => { hiddenFor.delete(room.event.id); if (d.tone === 'coming') go('home'); else layer.update('state'); }));
  }
  function draw(room) {
    const e = room.event, s = store.state, simulated = e.source !== 'RADAR', deliveries = s.room?.id === room.id ? s.activeDeliveries : [];
    map = new RoomMap({ label: 'Chỗ cần tới: ' + room.name + (e.zone_name ? ', gần ' + low(e.zone_name) : '') });
    planOf(room.id).then(plan => { if (shown !== e.id) return; map.setPlan(plan); map.setPeople(room.live?.fsm.people, { alarm: true, spot: { x: e.last_x, y: e.last_y } }); phone(plan); told(plan); }, () => {});
    const title = h('h1', { id: 'alarm-title', tabindex: '-1' }, 'Nghi ngờ té ngã'), calls = h('div', { class: 'calls' }), list = h('ul', { class: 'told' }), pick = h('div', { class: 'who' });
    const phone = plan => fill(calls, plan.elderly?.phone ? h('a', { class: 'call', href: 'tel:' + plan.elderly.phone }, 'Gọi về nhà') : null, h('a', { class: 'call', href: 'tel:115' }, 'Gọi 115 nếu bị thương nặng'));
    const told = plan => {
      const latest = new Map(deliveries.map(d => [d.caregiver_name, d]));
      fill(list, [...latest].map(([name, d]) => h('li', {}, h('span', {}, name), h('span', {}, deliveryText(d)))), latest.size ? null : h('li', {}, h('span', {}, 'Chưa báo được cho ai. Hãy tự gọi cho người thân.')));
      const mine = store.me.caregiverId, people = plan.caregivers || []; who ||= people.some(c => c.id === mine) ? mine : people[0]?.id;
      if (people.length > 1) { const sel = h('select', { id: 'who-am-i', onchange: ev => { who = ev.target.value; } }, people.map(c => h('option', { value: c.id }, plainName(c.full_name)))); sel.value = who; fill(pick, h('label', { for: 'who-am-i' }, 'Tôi là'), sel); }
    };
    fill(root, h('section', { class: 'alarm', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'alarm-title', 'aria-describedby': 'alarm-text' },
      h('div', { class: 'alarm-main' },
        simulated ? h('p', { class: 'sim-note' }, 'Mô phỏng, không phải sự cố thật') : null, title,
        h('p', { class: 'alarm-where', id: 'alarm-text' }, room.name + (e.zone_name ? (e.zone_type === 'WALK_ZONE' ? '' : ', gần ' + low(e.zone_name)) : '')),
        h('p', { class: 'alarm-when' }, 'Từ ' + clock(e.fell_at || e.triggered_at) + ', đã ', h('strong', { class: 'since' }, ''), '.'), h('p', { class: 'alarm-why' }, EVENT_WHY[e.event_type] || EVENT_WHY.FALL_OR_IMMOBILITY, e.others_present ? ' Trong phòng có thể có người khác.' : ''), list),
      h('div', { class: 'alarm-map' }, map.node),
      h('div', { class: 'alarm-hands' }, pick, h('button', { type: 'button', class: 'coming', onclick: ev => busy(ev.currentTarget, () => act(e, 'ack', { caregiver_id: who })) }, 'Tôi đang tới'), calls,
        h('div', { class: 'row' }, button('Đã an toàn', async () => { if (await ask({ title: 'Đã gặp và mọi người an toàn?', text: 'Cảnh báo sẽ đóng lại, và những người khác được báo là đã ổn.', yes: 'Đúng, đã an toàn', no: 'Chưa' })) { await act(e, 'safe', { caregiver_id: who }); toast('Đã đóng cảnh báo.'); } }), button('Báo nhầm', () => falseAlarmDialog(e, who)), button('Trang chủ', () => { hiddenFor.add(e.id); layer.update('state'); go('home'); })))));
    title.focus();
  }

  const layer = { update(what) {
    if (!store.me || !store.state) return;
    const room = openRoom();
    if (!room) { if (shown) { shown = null; map = null; stripKey = ''; fill(root); lock(false); } strip(); }
    else {
      const k = JSON.stringify([room.event.id, room.event.status, store.state.room?.id === room.id ? store.state.activeDeliveries.map(d => [d.caregiver_name, d.delivery_status]) : 0]);
      if (shown !== room.event.id || k !== key) { if (shown !== room.event.id) { who = null; document.querySelectorAll('dialog[open]').forEach(d => d.close()); } /* hộp thoại đang mở sẽ che mất cảnh báo */ shown = room.event.id; key = k; lock(true); draw(room); }
      root.querySelector('.since').textContent = ago(store.now() - (room.event.fell_at || room.event.triggered_at));
      if (what === 'live') map?.setPeople(room.live?.fsm.people, { alarm: true, spot: { x: room.event.last_x, y: room.event.last_y } });
    }
  } };
  return layer;
}
