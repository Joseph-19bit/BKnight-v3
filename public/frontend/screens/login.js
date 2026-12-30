import { apiClient } from '../services/api_client.js';
import { h, fill, field, form } from '../app/dom.js';

/** Đăng nhập, hoặc đặt mã PIN ở lần chạy đầu tiên. */
export function loginScreen(root, session, done) {
  root.className = 'screen-login'; document.title = 'BKnight';
  const cloud = apiClient.kind !== 'local', lamp = h('div', { class: 'lamp-room', 'aria-hidden': 'true' }, h('i'));
  const pin = h('input', { type: 'password', autocomplete: session.needSetup ? 'new-password' : 'current-password', maxlength: 128 });
  const enter = async () => { await done(await apiClient.session()); };
  if (session.needSetup && !session.canSetup) return fill(root, lamp, h('div', { class: 'login-box' }, h('h1', { tabindex: '-1' }, 'BKnight chưa được cài đặt'), h('p', {}, 'Lần đầu tiên phải đặt mã PIN ngay trên máy tính đang chạy BKnight. Hãy ra máy tính đó, mở trang này, rồi quay lại đây đăng nhập.')));
  if (session.needSetup) {
    const again = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 128 });
    fill(root, lamp, h('div', { class: 'login-box' }, h('h1', { tabindex: '-1' }, 'Đặt mã PIN cho nhà bạn'), h('p', {}, 'Mã này giữ cho người lạ trong mạng Wi-Fi không xem được căn phòng. Không có mã mặc định, nên hãy ghi lại ở chỗ an toàn.'),
      form('Đặt mã và bắt đầu', async () => { if (pin.value !== again.value) throw new Error('Hai lần nhập chưa giống nhau.'); await apiClient.setup(pin.value); await enter(); },
        field('Mã PIN mới', pin, 'Ít nhất 6 ký tự, dùng được cả chữ và số.'), field('Nhập lại lần nữa', again))));
  } else {
    fill(root, lamp, h('div', { class: 'login-box' }, h('h1', { tabindex: '-1' }, 'BKnight'), h('p', {}, cloud ? 'Bản xem từ xa. Dùng khóa quản trị của bản đám mây.' : 'Nhập mã PIN để xem căn phòng.'),
      form('Đăng nhập', async () => { await apiClient.login(pin.value); await enter(); }, field(cloud ? 'Khóa quản trị' : 'Mã PIN', pin)),
      cloud ? null : h('details', {}, h('summary', {}, 'Quên mã PIN'), h('p', {}, 'Trên máy tính chạy BKnight, đóng cửa sổ BKnight rồi bấm đúp tệp QUEN-MA-PIN.bat. Dữ liệu trong nhà không bị mất.'))));
  }
  pin.focus();
}
