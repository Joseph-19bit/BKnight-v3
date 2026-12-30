import { apiClient } from '../services/api_client.js';
import { store } from '../app/store.js';
import { h, fill, head, part, button, field, form, input, select, toast } from '../app/dom.js';
import { openDialog, ask } from '../components/dialog.js';
import { dayTitle, clock, phoneText } from '../app/words.js';
import { householdBody } from './people.js';

const reload = async () => store.setState(await apiClient.getState());
const HOURS = Array.from({ length: 24 }, (_, i) => [i, String(i).padStart(2, '0') + ':00']);
const secret = () => h('input', { type: 'password', autocomplete: 'new-password', maxlength: 64 });

function housePart(s) {
  const name = input({ value: s.house.name }), who = input({ value: s.elderly.full_name }), address = input({ value: s.house.address }), phone = input({ value: phoneText(s.elderly.phone), type: 'tel', inputmode: 'tel' });
  return part('Nhà và người được theo dõi', form('Lưu', async () => { await apiClient.put(`/api/houses/${s.house.id}/settings`, { name: name.value, address: address.value, elderly_name: who.value, phone: phone.value.trim() || null }); await reload(); toast('Đã lưu.'); }, field('Người được theo dõi', who, 'Tên này nằm ngay dòng đầu của tin báo.'), field('Số gọi về nhà', phone, 'Hiện thành nút "Gọi về nhà" lúc có cảnh báo. Có thể là điện thoại bàn hoặc của hàng xóm.'), h('div', { class: 'pair' }, field('Tên nhà', name), field('Địa chỉ', address))));
}
function sleepPart(s) {
  const e = s.elderly, from = select(HOURS, e.sleep_start_hour), to = select(HOURS, e.sleep_end_hour), idle = select([[10, '10 phút'], [15, '15 phút'], [20, '20 phút'], [30, '30 phút'], [45, '45 phút'], [60, '1 giờ']], e.idle_remind_min || 15);
  return part('Giờ ngủ và nhắc khi ở yên quá lâu', h('p', {}, 'Đây là mức nhẹ, khác với cảnh báo té. Trong giờ ngủ, nằm trên giường không bao giờ bị nhắc; còn ở yên ngoài giường thì nhắc sớm gấp đôi. Chỗ dễ té nhắc sớm gấp ba. Ban ngày, nằm trên giường quá 4 giờ cũng được nhắc.'),
    form('Lưu', async () => { await apiClient.put(`/api/houses/${s.house.id}/household`, { ...householdBody(e), sleep_start_hour: Number(from.value), sleep_end_hour: Number(to.value), idle_remind_min: Number(idle.value) }); await reload(); toast('Đã lưu giờ ngủ.'); }, h('div', { class: 'pair' }, field('Đi ngủ lúc', from), field('Thức dậy lúc', to)), field('Nhắc khi ở yên một chỗ quá', idle, 'Muốn nhận tin nhắn khi bị nhắc, bật ở mục Người thân.')));
}
function pinPart() {
  const current = h('input', { type: 'password', autocomplete: 'current-password' }), pin = secret(), again = secret();
  return h('details', {}, h('summary', {}, 'Đổi mã PIN của tôi'), form('Đổi mã PIN', async () => { if (pin.value !== again.value) throw new Error('Hai lần nhập mã mới chưa giống nhau.'); await apiClient.changePin(current.value, pin.value); for (const x of [current, pin, again]) x.value = ''; toast('Đã đổi mã PIN. Các thiết bị khác dùng mã cũ đã bị đăng xuất.'); }, field('Mã hiện tại', current), field('Mã mới', pin, 'Ít nhất 6 ký tự.'), field('Nhập lại mã mới', again)));
}
function usersPart() {
  const users = h('div', {}), sessions = h('div', {});
  const load = async () => {
    const [u, s] = await Promise.all([apiClient.get('/api/users'), apiClient.get('/api/sessions')]);
    fill(users, h('ul', { class: 'lines' }, u.users.map(x => h('li', {}, h('span', {}, h('strong', {}, x.name), x.role === 'ADMIN' ? ', quản lý' : ', chỉ xem và trả lời cảnh báo'), x.id === store.me.userId || x.name === store.me.name ? null : h('span', { class: 'row' }, button('Đặt lại PIN', () => { const pin = secret(), box = openDialog('Đặt lại PIN cho ' + x.name, form('Đặt lại', async () => { await apiClient.post(`/api/users/${x.id}/pin`, { pin: pin.value }); box.close(); toast('Đã đặt lại. Hãy đưa mã mới cho ' + x.name + '.'); }, field('Mã PIN mới', pin, 'Ít nhất 6 ký tự.'))); }), button('Xóa', async () => { if (await ask({ title: `Xóa ${x.name}?`, text: 'Người này bị đăng xuất ngay và không vào xem được nữa.', yes: 'Xóa', danger: true })) { await apiClient.del('/api/users/' + x.id); await load(); } }, 'danger'))))));
    fill(sessions, h('ul', { class: 'lines' }, s.sessions.map(x => h('li', {}, h('span', {}, `${x.device_label}, ${x.name}${x.mine ? ' (thiết bị này)' : ''}, dùng lần cuối ${dayTitle(x.last_seen_at).toLowerCase()} ${clock(x.last_seen_at)}`), x.mine ? null : button('Đăng xuất', async () => { await apiClient.del('/api/sessions/' + x.id); await load(); }))))
      , s.sessions.length > 2 ? button('Đăng xuất mọi thiết bị khác', async () => { await apiClient.del('/api/sessions/others'); await load(); toast('Đã đăng xuất các thiết bị khác.'); }) : null);
  };
  const add = () => { const name = input(), pin = secret(), role = select([['FAMILY', 'Người thân: xem và trả lời cảnh báo'], ['ADMIN', 'Quản lý: thay đổi được mọi cài đặt']], 'FAMILY'), who = select([['', 'Không gắn với ai'], ...store.state.caregivers.map(c => [c.id, c.full_name])], ''), box = openDialog('Thêm người dùng web', form('Thêm', async () => { await apiClient.post('/api/users', { name: name.value, role: role.value, pin: pin.value, caregiver_id: who.value || null }); box.close(); await load(); toast('Đã thêm. Hãy đưa mã PIN cho người đó.'); }, field('Tên', name), field('Quyền', role), field('Là người thân nào', who, 'Để nút "Tôi đang tới" ghi đúng tên.'), field('Mã PIN riêng', pin, 'Mỗi người một mã khác nhau.'))); };
  load().catch(err => fill(users, h('p', { class: 'problem' }, err.message)));
  return part('Ai được vào xem', users, button('Thêm người dùng', add), h('details', {}, h('summary', {}, 'Các thiết bị đang đăng nhập'), sessions));
}

