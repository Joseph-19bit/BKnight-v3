import { apiClient } from '../services/api_client.js';
import { store } from '../app/store.js';
import { h, fill, head, part, button, field, form, input, select, tick, toast, busy } from '../app/dom.js';
import { openDialog, ask } from '../components/dialog.js';
import { RoomEditor } from '../components/room_editor.js';
import { planOf } from '../app/plans.js';

const reload = async () => store.setState(await apiClient.getState());
const number = el => Number(String(el.value).replace(',', '.'));
export const sizeFields = (w = 4, d = 4) => { const width = input({ type: 'number', min: 1, max: 20, step: 0.1, value: w, inputmode: 'decimal' }), deep = input({ type: 'number', min: 1, max: 20, step: 0.1, value: d, inputmode: 'decimal' }); return { width, deep, get: () => [number(width), number(deep)], node: h('div', { class: 'pair' }, field('Chiều ngang (mét)', width), field('Chiều dọc (mét)', deep)) }; };

/** Ảnh lớn được thu nhỏ ngay trên trình duyệt trước khi gửi. */
async function shrink(file) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Không đọc được ảnh này. Hãy dùng ảnh PNG, JPEG hoặc WebP.'); }), k = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height)), c = h('canvas', { width: Math.round(bitmap.width * k), height: Math.round(bitmap.height * k) }), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bitmap, 0, 0, c.width, c.height); bitmap.close(); return c.toDataURL('image/jpeg', 0.8);
}

let parked = null; // bản đang sửa dở khi đi sang trang khác, để quay lại không mất công

