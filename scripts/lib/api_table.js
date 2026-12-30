/** Bảng mọi đường API kèm quyền, lấy thẳng từ mã nguồn để tài liệu không bao giờ lệch. */
const ROLES = { PUBLIC: 'Ai cũng gọi được', FAMILY: 'Đã đăng nhập', ADMIN: 'Người quản lý', DEVICE: 'Thiết bị có khóa, hoặc người quản lý' };
function apiTable() {
  const { collectRoutes } = require('../../backend/routes/api_router');
  const routes = collectRoutes({ repo: {}, pipeline: {}, simulator: {}, live: {}, getPool: () => null });
  return '| Đường | Quyền | Việc |\n|---|---|---|\n' + routes.map(r => `| \`${r.method} ${r.path}\` | ${ROLES[r.role]}${r.demoOnly ? ', chỉ ở bản trình diễn' : ''} | ${r.about} |`).join('\n') + '\n';
}
module.exports = { apiTable };
