const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const KEEP = { 'truoc-nang-cap': 5, 'hang-ngay': 7, 'thu-cong': 10 };
const folder = file => path.join(path.dirname(file), 'backups');
const stamp = () => new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);

/** Chép nguyên vẹn cơ sở dữ liệu đang mở sang thư mục backups, giữ vài bản gần nhất của mỗi loại. */
function backupDatabase(db, file, kind = 'thu-cong') {
  const dir = folder(file); fs.mkdirSync(dir, { recursive: true });
  const base = path.basename(file, '.db') + '.' + kind + '.';
  let target = path.join(dir, base + stamp() + '.db');
  for (let i = 2; fs.existsSync(target); i++) target = path.join(dir, base + stamp() + '-' + i + '.db');
  db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
  const old = fs.readdirSync(dir).filter(f => f.startsWith(base)).sort().slice(0, -(KEEP[kind] || 5));
  for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  return target;
}

function listBackups(file) {
  try { return fs.readdirSync(folder(file)).filter(f => f.startsWith(path.basename(file, '.db') + '.') && f.endsWith('.db'))
    .map(f => ({ name: f, path: path.join(folder(file), f), at: fs.statSync(path.join(folder(file), f)).mtimeMs, bytes: fs.statSync(path.join(folder(file), f)).size })).sort((a, b) => b.at - a.at); } catch { return []; }
}

function isHealthy(file) {
  let db;
  try { db = new DatabaseSync(file, { readOnly: false }); db.exec('PRAGMA busy_timeout = 4000'); return db.prepare('PRAGMA quick_check(1)').get().quick_check === 'ok'; }
  catch (err) { if (/locked|busy/i.test(err.message)) throw new Error('Cơ sở dữ liệu đang bị chương trình khác giữ. Hãy đóng cửa sổ BKnight khác rồi mở lại.'); return false; }
  finally { try { db?.close(); } catch { /* đã hỏng thì thôi */ } }
}

/** Tệp hỏng: cất riêng ra để còn cứu, rồi lấy bản sao lưu mới nhất còn tốt. */
function restoreLatest(file) {
  const broken = file + '.hong-' + stamp();
  fs.renameSync(file, broken);
  for (const ext of ['-wal', '-shm']) if (fs.existsSync(file + ext)) fs.renameSync(file + ext, broken + ext);
  const good = listBackups(file).find(b => isHealthy(b.path));
  if (good) fs.copyFileSync(good.path, file);
  return good ? `Tệp dữ liệu bị hỏng, đã lấy lại bản sao lưu ${good.name}. Hãy kiểm tra lại cài đặt. Tệp hỏng cất ở ${path.basename(broken)}.`
    : `Tệp dữ liệu bị hỏng và chưa có bản sao lưu, phải bắt đầu lại từ đầu. Tệp hỏng cất ở ${path.basename(broken)}.`;
}

module.exports = { backupDatabase, listBackups, isHealthy, restoreLatest };