export default function rooms(root, { go, param }) {
  let id = store.state.rooms.some(r => r.id === param[0]) ? param[0] : store.state.mainRoomId, editor = null, dirty = false, stop = false;
  const body = h('div', {}), pick = select(store.state.rooms.map(r => [r.id, (store.state.houses.length > 1 ? r.house_name + ', ' : '') + r.name]), id); pick.setAttribute('aria-label', 'Phòng đang sửa');
  const save = button('Lưu sơ đồ', saveNow, 'main'), state = h('span', { class: 'save-state', role: 'status' });
  const leaveOk = async () => !dirty || ask({ title: 'Chưa lưu sơ đồ', text: 'Những thay đổi vừa rồi sẽ mất nếu đi tiếp.', yes: 'Bỏ thay đổi', no: 'Ở lại', danger: true });
  pick.addEventListener('change', async () => { if (await leaveOk()) { id = pick.value; await load(); } else pick.value = id; });
  fill(root, head('Phòng', h('div', { class: 'row' }, store.state.rooms.length > 1 ? pick : null, button('Thêm phòng', addRoom))), body);

  const mark = v => { dirty = v; state.textContent = v ? 'Có thay đổi chưa lưu' : ''; save.disabled = !v; };
  async function saveNow() { await apiClient.put(`/api/rooms/${id}/layout`, editor.payload()); mark(false); await reload(); toast('Đã lưu sơ đồ phòng.'); await load(); }
  async function load() {
    fill(body, h('p', { class: 'loading' }, 'Đang tải sơ đồ…')); if (!id) return fill(body, h('p', { class: 'empty' }, 'Chưa có phòng nào. Bấm "Thêm phòng".'));
    let plan; try { plan = await planOf(id); } catch (err) { return fill(body, h('p', { class: 'problem' }, err.message), button('Thử lại', load)); }
    if (stop) return;
    const resumed = parked?.id === id ? parked.draft : null; parked = null; if (resumed) plan = { ...plan, ...resumed };
    editor = new RoomEditor(plan, () => mark(true)); editor.draft.background = plan.background; editor.render();
    const size = sizeFields(plan.room.width_m, plan.room.height_m), name = input({ value: plan.room.name, maxlength: 60 }), floor = input({ value: plan.room.floor_label, maxlength: 40 }), flip = tick('Bản đồ bị ngược trái phải (radar treo ngược)', { checked: Boolean(plan.room.radar_flip_x) }), file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
    const resize = () => { const [w, d] = size.get(); if (!editor.resizeRoom(w, d)) toast('Mỗi cạnh phòng phải từ 1 đến 20 mét.', 'bad'); }; size.width.addEventListener('change', resize); size.deep.addEventListener('change', resize);
    name.addEventListener('change', () => { editor.draft.room.name = name.value.trim() || plan.room.name; mark(true); }); floor.addEventListener('change', () => { editor.draft.room.floor_label = floor.value.trim() || plan.room.floor_label; mark(true); }); flip.querySelector('input').addEventListener('change', e => { editor.draft.room.radar_flip_x = e.target.checked; mark(true); });
    file.addEventListener('change', () => busy(file, async () => { if (!file.files[0]) return; if (!await leaveOk()) return; await apiClient.post(`/api/rooms/${id}/background`, { data_url: await shrink(file.files[0]) }); await reload(); toast('Đã đặt ảnh nền.'); await load(); }));
    const walkable = store.state.hardwareMode && store.state.rooms.find(r => r.id === id)?.monitored;
    fill(body, h('div', { class: 'save-bar' }, state, save), editor.node, part('Kích thước và tên', size.node, h('div', { class: 'pair' }, field('Tên phòng', name), field('Tầng', floor)), flip, walkable ? h('p', {}, h('a', { href: '#devices/walk/' + id }, 'Để radar tự đo phòng'), ' bằng cách đi một vòng quanh tường.') : null),
      part('Ảnh nền', h('p', {}, 'Dùng ảnh chụp mặt bằng nhà nếu có. Không bắt buộc.'), field('Chọn ảnh', file), plan.background ? button('Gỡ ảnh nền', async () => { await apiClient.del(`/api/rooms/${id}/background`); await reload(); await load(); }) : null),
      part('Khác', h('div', { class: 'row' }, store.state.rooms.length > 1 && store.state.mainRoomId !== id ? button('Hiện phòng này trước ở trang chủ', async () => { await apiClient.post('/api/rooms/select', { room_id: id }); await reload(); toast('Trang chủ sẽ mở phòng này trước.'); }) : null, button('Xóa phòng này', async () => { if (await ask({ title: `Xóa ${plan.room.name}?`, text: 'Sơ đồ và toàn bộ lịch sử cảnh báo của phòng này sẽ mất hẳn.', yes: 'Xóa phòng', danger: true })) { await apiClient.del('/api/rooms/' + id); dirty = false; await reload(); go('home'); } }, 'danger'))));
    mark(Boolean(resumed)); if (resumed) toast('Đã mở lại bản đang sửa dở. Nhớ bấm "Lưu sơ đồ".');
  }
  function addRoom() {
    const name = input({ placeholder: 'Phòng khách' }), floor = input({ value: 'Tầng 1' }), size = sizeFields(), house = select(store.state.houses.map(x => [x.id, x.name]), store.state.house?.id);
    const box = openDialog('Thêm phòng', form('Thêm phòng', async () => { const [w, d] = size.get(), r = await apiClient.post('/api/rooms', { house_id: house.value, name: name.value, floor_label: floor.value, width_m: w, height_m: d, select: false }); box.close(); await reload(); toast('Đã thêm phòng. Giờ hãy đặt giường, ghế và cửa vào đúng chỗ.'); dirty = false; go('rooms', r.room_id); }, store.state.houses.length > 1 ? field('Nhà', house) : null, field('Tên phòng', name), field('Tầng', floor), size.node));
  }
  const guard = e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } }; addEventListener('beforeunload', guard);
  void load(); return { leave() { stop = true; removeEventListener('beforeunload', guard); if (dirty) { const { room, zones, objects, sensors } = editor.draft; parked = { id, draft: { room, zones, objects, sensors } }; toast('Sơ đồ đang sửa CHƯA được lưu. Quay lại mục Phòng để lưu.', 'bad'); } } };
}
