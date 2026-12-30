import { apiClient } from '../services/api_client.js';
import { store } from '../app/store.js';
import { h, fill, head, button, toast, region } from '../app/dom.js';
import { describe, secondsLeft, clock, plainName } from '../app/words.js';
import { RoomMap } from '../components/room_map.js';
import { planOf } from '../app/plans.js';
import { cancelCountdown } from './alert.js';

const SCENES = [
  ['walk', 'Đi lại bình thường', 'Đốm sáng đi quanh phòng. Hệ thống im lặng.'], ['sleep_bed', 'Lên giường nằm', 'Nằm yên ở chỗ đã khai báo là giường thì không báo.'], ['stumble_recover', 'Vấp rồi đứng dậy', 'Có để ý, rồi tự thôi khi thấy người đó đi lại được.'],
  ['two_walk', 'Hai người đi lại', 'Theo dõi riêng từng người.'], ['fall_bathroom', 'Té một mình', 'Khoảng 5 giây sau bắt đầu đếm ngược, 10 giây thì báo.'], ['fall_two_people', 'Té khi có người khác', 'Vẫn báo, và chỉ đúng người té.'],
  ['target_lost_room', 'Té rồi radar mất dấu', 'Người nằm yên hay bị radar mất dấu. Vẫn báo.'], ['link_lost', 'Té đúng lúc mất Wi-Fi', 'Khoảng 8 giây sau khi mất tín hiệu, tin báo nói rõ là vừa có dấu hiệu nghi té.'], ['fall_two_rooms', 'Té ở hai phòng cùng lúc', 'Hai cảnh báo riêng, đóng cái này không ảnh hưởng cái kia.']
];
const STEPS = ['Theo dõi', 'Nghi ngờ', 'Chờ vài giây cho chắc', 'Báo người thân', 'Có người nhận'];
const ANSWERS = [['#ack_coming', '1 Đang tới'], ['#resolved', '2 An toàn'], ['#false_alarm', '3 Báo nhầm']];

