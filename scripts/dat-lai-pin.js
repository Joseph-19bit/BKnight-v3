/** Quên mã PIN: xóa mã của người quản lý. Lần mở kế tiếp, web sẽ mời đặt mã mới, và chỉ đặt được ngay trên máy tính này. */
const { DatabaseSync } = require('node:sqlite'), { coSan } = require('./lib/du_lieu'), { hoi } = require('./lib/hoi');
(async () => {
  const list = coSan(); if (!list.length) return console.log('Chưa có dữ liệu nào, nên chưa có mã PIN để đặt lại. Hãy mở BKnight.');
  console.log('Việc này xóa mã PIN của người quản lý. Sơ đồ phòng, người thân và lịch sử được giữ nguyên.\nHãy đóng cửa sổ BKnight đang chạy trước.');
  if ((await hoi('Gõ C rồi Enter để tiếp tục, phím khác để thôi: ')).toUpperCase() !== 'C') return console.log('Đã thôi, chưa đổi gì.');
  for (const { ten, tep } of list) {
    const db = new DatabaseSync(tep); db.exec('PRAGMA busy_timeout = 4000; PRAGMA foreign_keys = ON');
    try { if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'users'").get()) continue; db.exec("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role = 'ADMIN'); DELETE FROM users WHERE role = 'ADMIN'"); console.log(`Đã xóa mã PIN quản lý của ${ten}.`); } finally { db.close(); }
  }
  console.log('Xong. Mở lại BKnight trên máy tính này để đặt mã mới.');
})().catch(err => { console.log('LỖI:', /locked|busy/i.test(err.message) ? 'BKnight đang chạy. Hãy đóng cửa sổ BKnight rồi thử lại.' : err.message); process.exitCode = 1; });
