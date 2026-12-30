import { apiClient } from '../services/api_client.js';
import { store } from '../app/store.js';
import { h, fill, button, field, form, input, toast } from '../app/dom.js';
import { RoomEditor } from '../components/room_editor.js';
import { planOf } from '../app/plans.js';
import { sizeFields } from './rooms.js';
import { caregiverForm, tokenForm, linkDialog } from './people.js';
import { deviceForm } from './devices.js';
import { plainName } from '../app/words.js';

const reload = async () => store.setState(await apiClient.getState());

/** Lần đầu cài đặt: mỗi màn hình một việc. Bỏ dở lúc nào cũng được, trang chủ sẽ nhắc phần còn thiếu. */
export default function onboarding(root, { go, param }) {
  const hardware = store.state.hardwareMode, extra = param[0] === 'nha-moi'; let step = 0, roomId = null; const seen = [];
  const steps = [who, room, furniture, person, ...(hardware && !extra ? [zalo, radar] : []), done];
  const page = (title, text, ...content) => { fill(root, h('div', { class: 'onboard' }, h('p', { class: 'hint' }, step < steps.length - 1 ? `Bước ${step + 1} trong ${steps.length - 1}` : ''), h('progress', { max: steps.length - 1, value: step, 'aria-label': 'Tiến độ cài đặt' }), h('h1', { tabindex: '-1' }, title), text ? h('p', { class: 'lead' }, text) : null, content)); root.querySelector('h1').focus({ preventScroll: true }); scrollTo(0, 0); };
  const next = () => { step++; steps[step](); };
  const skip = text => button(text, next, 'quiet');

  function who() {
    const name = input({ placeholder: 'Bà Nguyễn Thị Lan' }), house = input({ value: extra ? '' : 'Nhà mình' }), phone = input({ type: 'tel', inputmode: 'tel' });
    page(extra ? 'Thêm một nhà nữa' : 'BKnight sẽ để ý ai?', 'Tên này nằm ngay dòng đầu của tin báo, để người nhà đọc là biết chuyện của ai.', form('Tiếp tục', async () => { if (!name.value.trim()) throw new Error('Hãy nhập tên người được theo dõi.'); seen.name = name.value.trim(); seen.house = house.value.trim() || 'Nhà mình'; seen.phone = phone.value.trim(); next(); }, field('Người được theo dõi', name), field('Tên nhà', house), field('Số gọi về nhà (nếu có)', phone, 'Hiện thành nút gọi lúc có cảnh báo.')));
  }
  function room() {
    const name = input({ value: 'Phòng ngủ' }), size = sizeFields();
    page('Phòng nào cần theo dõi trước?', 'Đo áng chừng bằng bước chân cũng được, sửa lại sau. Một radar nhìn xa khoảng 6 mét.', form('Tạo phòng', async () => {
      const [w, d] = size.get(), r = await apiClient.post('/api/houses', { name: seen.house, elderly_name: seen.name, room_name: name.value, width_m: w, height_m: d }); roomId = r.room_id;
      if (seen.phone) await apiClient.put(`/api/houses/${r.house.id}/settings`, { name: seen.house, address: '', elderly_name: seen.name, phone: seen.phone }).catch(err => toast(err.message + ' Có thể nhập lại ở mục Cài đặt.', 'bad'));
      step++; await reload(); await furniture();
    }, field('Tên phòng', name), size.node));
  }
  async function furniture() {
    const plan = await planOf(roomId), editor = new RoomEditor(plan);
    page('Đặt giường, ghế và cửa', 'Đây là bước quan trọng nhất. Nằm hay ngồi xuống nhanh ở chỗ chưa khai báo có thể bị báo nhầm. Kéo cả chấm trắng tới đúng chỗ treo radar.', editor.node, h('div', { class: 'row' }, button('Lưu và tiếp tục', async () => { if (!editor.items().some(z => (z.zone_role ?? z.zone_type) === 'REST_ZONE')) throw new Error('Hãy thêm ít nhất một chiếc giường hoặc ghế. Nếu phòng thật sự không có, bấm "Phòng này không có".'); await apiClient.put(`/api/rooms/${roomId}/layout`, editor.payload()); await reload(); next(); }, 'main'), button('Phòng này không có', async () => { await apiClient.put(`/api/rooms/${roomId}/layout`, editor.payload()); await reload(); next(); }, 'quiet')));
  }
  function person() {
    const list = store.state.caregivers;
    page('Có chuyện thì báo cho ai?', 'Người đầu tiên nhận tin trước. Nên có ít nhất hai người, để người này bận thì còn người kia.', list.length ? h('ol', { class: 'chain' }, list.map(c => h('li', {}, h('strong', {}, c.full_name)))) : null, caregiverForm(null, person, { simple: true }), list.length ? button('Tiếp tục', next, 'main') : skip('Để sau'));
  }
  function zalo() {
    const s = store.state;
    if (!s.sendMode.bot.enabled) return page('Gửi tin qua Zalo', 'Miễn phí, dùng Zalo cá nhân, mất khoảng 5 phút. Không cài thì cảnh báo chỉ hiện trên web này.', tokenForm(zalo), skip('Để sau, chỉ xem trên web'));
    page('Nối Zalo cho từng người', 'Mỗi người nhắn một mã 6 số cho bot, từ điện thoại của họ.', h('ul', { class: 'lines' }, s.caregivers.map(c => h('li', {}, h('span', {}, c.full_name), c.bot_linked ? h('span', {}, 'đã nối') : button('Nối Zalo', () => linkDialog(c))))), button('Tiếp tục', next, 'main'));
  }
  function radar() { page('Gắn radar', 'Treo radar trên tường, cao khoảng 1,5 mét, quay mặt vào phòng. ESP32 phải đã nạp phần mềm và cùng Wi-Fi với máy tính này.', deviceForm(next, { roomId }), skip('Để sau')); }
  function done() {
    const s = store.state, on = s.rooms.find(r => r.id === roomId)?.monitored;
    page(on ? 'Xong. Căn phòng đã có người trông' : 'Đã lưu phần cài đặt', on && !s.sendMode.live && s.caregivers.some(c => c.bot_linked) ? 'Việc cuối: gửi thử, rồi bật "Gửi tin thật" ở mục Người thân. Mặc định đang tắt để tránh báo nhầm lúc cài đặt.' : on ? 'Hãy đi lại trong phòng và nhìn đốm sáng trên bản đồ có đi theo không.' : hardware ? `${plainName(seen.name)} CHƯA được theo dõi cho tới khi gắn radar. Trang chủ sẽ nhắc những việc còn thiếu.` : 'Vào mục Trình diễn để xem hệ thống phản ứng ra sao.', h('div', { class: 'row' }, button('Về trang chủ', () => go('home'), 'main')));
  }
  who();
}