export default function settings(root, { go }) {
  const s = store.state, local = apiClient.kind === 'local', first = h('div', {}); let key = '';
  const draw = () => { const st = store.state, k = JSON.stringify([st.house, st.elderly]); if (k === key || first.contains(document.activeElement) && key) return; key = k; fill(first, store.isAdmin && st.elderly ? [housePart(st), sleepPart(st)] : null); };
  fill(root, head('Cài đặt'), first, local && store.isAdmin ? usersPart() : null, part('Tài khoản của tôi', h('p', {}, `Đang đăng nhập: ${store.me.name || 'Người quản lý'}.`), local ? pinPart() : null, button('Đăng xuất', async () => { await apiClient.logout(); location.hash = ''; location.reload(); })),
    part('Dữ liệu và quyền riêng tư', h('p', {}, 'Hệ thống lưu gì, bao lâu, và cách lấy về hoặc xóa.'), h('a', { class: 'button', href: '#privacy' }, 'Xem')), local && s.demoEnabled === false && store.isAdmin ? part('Thêm nhà khác', h('p', {}, 'Dùng khi một máy tính theo dõi nhiều nhà trong cùng mạng.'), button('Thêm nhà', () => go('start', 'nha-moi'))) : null, h('p', { class: 'small-print' }, 'BKnight ' + s.version));
  return { update(what) { if (what === 'state') draw(); } };
}
