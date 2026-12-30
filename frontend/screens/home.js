import { store } from '../app/store.js';
import { h, fill, region, button, toast } from '../app/dom.js';
import { describe, secondsLeft, clock, low, plainName, dayTitle, eventResult, todo, phoneText, deliveryText } from '../app/words.js';
import { RoomMap } from '../components/room_map.js';
import { planOf } from '../app/plans.js';
import { apiClient } from '../services/api_client.js';
import { cancelCountdown, falseAlarmDialog, act } from './alert.js';
import { eventDialog } from './history.js';

let chosen = null; // phòng đang xem, nhớ khi đi qua trang khác rồi quay lại

export default function home(root, { go }) {
  const map = new RoomMap({ label: 'Căn phòng nhìn từ trên xuống. Mỗi đốm sáng là một người.' });
  const tabs = h('div', { class: 'room-tabs', role: 'group', 'aria-label': 'Chọn phòng' }), words = h('div', { class: 'night-words' }), night = h('section', { class: 'night', 'aria-label': 'Tình hình lúc này' }, h('div', { class: 'night-inner' }, h('div', { class: 'night-side' }, tabs, words), h('div', { class: 'night-map' }, map.node,
    h('ul', { class: 'legend' }, [['person', 'Người'], ['rest', 'Chỗ nghỉ, không báo'], ['risk', 'Chỗ dễ té'], ['exit', 'Cửa']].map(([c, t]) => h('li', { class: c }, t))))));
  const day = h('div', { class: 'day' }), people = h('section', { class: 'part' }), log = h('section', { class: 'part' }), more = h('section', { class: 'part' }), left = h('section', { class: 'todo' });
  fill(day, left, h('div', { class: 'columns' }, people, h('div', {}, log, more)));
  fill(root, night, day, h('p', { class: 'small-print' }, 'Radar chỉ thấy vị trí trên mặt sàn, không quay hình, không ghi tiếng. Hệ thống có thể bỏ sót hoặc báo nhầm, không thay thế việc thăm hỏi.'));

  const room = () => store.state.rooms.find(r => r.id === chosen) || store.state.rooms.find(r => r.id === store.state.mainRoomId) || store.state.rooms[0];
  let drawnPlan = 0;
  async function drawPlan() { const r = room(), n = ++drawnPlan; if (!r) return; try { const plan = await planOf(r.id); if (n === drawnPlan) { map.setPlan(plan); drawPeople(); } } catch (err) { toast(err.message, 'bad'); } }
  function drawPeople() { const r = room(); if (!r) return; const off = ['off', 'none'].includes(describe(r, store.state).tone); map.setPeople(off ? [] : r.live?.fsm.people, { alarm: Boolean(r.event), spot: r.event && { x: r.event.last_x, y: r.event.last_y } }); }

  const drawTabs = region(tabs, s => [room()?.id, s.rooms.map(r => [r.id, r.name, describe(r, s).tone])], s => s.rooms.length < 2 ? null : s.rooms.map(r => { const d = describe(r, s); return h('button', { type: 'button', 'aria-pressed': String(r.id === room().id), class: 'tone-' + d.tone, onclick: () => { chosen = r.id; update('state'); } }, r.name, r.id === room().id || ['ok', 'none'].includes(d.tone) ? null : h('small', {}, d.title)); }));
  const drawWords = region(words, s => { const r = room(), d = r && describe(r, s); return [r?.id, d, r?.event?.status, r?.live?.fsm.attention, store.isAdmin]; }, s => {
    const r = room(); if (!r) return h('h1', {}, 'Chưa có phòng nào'); const d = describe(r, s), a = r.live?.fsm.attention;
    return [h('h1', { tabindex: '-1' }, d.title), h('p', { class: 'lead' }, d.text),
      d.tone === 'count' ? h('div', { class: 'countdown' }, h('p', {}, h('strong', { class: 'left' }, secondsLeft(r, s)), h('span', {}, 'giây nữa')), button('Không sao, đừng báo', () => cancelCountdown(r.id))) : null,
      d.tone === 'coming' ? h('div', { class: 'row' }, button('Đã an toàn', async () => { await act(r.event, 'safe'); toast('Đã đóng cảnh báo.'); }, 'main'), button('Báo nhầm', () => falseAlarmDialog(r.event))) : null,
      d.tone === 'alarm' ? h('div', { class: 'row' }, button('Tôi đang tới', () => act(r.event, 'ack'), 'main'), button('Đã an toàn', () => act(r.event, 'safe')), button('Báo nhầm', () => falseAlarmDialog(r.event))) : null,
      d.tone === 'paused' && store.isAdmin ? button('Bật lại ngay', () => pause(r, 0), 'main') : null, d.tone === 'none' && store.isAdmin ? h('a', { class: 'button main', href: '#devices' }, 'Gắn radar') : null,
      a && ['ok', 'watch'].includes(d.tone) ? h('p', { class: 'nudge' }, a.text + '. Nên gọi hỏi thăm. ' + (s.elderly?.idle_notify ? '' : 'Mức này chỉ nhắc ở đây, không gửi tin.')) : null];
  });
  const drawTodo = region(left, s => [todo(s), store.isAdmin], s => { const list = store.isAdmin ? todo(s) : []; return list.length ? [h('h2', {}, `Còn ${list.length} việc để hệ thống báo được đầy đủ`), h('ul', {}, list.map(t => h('li', {}, h('a', { href: '#' + t.go }, t.text))))] : null; });
  const drawFamily = region(people, s => [s.caregivers, s.sendMode.live, s.sendMode.demoReal, s.sendMode.queue, s.activeDeliveries, store.isAdmin], s => [
    h('h2', {}, 'Nếu có chuyện, hệ thống báo'), !s.caregivers.length ? h('p', {}, 'Chưa có ai. Thêm người thân để có người nhận tin.') : h('ol', { class: 'chain' }, s.caregivers.map(c => { const d = s.activeDeliveries.filter(x => x.caregiver_id === c.id).at(-1); return h('li', {}, h('strong', {}, c.full_name), h('span', {}, d ? deliveryText(d) : s.hardwareMode ? (c.bot_linked ? 'đã nối Zalo' : 'chưa nối Zalo') : phoneText(c.phone_e164)), h('a', { href: 'tel:' + c.phone_e164, 'aria-label': 'Gọi ' + plainName(c.full_name) }, 'Gọi')); })),
    s.caregivers.length > 1 ? h('p', { class: 'hint' }, s.elderly?.alert_mode === 'ALL' ? 'Tất cả nhận tin cùng lúc.' : 'Báo lần lượt. Người trước không trả lời thì báo người sau.') : null,
    s.sendMode.queue.waiting ? h('p', { class: 'nudge' }, `${s.sendMode.queue.waiting} tin đang chờ gửi. ${s.sendMode.queue.lastError || ''} Hệ thống đang tự gửi lại.`) : null,
    s.hardwareMode && !s.sendMode.live ? h('p', { class: 'nudge' }, 'Đang tắt gửi tin thật. Cảnh báo chỉ hiện trên web này.') : null, store.isAdmin ? h('p', {}, h('a', { href: '#people' }, 'Sửa người nhận tin')) : null]);
  const drawLog = region(log, s => s.recentEvents.map(e => [e.id, e.status, e.reason_tag]), s => { const list = s.recentEvents.filter(e => e.resolution_note !== 'DEMO_RESET' || s.demoEnabled).slice(0, 4); return [h('h2', {}, 'Cảnh báo gần đây'), list.length ? h('ul', { class: 'lines' }, list.map(e => h('li', {}, h('button', { type: 'button', class: 'line', onclick: () => eventDialog(e.id) }, h('span', {}, `${dayTitle(e.triggered_at)}, ${clock(e.triggered_at)}`), h('span', {}, low(e.zone_name)), h('span', {}, eventResult(e)))))) : h('p', {}, 'Chưa có cảnh báo nào ở phòng này.'), list.length ? h('p', {}, h('a', { href: '#history' }, 'Xem tất cả')) : null]; });
  const drawPause = region(more, s => [room()?.id, room()?.paused_until, room()?.monitored, store.isAdmin], s => {
    const r = room(); if (!store.isAdmin || !r?.monitored || r.paused_until) return null;
    return [h('h2', {}, 'Tạm dừng cảnh báo'), h('p', {}, 'Dùng khi dọn phòng hoặc có khách đông. Hệ thống tự bật lại.'), h('div', { class: 'row' }, [15, 30, 60, 120].map(m => button(m < 60 ? m + ' phút' : m / 60 + ' giờ', () => pause(r, m))))];
  });
  async function pause(r, minutes) { await apiClient.post('/api/maintenance', minutes ? { room_id: r.id, minutes } : { room_id: r.id, resume: true }); store.setState(await apiClient.getState()); toast(minutes ? `Đã tạm dừng cảnh báo ở ${low(r.name)}.` : 'Đã bật lại cảnh báo.'); }

  let worried = '';
  /** Phòng khác bắt đầu đếm ngược hay có cảnh báo: tự chuyển sang phòng đó, vì đó là chỗ cần nhìn. */
  function followTrouble(s) {
    const r = s.rooms.find(x => ['alarm', 'count'].includes(describe(x, s).tone)), now = r?.id || '';
    if (now === worried) return false; worried = now; if (!now || now === room()?.id) return false; chosen = now; return true;
  }
  function update(what) {
    const s = store.state; if (followTrouble(s)) what = 'state'; const r = room();
    if (what === 'state') { drawTabs(s); void drawPlan(); drawTodo(s); drawFamily(s); drawLog(s); drawPause(s); }
    if (what === 'chat' || !r) { if (!r) drawWords(s); return; }
    drawWords(s); night.className = 'night light-' + describe(r, s).tone;
    if (what !== 'tick') drawPeople();
    const left = words.querySelector('.left'), n = secondsLeft(r, s); if (left && n != null && left.textContent !== String(n)) left.textContent = n;
    if (what === 'tick') drawTabs(s);
  }
  return { update };
}
