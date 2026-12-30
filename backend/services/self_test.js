const fs = require('node:fs');
const path = require('node:path');
const { ROOT, LOCAL_DIR } = require('../config/secrets');

/**
 * Tự kiểm tra: mỗi mục trả về {name, status: 'ok' | 'warn' | 'fail', detail, fix}.
 * Dùng chung cho nút "Tự kiểm tra" trên web và tệp TU-KIEM-TRA.bat.
 */
async function runSelfTest({ repo, pipeline = null, pool = null, bot = null, family = null, hardwareMode = false }) {
  const checks = [], add = (name, status, detail, fix = '') => checks.push({ name, status, detail, fix });

  const [major, minor] = process.versions.node.split('.').map(Number), enough = major > 22 || (major === 22 && minor >= 13);
  add('Node.js', enough ? 'ok' : 'fail', 'Phiên bản ' + process.versions.node, enough ? '' : 'Cài bản LTS mới tại nodejs.org.');

  try {
    const ok = repo.db.prepare('PRAGMA quick_check(1)').get().quick_check === 'ok';
    repo.setSetting('self_test', Date.now());
    add('Cơ sở dữ liệu', ok ? 'ok' : 'fail', ok ? 'Đọc và ghi được' : 'Tệp dữ liệu có chỗ hỏng', ok ? '' : 'Tắt rồi mở lại BKnight, hệ thống sẽ tự lấy bản sao lưu gần nhất.');
  } catch (err) { add('Cơ sở dữ liệu', 'fail', err.message, 'Kiểm tra ổ đĩa còn chỗ, và không mở hai cửa sổ BKnight cùng lúc.'); }

  try {
    const disk = fs.statfsSync(ROOT), freeGb = disk.bavail * disk.bsize / 1e9;
    add('Dung lượng ổ đĩa', freeGb < 0.2 ? 'fail' : freeGb < 1 ? 'warn' : 'ok', `Còn trống ${freeGb.toFixed(1).replace('.', ',')} GB`, freeGb < 1 ? 'Xóa bớt tệp. Ổ đĩa đầy thì không lưu được cảnh báo.' : '');
  } catch { add('Dung lượng ổ đĩa', 'warn', 'Không đọc được', ''); }

  if (hardwareMode && pool) {
    const devices = pool.view();
    if (!devices.length) add('Radar', 'fail', 'Chưa gắn radar nào', 'Vào mục Thiết bị, bấm "Gắn radar".');
    for (const d of devices) {
      const m = pipeline.monitors.get(d.room_id), fps = m?.connected ? m.fps() : null, health = repo.getDevice(d.id)?.health_json ? JSON.parse(repo.getDevice(d.id).health_json) : {};
      if (!m?.connected) { add(`Radar ${d.name}`, 'fail', d.link.error || 'Chưa nhận được dữ liệu', 'Kiểm tra nguồn điện của ESP32, và máy tính phải cùng mạng Wi-Fi với nó.'); continue; }
      add(`Radar ${d.name}`, 'ok', `Đang nhận dữ liệu từ ${d.host}`, '');
      add(`Tốc độ đọc ${d.name}`, fps >= 8 ? 'ok' : fps >= 5 ? 'warn' : 'fail', `${String(fps).replace('.', ',')} khung mỗi giây`, fps >= 8 ? '' : 'Dưới 8 khung mỗi giây dễ bỏ sót cú té. Đưa ESP32 lại gần bộ phát Wi-Fi.');
      add(`Phần mềm ESP32 ${d.name}`, health.protocol === 2 ? 'ok' : 'warn', health.protocol === 2 ? 'Bản ' + (health.fw || '3') : 'Bản cũ, vẫn dùng được', health.protocol === 2 ? '' : 'Nạp bản mới để không mất dữ liệu khi Wi-Fi khựng. Xem docs/LAP-DAT.md.');
      if (health.rssi) add(`Sóng Wi-Fi ${d.name}`, health.rssi > -70 ? 'ok' : health.rssi > -80 ? 'warn' : 'fail', `${health.rssi} dBm`, health.rssi > -70 ? '' : 'Sóng yếu. Đưa ESP32 lại gần bộ phát Wi-Fi.');
    }
  } else add('Radar', 'ok', 'Bản trình diễn, không cần radar', '');

  const people = repo.db.prepare('SELECT COUNT(*) AS n, SUM(zalo_bot_chat_id IS NOT NULL) AS linked FROM caregivers').get();
  add('Người thân', people.n ? 'ok' : 'fail', people.n ? `${people.n} người, ${people.linked || 0} người đã nối Zalo` : 'Chưa có ai', people.n ? '' : 'Vào mục Người thân để thêm.');
  if (!bot?.enabled) add('Zalo Bot', hardwareMode ? 'fail' : 'warn', 'Chưa cài', 'Vào mục Người thân, phần Zalo. Mất khoảng 5 phút, miễn phí.');
  else { try { const me = await bot.call('getMe', {}, 8000); add('Zalo Bot', 'ok', 'Token đúng' + (me?.account_name ? ', ' + me.account_name : ''), ''); } catch (err) { add('Zalo Bot', 'fail', err.message, 'Kiểm tra Internet. Nếu token sai, lấy lại token từ Zalo Bot Manager.'); } }
  if (hardwareMode && family) add('Gửi tin thật', family.liveAlerts ? 'ok' : 'warn', family.liveAlerts ? 'Đang bật' : 'Đang tắt, tin chỉ hiện trên web', family.liveAlerts ? '' : 'Khi đã gửi thử thành công, vào mục Người thân và bật "Gửi tin thật".');

  const backups = repo.lastBackup?.();
  add('Sao lưu', backups ? 'ok' : 'warn', backups ? 'Bản gần nhất: ' + new Date(backups.at).toLocaleString('vi-VN') : 'Chưa có bản nào', backups ? '' : 'Hệ thống tự sao lưu mỗi ngày khi đang chạy.');
  if (fs.existsSync(path.join(LOCAL_DIR, 'cloud-link.json'))) add('Bản đám mây', 'ok', 'Đã cấu hình', '');
  return checks;
}
module.exports = { runSelfTest };
