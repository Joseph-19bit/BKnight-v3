/** Tự kiểm tra từ cửa sổ dòng lệnh, dùng được cả khi web không mở được. */
const fs = require('node:fs'), net = require('node:net'); require('../backend/config/env').loadEnv();
const { TEP } = require('./lib/du_lieu'), { initializeDatabase } = require('../database/migrations/migrator'), CareRepository = require('../database/repositories/care_repository');
const { DeviceRegistry } = require('../backend/bridge/device_registry'), { probe } = require('../backend/bridge/radar_link'), { ZaloBot } = require('../backend/channels/zalo_bot'), { FamilyNotifier } = require('../backend/services/family_notifier'), { runSelfTest } = require('../backend/services/self_test');
const busy = port => new Promise(r => { const s = net.connect({ port, host: '127.0.0.1', timeout: 800 }); s.on('connect', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); s.on('timeout', () => { s.destroy(); r(false); }); });
(async () => {
  const devices = new DeviceRegistry().list(), real = fs.existsSync(TEP[0].tep) || devices.length > 0, target = real ? TEP[0] : TEP[1];
  console.log(`Kiểm tra ${target.ten}. Mất khoảng 10 giây.\n`);
  const isNew = !fs.existsSync(target.tep), db = initializeDatabase(isNew ? ':memory:' : target.tep, { seedDemo: false }), repo = new CareRepository.CareRepository(db); repo.lastBackup = () => require('../database/migrations/backup').listBackups(target.tep)[0];
  const monitors = new Map(), errors = new Map();
  for (const d of devices) try { const info = await probe(d, { timeoutMs: 5000 }); monitors.set(d.id, { connected: true, fps: () => info.fps ?? 10 }); if (repo.getDevice(d.id)) repo.setSetting('self_test', Date.now()); } catch (err) { errors.set(d.id, err.message); }
  const bot = new ZaloBot({ repo }), family = new FamilyNotifier({ repo, bot });
  const checks = await runSelfTest({ repo, bot, family, hardwareMode: real, pipeline: { monitors }, pool: real ? { view: () => devices.map(d => ({ ...d, room_id: d.id, link: { error: errors.get(d.id) } })) } : null });
  const port = real ? Number(process.env.RADAR_WEB_PORT || 3002) : Number(process.env.PORT || 3000); checks.push({ name: 'Cổng ' + port, status: 'ok', detail: await busy(port) ? 'BKnight (hoặc chương trình khác) đang mở' : 'Đang trống, mở BKnight được' });
  for (const c of checks) { console.log(`[${{ ok: 'ĐẠT', warn: 'NÊN XEM', fail: 'CHƯA ĐẠT' }[c.status]}] ${c.name}: ${c.detail}`); if (c.fix) console.log('    Cách sửa: ' + c.fix); }
  const bad = checks.filter(c => c.status === 'fail').length; console.log(bad ? `\n${bad} mục chưa đạt.` : '\nKhông có mục nào chưa đạt.'); db.close(); process.exit(bad ? 1 : 0);
})().catch(err => { console.log('LỖI:', err.message); process.exit(1); });
