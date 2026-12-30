import { apiClient } from '../services/api_client.js';
import { store } from './store.js';
import { h, fill, toast } from './dom.js';
import { describe, ago } from './words.js';
import { sound } from '../components/alert_sound.js';
import { alertLayer } from '../screens/alert.js';
import { loginScreen } from '../screens/login.js';

const $ = id => document.getElementById(id);
/** Mỗi màn hình tải khi cần, để trang chủ mở nhanh. */
const SCREENS = {
  home: { name: 'Trang chủ', load: () => import('../screens/home.js') },
  demo: { name: 'Trình diễn', load: () => import('../screens/demo.js'), when: s => s.demoEnabled || apiClient.kind === 'cloud-demo', admin: true },
  history: { name: 'Lịch sử', load: () => import('../screens/history.js') },
  people: { name: 'Người thân', load: () => import('../screens/people.js'), admin: true },
  rooms: { name: 'Phòng', load: () => import('../screens/rooms.js'), admin: true },
  devices: { name: 'Thiết bị', load: () => import('../screens/devices.js'), admin: true },
  settings: { name: 'Cài đặt', load: () => import('../screens/settings.js') },
  privacy: { name: 'Dữ liệu và quyền riêng tư', load: () => import('../screens/privacy.js'), hidden: true },
  start: { name: 'Cài đặt lần đầu', load: () => import('../screens/onboarding.js'), hidden: true, admin: true }
};
const allowed = id => { const s = SCREENS[id]; return s && (!s.admin || store.isAdmin) && (!s.when || s.when(store.state)); };
let current = null, token = 0, stream = null;

export const go = (id, extra = '') => { const hash = '#' + id + (extra ? '/' + extra : ''); if (location.hash === hash) void show(); else location.hash = hash; };

async function show() {
  if (!store.me || !store.state) return;
  let [id, ...rest] = location.hash.slice(1).split('/');
  if (!store.state.houses.length && store.isAdmin) id = 'start';
  if (!allowed(id)) id = 'home';
  const mine = ++token, screen = SCREENS[id];
  let module;
  try { module = await screen.load(); } catch { toast('Không tải được trang này. Kiểm tra kết nối rồi bấm lại.', 'bad'); return; }
  if (mine !== token) return;
  current?.leave?.(); const box = $('screen'); box.className = 'screen-' + id; fill(box);
  current = module.default(box, { go, param: rest.map(decodeURIComponent) }) || {}; current.id = id;
  document.title = (id === 'home' ? '' : screen.name + ', ') + 'BKnight';
  drawBar(); if (moved) { window.scrollTo(0, 0); (box.querySelector('h1') || box).focus({ preventScroll: true }); } moved = true;
  current.update?.('state');
}
let moved = false;

const ICONS = { home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z', history: 'M12 5a7 7 0 1 1-6.7 5M12 8v4l3 2M4 5v5h5', people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 4.500a3.5 3.5 0 0 1 0 6.500M18 14.500c2.3.8 3.5 2.6 3.5 5.5', more: 'M5 12h.01M12 12h.01M19 12h.01' };
const icon = name => h('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' }, h('path', { ns: true, d: ICONS[name] }));

function drawBar() {
  const items = Object.entries(SCREENS).filter(([id, s]) => !s.hidden && allowed(id)), link = ([id, s], cls = '', extra = null) => h('a', { href: '#' + id, class: cls, 'aria-current': current?.id === id ? 'page' : null }, extra, h('span', {}, s.name));
  const bare = current?.id === 'start';
  $('bar').hidden = false; $('tabs').hidden = bare;
  fill($('bar'), h('a', { class: 'brand', href: '#home' }, h('img', { src: '/ui-ux/assets/icon.svg', alt: '', width: 34, height: 34 }), 'BKnight'),
    store.state.demoEnabled || apiClient.kind === 'cloud-demo' ? h('span', { class: 'mode' }, 'Mô phỏng') : null, bare ? null : h('nav', { class: 'top-nav', 'aria-label': 'Chuyển mục' }, items.map(i => link(i))),
    h('button', { type: 'button', class: 'quiet sound', 'aria-pressed': String(sound.on), onclick: e => { sound.on = !sound.on; e.currentTarget.setAttribute('aria-pressed', String(sound.on)); e.currentTarget.textContent = 'Âm báo ' + (sound.on ? 'bật' : 'tắt'); if (sound.on) setTimeout(() => sound.tone([660, 880]), 80); followSound(); } }, 'Âm báo ' + (sound.on ? 'bật' : 'tắt')));
  const main = items.filter(([id]) => ['home', 'history', 'people'].includes(id)), others = items.filter(i => !main.includes(i));
  const sheet = h('div', { class: 'more-sheet', id: 'more-sheet', hidden: true }, others.map(i => link(i)));
  const more = h('button', { type: 'button', 'aria-expanded': 'false', 'aria-controls': 'more-sheet', class: others.some(([id]) => id === current?.id) ? 'on' : '', onclick: () => { sheet.hidden = !sheet.hidden; more.setAttribute('aria-expanded', String(!sheet.hidden)); } }, icon('more'), h('span', {}, 'Thêm'));
  sheet.addEventListener('click', () => { sheet.hidden = true; more.setAttribute('aria-expanded', 'false'); });
  fill($('tabs'), sheet, main.map(i => link(i, '', icon(i[0]))), others.length ? more : null);
}

