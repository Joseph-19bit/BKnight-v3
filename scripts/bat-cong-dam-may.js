/** Bật trang quản lý từ xa trên bản đám mây và hiện khóa đăng nhập. Chạy scripts/Configure-CloudLink.ps1 trước. */
const path = require('node:path'), { LOCAL_DIR, readJson, writeJson } = require('../backend/config/secrets'), { portalPassword } = require('../backend/cloud/portal');
const file = path.join(LOCAL_DIR, 'cloud-link.json'), link = readJson(file, null);
if (!link?.token || !link.url) { console.log('Chưa nối bản đám mây. Làm theo docs/DAM-MAY.md từ bước 1.'); process.exitCode = 1; } else {
  const off = process.argv.includes('--tat'); writeJson(file, { ...link, portalEnabled: !off });
  console.log(off ? 'Đã tắt trang quản lý từ xa.' : `Đã bật. Mở ${link.url.replace(/\/api\/live$/, '/portal.html')}\nKhóa quản trị (giữ như mật khẩu, không gửi cho ai):\n\n  ${portalPassword(link.token)}\n`); console.log('Mở lại CHAY-RADAR-THAT.bat để có tác dụng.');
}
