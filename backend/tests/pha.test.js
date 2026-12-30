/** Các tình huống cố tình phá: đường dẫn lạ, cổng bị chiếm, phòng dị dạng, chạy dài. */
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net'), { spawn, spawnSync } = require('node:child_process');
const { createAppServer } = require('../app/server'), { until } = require('./ho_tro/gia_lap'), { monoNow } = require('../config/clock');
const ROOT = path.join(__dirname, '../..');

test('chạy được khi thư mục có dấu tiếng Việt và khoảng trắng; cổng bị chiếm thì nói cách sửa và thoát mã 98', async t => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bk-')), "Nhà của Nội (bản 3) 'thử'"); t.after(() => fs.rmSync(path.dirname(dir), { recursive: true, force: true }));
  for (const d of ['backend', 'database', 'frontend', 'ui-ux', 'scripts', 'package.json']) fs.cpSync(path.join(ROOT, d), path.join(dir, d), { recursive: true, filter: f => !/tests|data[\\/].+\.db|backups/.test(path.relative(ROOT, f)) });
  const blocker = net.createServer().listen(0, '127.0.0.1'); await new Promise(r => blocker.once('listening', r)); t.after(() => blocker.close());
  const env = { ...process.env, NODE_ENV: 'development', DEMO_MODE: 'true', PORT: String(blocker.address().port) }, busy = spawnSync(process.execPath, ['backend/app/server.js'], { cwd: dir, env, encoding: 'utf8', timeout: 20000 });
  assert.equal(busy.status, 98); assert.match(busy.stderr + busy.stdout, /Cổng \d+ đang bị chương trình khác dùng[\s\S]*PORT trong tệp \.env/);
  const free = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const child = spawn(process.execPath, ['backend/app/server.js'], { cwd: dir, env: { ...env, PORT: String(free) } }); t.after(() => child.kill('SIGKILL'));
  await until(async () => fetch(`http://127.0.0.1:${free}/`).then(r => r.ok, () => false), 'trang web mở được', 15000);
  for (const f of ['/frontend/app/main.js', '/ui-ux/styles/base.css', '/manifest.webmanifest']) assert.equal((await fetch(`http://127.0.0.1:${free}${f}`)).status, 200, f);
});

const SHAPES = { 'rất nhỏ': [1.2, 1.2], 'rất dài': [2, 18], 'rất rộng': [18, 2], 'bình thường nhưng không có vùng nào': [5, 4] };
for (const [name, [w, h]] of Object.entries(SHAPES)) test(`phòng ${name}: té vẫn báo, đi lại thì không, radar ở góc hay xoay đều không sập`, async t => {
  const app = createAppServer({ dbPath: ':memory:', hardwareMode: true, botOptions: false, seedDemo: true }); t.after(() => app.close());
  let clock = monoNow();
  for (const [mountX, angle] of [[w / 2, 90], [0, 45], [w, 135]]) for (const falls of [false, true]) {
    app.repo.saveRoomLayout('room-01', { widthM: w, heightM: h, zones: [], objects: [], sensors: [{ id: 's1', name: 'R', x_m: mountX, y_m: 0, angle_deg: angle, fov_deg: 120 }] }); app.pipeline.refresh();
    app.db.exec("DELETE FROM alert_deliveries; UPDATE chat_messages SET event_id = NULL; DELETE FROM outbox; UPDATE fall_events SET status = 'RESOLVED'"); const m = app.pipeline.monitor('room-01'); m.fsm.reset(); clock += 60000;
    for (let i = 0; i < 260; i++, clock += 100) {
      const s = i / 10, y = !falls ? h / 2 + Math.min(h / 2 - 0.2, 0.7) * Math.sin(s * 0.8) : s < 3 ? 0.2 + 0.05 * s : s < 3.6 ? 0.35 + 2.1 * (s - 3) : 1.6 + 0.004 * Math.sin(s * 7);
      app.pipeline.ingestFrame({ roomId: 'room-01', tsMs: clock, targets: [{ x_mm: 0, y_mm: Math.round(y * 1000), speed_cms: 0 }] });
    }
    const event = app.repo.getActiveEvent('room-01'), label = `radar ở ${mountX}, góc ${angle}`; if (event) { assert.ok(event.last_x >= 0 && event.last_x <= w && event.last_y >= 0 && event.last_y <= h, 'vị trí nằm trong phòng'); }
    if (!falls) assert.equal(event ?? null, null, label + ': đi lại mà báo'); else if (angle === 90 && h > 1.9) assert.ok(event, label + ': té mà không báo');
    JSON.stringify(app.pipeline.buildLiveState());
  }
});

test('các vùng chồng lên nhau và vùng tự cắt không làm hỏng việc xếp chỗ', async t => {
  const app = createAppServer({ dbPath: ':memory:', hardwareMode: true, botOptions: false, seedDemo: true }); t.after(() => app.close());
  const all = [[0, 0], [5, 0], [5, 4], [0, 4]], cross = [[0, 0], [5, 4], [5, 0], [0, 4]];
  app.repo.saveRoomLayout('room-01', { widthM: 5, heightM: 4, objects: [], zones: [{ id: 'a', name: 'A', zone_type: 'REST_ZONE', polygon: all }, { id: 'b', name: 'B', zone_type: 'HIGH_RISK_ZONE', polygon: all }, { id: 'c', name: 'C', zone_type: 'EXIT_ZONE', polygon: cross }], sensors: undefined }); app.pipeline.refresh();
  assert.ok(app.pipeline.buildLiveState().zones.length === 3);
});
