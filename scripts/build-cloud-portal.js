/**
 * Dựng thư mục public/ cho bản đám mây (Vercel). Chỉ chép tệp, không sửa mã:
 * giao diện dùng chung với bản ở nhà, riêng api_client.js thay bằng bản đi qua cổng đám mây.
 */
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
/** Tệp của bản 2.1 còn nằm lại khi giải nén đè lên. Không đưa lên mạng. */
const OLD = new Set(['portal.js', 'portal.css', 'family-care-hero.png', 'oa-avatar.svg']);

function build(out = path.join(root, 'public')) {
  fs.rmSync(out, { recursive: true, force: true });
  const copy = (from, to = from) => { fs.mkdirSync(path.dirname(path.join(out, to)), { recursive: true }); fs.copyFileSync(path.join(root, from), path.join(out, to)); };
  const tree = dir => { for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) if (!OLD.has(e.name)) e.isDirectory() ? tree(dir + '/' + e.name) : copy(dir + '/' + e.name); };
  for (const dir of ['frontend/app', 'frontend/components', 'frontend/screens', 'ui-ux/assets', 'ui-ux/styles', 'ui-ux/tokens']) tree(dir);
  fs.rmSync(path.join(out, 'frontend/app/dashboard.js'));
  copy('frontend/services/api_client.cloud.js', 'frontend/services/api_client.js');
  copy('frontend/app/dashboard.js', 'dashboard.js');
  copy('frontend/pages/cloud.html', 'index.html');
  copy('frontend/pages/index.html', 'portal.html');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'ui-ux/assets/manifest.webmanifest'), 'utf8'));
  fs.writeFileSync(path.join(out, 'manifest.webmanifest'), JSON.stringify({ ...manifest, start_url: '/portal.html' }, null, 2) + '\n');
  return out;
}
if (require.main === module) { build(); console.log('Đã dựng xong thư mục public/ cho bản đám mây.'); }
module.exports = { build };
