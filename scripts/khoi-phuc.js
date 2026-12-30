/** Lấy lại dữ liệu từ bản sao lưu. Bản đang dùng được cất riêng, không bị xóa. */
const fs = require('node:fs'), { coSan } = require('./lib/du_lieu'), { hoi } = require('./lib/hoi'), { listBackups, isHealthy } = require('../database/migrations/backup');
(async () => {
  const list = coSan().flatMap(t => listBackups(t.tep).map(b => ({ ...b, ...t }))); if (!list.length) return console.log('Chưa có bản sao lưu nào.');
  console.log('Hãy đóng cửa sổ BKnight đang chạy trước.\nCác bản sao lưu:'); list.forEach((b, i) => console.log(`  ${i + 1}. ${new Date(b.at).toLocaleString('vi-VN')}, ${b.ten}, ${(b.bytes / 1e6).toFixed(1)} MB${/truoc-nang-cap/.test(b.name) ? ', trước khi nâng cấp' : ''}`));
  const b = list[Number(await hoi('Gõ số của bản muốn lấy lại rồi Enter, để trống để thôi: ')) - 1]; if (!b) return console.log('Đã thôi, chưa đổi gì.');
  if (!isHealthy(b.path)) throw new Error('Bản sao lưu này bị hỏng. Hãy chọn bản khác.');
  const old = b.tep + '.truoc-khoi-phuc-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(b.tep + ext)) fs.renameSync(b.tep + ext, old + ext);
  fs.copyFileSync(b.path, b.tep); console.log('Đã lấy lại. Dữ liệu trước đó được cất ở:\n  ' + old + '\nMở lại BKnight để kiểm tra.');
})().catch(err => { console.log('LỖI:', ['EBUSY', 'EPERM'].includes(err.code) ? 'BKnight đang chạy. Hãy đóng cửa sổ BKnight rồi thử lại.' : err.message); process.exitCode = 1; });
