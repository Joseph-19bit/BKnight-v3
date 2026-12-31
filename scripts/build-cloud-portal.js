const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const OLD = new Set(['portal.js', 'portal.css', 'family-care-hero.png', 'oa-avatar.svg']);

function build(out = path.join(root, 'public')) {
  const allowed = [path.join(root, 'public'), path.join(root, '.local', 'web-check')];
  if (!allowed.includes(out) || fs.realpathSync(root) !== root) throw Error('Thư mục đích không hợp lệ');
  function check(file) {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (stat && (stat.isSymbolicLink() || fs.realpathSync(file) !== file || (stat.isFile() && stat.nlink > 1)))
      throw Error('Không ghi qua liên kết: ' + file);
  }
  const files = new Map();
  function copy(from, to = from) {
    const src = path.join(root, from);
    check(src);
    files.set(to, fs.readFileSync(src));
  }
  function tree(dir) {
    check(path.join(root,dir));
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes:true })) {
      const name = dir + '/' + e.name;
      if (OLD.has(e.name) || name === 'frontend/app/dashboard.js') continue;
      if (e.isDirectory()) tree(name);
      else if (e.isFile()) copy(name);
      else throw Error('Liên kết trong nguồn: ' + name);
    }
  }
  for (const dir of ['frontend','ui-ux','frontend/pages','frontend/services','.local']) check(path.join(root,dir));
  for (const dir of ['frontend/app','frontend/components','frontend/screens','ui-ux/assets','ui-ux/styles','ui-ux/tokens']) tree(dir);
  copy('frontend/services/api_client.cloud.js','frontend/services/api_client.js');
  copy('frontend/app/dashboard.js','dashboard.js');
  copy('frontend/pages/cloud.html','index.html');
  copy('frontend/pages/index.html','portal.html');
  const manifest = JSON.parse(files.get('ui-ux/assets/manifest.webmanifest'));
  files.set('manifest.webmanifest', Buffer.from(JSON.stringify({...manifest,start_url:'/portal.html'},null,2)+'\n'));
  check(out);
  if (fs.existsSync(out)) {
    function inspect(dir) {
      for (const e of fs.readdirSync(dir,{withFileTypes:true})) {
        const file = path.join(dir,e.name);
        check(file);
        if (e.isDirectory()) inspect(file);
        else if (!files.has(path.relative(out,file).split(path.sep).join('/'))) throw Error('Tệp ngoài danh sách: '+file);
      }
    }
    inspect(out);
  }
  for (const [name,data] of files) {
    const dest = path.join(out,name);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    if (fs.existsSync(dest) && data.equals(fs.readFileSync(dest))) continue;
    fs.writeFileSync(dest+'.new',data,{flag:'wx'});
    fs.renameSync(dest+'.new',dest);
  }
  return out;
}
if (require.main === module) build();
module.exports = { build };
