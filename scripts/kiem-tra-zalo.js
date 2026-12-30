/** Kiểm tra Zalo Bot: token đúng chưa, có đọc và gửi được tin không. Chạy: node scripts/kiem-tra-zalo.js  (dừng máy chủ BKnight trước) */
require('../backend/config/env').loadEnv();
const { ZaloBot } = require('../backend/channels/zalo_bot');
const inUse = port => new Promise(r => { const s = require('node:net').connect({ port, host: '127.0.0.1', timeout: 500 }); s.on('connect', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); s.on('timeout', () => { s.destroy(); r(false); }); });
(async () => {
  if (await inUse(3002) || await inUse(3000)) { console.log('BKnight đang mở nên bot đang bận nhận tin. Hãy đóng cửa sổ BKnight rồi chạy lại, hoặc bấm "Gửi thử" ngay trên web.'); process.exitCode = 1; return; }
  const bot = new ZaloBot({ repo: null });
  if (!bot.enabled) { console.log('CHƯA CÓ TOKEN. Mở BKnight, vào mục Người thân, phần Zalo, và làm theo hướng dẫn ở đó. Xem thêm docs/ZALO.md.'); process.exitCode = 1; return; }
  try {
    const me = await bot.call('getMe');
    console.log('1. Token đúng. Tên bot:', me?.account_name || me?.display_name || me?.id);
  } catch (err) { console.log('1. LỖI:', err.message); process.exitCode = 1; return; }
  console.log('2. Bây giờ mở Zalo trên điện thoại, tìm bot và nhắn chữ bất kỳ (chờ tối đa 2 phút)...');
  const end = Date.now() + 120000;
  while (Date.now() < end) {
    let update;
    try { update = await bot.call('getUpdates', { timeout: '25' }, 40000); }
    catch (err) { if (err.timeout || err.code === 408) continue; console.log('   LỖI khi đọc tin:', err.message); process.exitCode = 1; return; }
    const m = (Array.isArray(update) ? update[0] : update)?.message;
    if (!m?.chat?.id) continue;
    console.log('   Đã nhận tin từ:', m.from?.display_name || 'người dùng');
    const r = await bot.send(String(m.chat.id), require('../backend/channels/family_messages').messages.test());
    console.log(r.ok ? '3. ĐÃ GỬI tin trả lời. Nếu điện thoại hiện tin là mọi thứ chạy tốt.' : '3. LỖI khi gửi: ' + r.error);
    process.exitCode = r.ok ? 0 : 1; return;
  }
  console.log('   Chưa thấy tin nào. Kiểm tra đã nhắn đúng bot chưa rồi chạy lại.'); process.exitCode = 1;
})();
