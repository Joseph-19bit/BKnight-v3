/** Sinh lại docs/API.md từ mã nguồn. Dùng: node scripts/tao-bang-api.js */
const fs = require('node:fs');
const path = require('node:path');
const { apiTable } = require('./lib/api_table');
fs.writeFileSync(path.join(__dirname, '../docs/API.md'), `# Các đường API và quyền

Tệp này được sinh tự động bằng \`node scripts/tao-bang-api.js\`. Bài thử \`security.test.js\` gọi thử từng dòng với tư cách khách và người thân.

Mọi yêu cầu thay đổi dữ liệu từ trình duyệt phải kèm cookie phiên và header \`X-CSRF\`. Thân yêu cầu tối đa 64 KB, trừ lưu sơ đồ (256 KB), tải ảnh nền (4 MB) và nhập dữ liệu (12 MB). Mỗi địa chỉ tối đa 1.200 lần thay đổi mỗi phút; đăng nhập sai 5 lần thì khóa 1 phút.

${apiTable()}
Bản đám mây chỉ chuyển tiếp một phần các đường này, xem \`allowedPortalRequest\` trong \`backend/cloud/portal.js\`. Người dùng, mã PIN, token, khóa thiết bị, xuất, nhập và xóa dữ liệu không bao giờ đi qua đám mây.
`);
console.log('Đã ghi docs/API.md');
