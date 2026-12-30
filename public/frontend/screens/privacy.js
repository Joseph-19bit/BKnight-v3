import { apiClient } from '../services/api_client.js';
import { store } from '../app/store.js';
import { h, fill, head, part, button, toast } from '../app/dom.js';
import { ask } from '../components/dialog.js';
import { dayTitle, clock } from '../app/words.js';

const KEPT = [
  ['Vị trí người trong phòng', 'Mỗi giây một điểm', '7 ngày, rồi tự xóa'], ['Cảnh báo, và đường đi khoảng 12 giây trước đó', 'Khi nghi ngờ có người té', 'Tới khi gia đình xóa'],
  ['Tên, số điện thoại người thân', 'Khi bạn nhập', 'Tới khi bạn xóa'], ['Tin nhắn đã gửi và trả lời', 'Khi có tin', '90 ngày'], ['Nhật ký hệ thống', 'Khi có thay đổi', '90 ngày'], ['Bản sao lưu trên máy này', 'Mỗi ngày một bản', '7 bản gần nhất']
];

export default function privacy(root, { go }) {
  const s = store.state, backups = h('div', {}), local = apiClient.kind === 'local', admin = store.isAdmin && s.house;
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
  file.addEventListener('change', async () => { const f = file.files[0]; file.value = ''; if (!f) return; try { let data; try { data = JSON.parse(await f.text()); } catch { throw new Error('Tệp này không đọc được. Hãy chọn tệp .json do BKnight tải về.'); } await apiClient.post('/api/import', { data }); store.setState(await apiClient.getState()); toast('Đã nhập thành một nhà mới. Radar và Zalo cần nối lại.'); } catch (err) { toast(err.message, 'bad'); } });
  const loadBackups = async () => { const { backups: list } = await apiClient.get('/api/backups'); fill(backups, list.length ? h('ul', { class: 'lines' }, list.slice(0, 8).map(b => h('li', {}, h('span', {}, `${dayTitle(b.at)}, ${clock(b.at)}`), h('span', {}, `${(b.bytes / 1e6).toFixed(1).replace('.', ',')} MB`)))) : h('p', {}, 'Chưa có bản nào.')); };
  fill(root, head('Dữ liệu và quyền riêng tư'),
    part('Hệ thống thấy gì', h('p', {}, 'Radar chỉ đo vị trí và tốc độ của tối đa ba người trên mặt sàn. Không có camera, không có micro. Không biết đó là ai, đang mặc gì hay nói gì.'), h('p', {}, 'Dữ liệu nằm trong máy tính này. Chỉ có tin nhắn báo người thân đi ra ngoài, qua Zalo. Nếu gia đình bật bản đám mây, trang công khai chỉ cho biết hệ thống có đang chạy không, không có vị trí.')),
    part('Lưu gì, bao lâu', h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Dữ liệu', 'Lưu khi nào', 'Giữ bao lâu'].map(t => h('th', { scope: 'col' }, t)))), h('tbody', {}, KEPT.map(row => h('tr', {}, row.map((t, i) => h(i ? 'td' : 'th', i ? {} : { scope: 'row' }, t)))))))),
    part('Sự đồng ý', h('p', {}, 'Người được theo dõi cần biết và đồng ý. Hãy nói với họ radar treo ở đâu, ai xem được, và họ có thể bảo tắt bất cứ lúc nào.')),
    admin && local ? [part('Mang dữ liệu đi', h('p', {}, 'Tải về một tệp gồm sơ đồ, người thân và lịch sử cảnh báo. Tệp có tên và số điện thoại, nên giữ cẩn thận. Không có token hay khóa.'), h('div', { class: 'row' }, button('Tải dữ liệu nhà này', async () => { const { data } = await apiClient.get(`/api/houses/${s.house.id}/export`), url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })); h('a', { href: url, download: 'bknight-du-lieu.json' }).click(); setTimeout(() => URL.revokeObjectURL(url), 5000); }), button('Nhập từ tệp', () => file.click()), file)),
      part('Bản sao lưu', h('p', {}, 'Nằm trong thư mục backups cạnh cơ sở dữ liệu. Cách lấy lại: xem tệp docs/XU-LY-SU-CO.md.'), button('Sao lưu ngay', async () => { await apiClient.post('/api/backups'); await loadBackups(); toast('Đã sao lưu.'); }), backups),
      part('Xóa hẳn', h('p', {}, 'Xóa sơ đồ, người thân, lịch sử và vị trí của nhà này. Không lấy lại được, trừ các bản sao lưu còn trong máy.'), button('Xóa toàn bộ dữ liệu nhà này', async () => { if (await ask({ title: 'Xóa toàn bộ dữ liệu?', text: 'Mọi thứ của nhà này sẽ mất, và phòng không còn được theo dõi. Các bản sao lưu cũ trong thư mục backups phải tự xóa bằng tay.', yes: 'Xóa hẳn', danger: true, typed: s.house.name })) { await apiClient.del('/api/houses/' + s.house.id, { confirm_name: s.house.name }); store.setState(await apiClient.getState()); toast('Đã xóa.'); go('home'); } }, 'danger'))] : null);
  if (admin && local) loadBackups().catch(() => {});
}