/* ---- Âm báo và câu đọc cho trình đọc màn hình, theo phòng đáng lo nhất ---- */
let lastSaid = '';
function followSound() {
  if (!store.state) return;
  const tones = store.state.rooms.map(r => describe(r, store.state)), worst = tones.find(d => d.tone === 'alarm') || tones.find(d => d.tone === 'count');
  sound.follow(store.link === 'lost' ? '' : worst ? (worst.tone === 'alarm' ? 'alarm' : 'count') : '');
  const say = worst ? worst.title + '. ' + worst.text : ''; if (say !== lastSaid) { lastSaid = say; $('say').textContent = say; }
}
function drawLink() {
  const box = $('link-note'), lost = store.link === 'lost' && store.state; document.body.classList.toggle('cut-off', Boolean(lost)); box.hidden = !lost && !store.state?.storageError;
  if (lost) box.textContent = `Mất liên lạc với ${apiClient.kind === 'local' ? 'máy chủ BKnight' : 'máy tính ở nhà'} ${ago(Date.now() - store.lostAt)} rồi. Trang này đang đứng yên, không phản ánh tình hình lúc này. Đang tự nối lại.`;
  else if (store.state?.storageError) box.textContent = store.state.storageError.message + ' Hệ thống vẫn đang theo dõi và báo tin.';
}

async function enter() {
  store.setState(await apiClient.getState()); store.setLink('live');
  stream ? stream.restart() : (stream = apiClient.stream({ state: s => store.setState(s), live: l => store.setLive(l), chat: m => store.addChat(m), link: l => store.setLink(l),
    'storage-alert': d => toast(`Nghi ngờ té ngã ở ${d.room}. Ổ đĩa đang lỗi, hãy kiểm tra ngay.`, 'bad') }));
  await show();
}
function needLogin(session) {
  store.me = null; current?.leave?.(); current = null; $('bar').hidden = true; $('tabs').hidden = true; fill($('alert-layer')); sound.stop();
  loginScreen($('screen'), session, async me => { store.me = me; moved = false; await enter(); });
}

store.subscribe(what => {
  if (!store.me) return;
  if (what === 'state' && !store.state.houses.length && store.isAdmin && current?.id !== 'start') void show();
  current?.update?.(what); alerts.update(what);
  if (what !== 'chat') followSound(); if (what !== 'live') drawLink();
});
const alerts = alertLayer($('alert-layer'), { go });
setInterval(() => { if (!store.state || !store.me) return; current?.update?.('tick'); alerts.update('tick'); followSound(); drawLink(); }, 250);
addEventListener('hashchange', show);
document.addEventListener('pointerdown', () => sound.unlock()); document.addEventListener('keydown', () => sound.unlock());
apiClient.onLoginNeeded = () => { if (store.me) apiClient.session().then(needLogin, () => {}); };

(async function boot() {
  for (;;) {
    try { const s = await apiClient.session(); if (s.authenticated) { store.me = s; await enter(); } else needLogin(s); return; }
    catch (err) { fill($('screen'), h('div', { class: 'booting' }, h('h1', {}, 'Chưa mở được BKnight'), h('p', {}, err.message), h('p', {}, 'Trang sẽ tự thử lại sau vài giây.'))); await new Promise(r => setTimeout(r, 3000)); }
  }
})();