export default function demo(root) {
  document.body.classList.add('on-stage'); // ở trang này cảnh báo không che màn hình, để thấy được cả quá trình
  let scene = store.state.simulator?.running ? store.state.simulator.scenario : '', since = store.now(), phoneOf = null, lastMessage = '', dragging = false, dragPoint = null;
  const map = new RoomMap({ label: 'Phòng mô phỏng' }), words = h('div', { class: 'stage-words', role: 'status' }), steps = h('ol', { class: 'stage-steps' }, STEPS.map(t => h('li', {}, t))), why = h('div', { class: 'stage-why' }), night = h('div', { class: 'stage night' }, h('div', { class: 'stage-side' }, words, steps, why), h('div', { class: 'stage-map' }, map.node));
  const tabs = h('div', { class: 'phone-tabs', role: 'group', 'aria-label': 'Xem điện thoại của' }), chat = h('div', { class: 'chat', tabindex: '0', role: 'log', 'aria-label': 'Tin nhắn' }), answers = h('div', { class: 'phone-answers' }, ANSWERS.map(([a, t]) => button(t, () => answer(a), '', { dataset: { answer: a } })));
  const about = h('p', { class: 'scene-about' }), pace = h('p', { class: 'hint' }), picks = h('div', { class: 'scenes', role: 'group', 'aria-label': 'Chọn tình huống' }, SCENES.filter(([id]) => id !== 'fall_two_rooms' || store.state.rooms.length > 1).map(([id, name]) => button(name, () => play(id), '', { dataset: { scene: id } })));
  const full = button('Toàn màn hình', async () => { if (document.fullscreenElement) await document.exitFullscreen(); else await root.requestFullscreen(); });
  fill(root, head('Trình diễn', h('p', {}, 'Người và tin nhắn là mô phỏng. Phần quyết định báo hay không là đúng chương trình dùng cho radar thật.'), h('div', { class: 'row' }, button('Đặt lại', reset), document.fullscreenEnabled ? full : null)), picks, about, h('div', { class: 'stage-grid' }, night, h('div', { class: 'phone', role: 'group', 'aria-label': 'Điện thoại người thân, mô phỏng' }, h('p', { class: 'phone-title' }, 'Zalo của'), tabs, chat, answers)),
    h('details', { class: 'part' }, h('summary', {}, 'Thử thêm'), h('div', { class: 'row' }, button('Rút nguồn radar', async () => { await reset(); await apiClient.post('/api/simulator/scenario', { action: 'force_offline' }); }), button('Đổi nhịp chờ người thân', async () => { await apiClient.post('/api/config/sla', { mode: store.state.sla.mode === 'demo' ? 'live' : 'demo' }); store.setState(await apiClient.getState()); }), button('Tự kéo người trên bản đồ', () => { dragging = !dragging; map.svg.classList.toggle('draggable', dragging); toast(dragging ? 'Kéo trên bản đồ. Kéo thật nhanh rồi giữ yên để thử cú té.' : 'Đã tắt.'); })), pace));

  const changeFull = () => { full.textContent = document.fullscreenElement ? 'Thoát toàn màn hình' : 'Toàn màn hình'; }; document.addEventListener('fullscreenchange', changeFull);
  const place = e => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(map.svg.getScreenCTM().inverse()), r = store.state.room; dragPoint = { x: Math.max(0, Math.min(r.width_m, p.x / 100)), y: Math.max(0, Math.min(r.height_m, p.y / 100)) }; };
  map.svg.addEventListener('pointerdown', e => { if (dragging) { map.svg.setPointerCapture(e.pointerId); place(e); } }); map.svg.addEventListener('pointermove', e => { if (dragging && dragPoint && e.buttons) place(e); });
  const pump = setInterval(() => { if (dragging && dragPoint) apiClient.post('/api/demo/telemetry', { room_point: dragPoint }).catch(() => {}); }, 100);

  async function reset() { dragging = false; dragPoint = null; map.svg.classList.remove('draggable'); await apiClient.post('/api/simulator/scenario', { action: 'reset' }); scene = ''; since = store.now(); phoneOf = null; lastMessage = ''; store.setState(await apiClient.getState()); }
  async function play(id) { await reset(); scene = id; await apiClient.post('/api/simulator/scenario', { action: 'start', scenario: id }); update('state'); if (innerWidth < 768) night.scrollIntoView({ block: 'start' }); }
  const openEvent = () => store.state.rooms.map(r => r.event).filter(Boolean).sort((a, b) => (a.status === 'ACKNOWLEDGED') - (b.status === 'ACKNOWLEDGED'))[0];
  async function answer(action) { const e = openEvent(); if (!e) return; await apiClient.post('/api/demo/chat-command', { text: action + ':' + e.id, caregiver_id: phoneOf }); store.setState(await apiClient.getState()); }

  const drawWords = region(words, s => { const r = mainRoom(s); return r && describe(r, s); }, s => { const r = mainRoom(s), d = describe(r, s); return [h('h2', {}, d.title), h('p', {}, d.text), d.tone === 'count' ? h('div', { class: 'countdown' }, h('strong', { class: 'left' }, secondsLeft(r, s)), button('Không sao, đừng báo', () => cancelCountdown(r.id))) : null]; });
  const mainRoom = s => s.rooms.find(r => r.id === s.mainRoomId);
  const drawWhy = region(why, s => { const r = mainRoom(s); return r?.live?.fsm.evidence || r?.event?.evidence || null; }, s => { const r = mainRoom(s), e = r?.live?.fsm.evidence || r?.event?.evidence; return e ? [h('p', {}, h('strong', {}, `Mức nghi ngờ ${e.score}`), ' trên 100, từ 70 thì đếm ngược'), h('ul', {}, e.parts.map(p => h('li', {}, p.text, h('span', {}, '+' + p.points))))] : null; });
  const drawTabs = region(tabs, s => [s.caregivers.map(c => c.id), phoneOf], s => s.caregivers.map(c => h('button', { type: 'button', 'aria-pressed': String(c.id === phoneOf), onclick: () => { phoneOf = c.id; update('chat'); } }, plainName(c.full_name))));
  function drawChat() {
    const s = store.state, mine = store.chats.filter(m => m.created_at >= since - 500), uid = c => c.zalo_user_id || c.id, incoming = mine.filter(m => m.sender_role === 'OA_BOT' && /_(ALERT|BACKUP)$/.test(m.channel_type)).at(-1);
    if (incoming && incoming.id !== lastMessage) { lastMessage = incoming.id; phoneOf = s.caregivers.find(c => uid(c) === incoming.recipient_id)?.id || phoneOf; } // tin mới tới điện thoại nào thì chuyển sang điện thoại đó
    phoneOf = s.caregivers.some(c => c.id === phoneOf) ? phoneOf : s.caregivers[0]?.id; const who = s.caregivers.find(c => c.id === phoneOf), replies = new Map(ANSWERS.map(([a, t]) => [a, t[0]]));
    const shown = mine.filter(m => (m.sender_role === 'USER' ? mine.some(r => r.sender_role === 'OA_BOT' && r.created_at === m.created_at && who && r.recipient_id === uid(who) && /REPLY/.test(r.channel_type)) : who && m.recipient_id === uid(who))).sort((a, b) => a.created_at - b.created_at || (a.sender_role === 'USER' ? -1 : 1));
    const key = JSON.stringify([phoneOf, shown.map(m => m.id)]); if (key === chat.dataset.key) return; chat.dataset.key = key;
    fill(chat, shown.length ? shown.map(m => h('div', { class: 'bubble' + (m.sender_role === 'USER' ? ' mine' : '') }, m.sender_role === 'USER' ? replies.get(m.text.split(':')[0]) || m.text : m.text, h('time', {}, clock(m.created_at)))) : h('p', {}, 'Chưa có tin. Tin chỉ tới khi hệ thống nghi ngờ có người té và đã chờ vài giây.')); chat.scrollTop = chat.scrollHeight;
  }
  planOf(store.state.mainRoomId).then(p => map.setPlan(p), err => toast(err.message, 'bad'));

  function update(what) {
    const s = store.state, r = mainRoom(s); if (!r) return; const d = describe(r, s);
    drawWords(s); drawWhy(s); drawChat(); drawTabs(s);
    if (what === 'state' || what === 'live') map.setPeople(d.tone === 'off' ? [] : r.live?.fsm.people, { alarm: Boolean(r.event), spot: r.event && { x: r.event.last_x, y: r.event.last_y } });
    night.className = 'stage night light-' + d.tone; const left = words.querySelector('.left'), n = secondsLeft(r, s); if (left && n != null) left.textContent = n;
    [...steps.children].forEach((li, i) => { li.classList.toggle('done', i <= d.step); i === d.step ? li.setAttribute('aria-current', 'step') : li.removeAttribute('aria-current'); });
    picks.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.scene === scene))); about.textContent = SCENES.find(x => x[0] === scene)?.[2] || 'Chọn một tình huống ở trên.';
    const e = openEvent(); answers.querySelectorAll('button').forEach(b => { b.disabled = !e || (b.dataset.answer === '#ack_coming' && e.status === 'ACKNOWLEDGED'); });
    pace.textContent = s.sla.mode === 'demo' ? 'Nhịp trình diễn: mỗi người thân được chờ 12 giây.' : 'Nhịp dùng thật: mỗi người thân được chờ ít nhất 30 giây.';
  }
  return { update, leave() { clearInterval(pump); document.body.classList.remove('on-stage'); document.removeEventListener('fullscreenchange', changeFull); if (scene) apiClient.post('/api/simulator/scenario', { action: 'reset' }).catch(() => {}); } };
}
