const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAppServer } = require('../app/server');
const { RadarLink, probe } = require('../bridge/radar_link');
const { DevicePool } = require('../bridge/device_pool');
const { DeviceRegistry } = require('../bridge/device_registry');
const { parseFrames } = require('../bridge/ingest');
const { fakeEsp, wait, until } = require('./ho_tro/gia_lap');
process.env.DEMO_MODE = 'true';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bk-thử có dấu-'));
/** Nối một ESP32 giả vào bộ phát hiện thật, cho rớt mạng `outageMs` đúng lúc té (giây 3 đến 3,6). */
async function fallThroughOutage(protocol, outageMs) {
  const esp = await fakeEsp({ protocol }), app = createAppServer({ dbPath: ':memory:', hardwareMode: true, botOptions: false }); let suspectedAt = null, missed = 0;
  const link = new RadarLink({ device: esp, onFrame: f => { app.pipeline.ingestFrame({ tsMs: f.tsMs, targets: f.targets }); if (app.fsm.state === 'SUSPECT') suspectedAt ??= Date.now() - esp.born; } });
  link.start(); await wait(2900 - (Date.now() - esp.born)); if (outageMs) esp.outage(outageMs);
  await wait(2600 + 100); missed = link.missed; link.stop(); esp.close(); const state = app.fsm.state; await app.close();
  return { state, suspectedAt, missed, protocol: link.protocol };
}

test('phần mềm mới chạy được với firmware cũ và firmware mới, tự chọn giao thức', async () => {
  const [v1, v2] = await Promise.all([fallThroughOutage(1, 0), fallThroughOutage(2, 0)]);
  assert.equal(v1.protocol, 1); assert.equal(v2.protocol, 2);
  assert.equal(v1.state, 'SUSPECT', 'firmware cũ vẫn thấy cú té'); assert.equal(v2.state, 'SUSPECT');
});

test('rớt mạng 1 giây đúng lúc té: firmware mới vẫn nhận ra nhờ bộ đệm', async () => {
  const r = await fallThroughOutage(2, 1000);
  assert.equal(r.state, 'SUSPECT'); assert.equal(r.missed, 0, 'không sót khung nào');
});

test('khóa sai, dữ liệu sai và thiết bị khởi động lại đều được xử lý rõ ràng', async t => {
  const esp = await fakeEsp(); t.after(() => esp.close()); await wait(250);
  await assert.rejects(() => probe({ ...esp, host: esp.host, port: esp.port, token: 'cd'.repeat(32) }), /Sai khóa/);
  assert.equal((await probe(esp)).protocol, 2);
  assert.equal(parseFrames({ v: 2, boot: 1, now: 1, last: 1, f: [[1, 0, 1, 2]] }), null); assert.equal(parseFrames({ v: 2, boot: 1, now: 1, last: 1, f: [[1, 0, 'x', 2, 3]] }), null);
  assert.deepEqual(parseFrames({ v: 2, boot: 1, now: 1, last: 1, f: [[1, 0, 99999, 2, 3]] }).frames[0].targets, [], 'chấm vô lý bị bỏ, khung vẫn dùng được');
  const got = [], link = new RadarLink({ device: esp, onFrame: f => got.push(f) }); link.start(); await wait(600); const before = got.length; esp.reboot(); await wait(900); link.stop();
  assert.ok(got.length > before + 4, 'vẫn nhận tiếp sau khi ESP32 khởi động lại'); assert.ok(got.every((f, i) => !i || f.tsMs > got[i - 1].tsMs), 'thời gian luôn tăng');
});

test('ESP32 đổi địa chỉ IP: tự tìm lại bằng khóa, không cần sửa cấu hình', async t => {
  const dir = temp(), token = '12'.repeat(32), old = await fakeEsp({ token, host: '127.0.0.1' }), port = old.port;
  const app = createAppServer({ dbPath: path.join(dir, 'a.db'), hardwareMode: true, botOptions: false, seedDemo: true });
  const registry = new DeviceRegistry(dir); registry.put({ id: 'radar-room-01', name: 'Radar 1', host: '127.0.0.1', port, token, roomId: 'room-01' });
  const pool = new DevicePool({ app, registry, scanner: async () => ({ found: ['127.0.0.3', '127.0.0.2'] }) }); pool.start(); app.pool = pool;
  let moved, stranger; t.after(async () => { moved?.close(); stranger?.close(); await app.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  await until(() => app.pipeline.monitor('room-01').connected, 'kết nối lần đầu');
  old.close(); stranger = await fakeEsp({ token: 'ee'.repeat(32), host: '127.0.0.3', port }); moved = await fakeEsp({ token, host: '127.0.0.2', port });
  await wait(300);
  assert.equal(await pool.locate(registry.get('radar-room-01')), '127.0.0.2', 'bỏ qua thiết bị lạ, chỉ nhận đúng khóa');
  assert.equal(new DeviceRegistry(dir).get('radar-room-01').host, '127.0.0.2', 'địa chỉ mới được nhớ lại');
});

test('cấu hình radar-link.json của bản 2.1 được đọc tự động', () => {
  const dir = temp(); fs.writeFileSync(path.join(dir, 'radar-link.json'), '\uFEFF' + JSON.stringify({ deviceIp: '172.20.10.3', webPort: 3002, devicePort: 3443, token: 'a'.repeat(64) }));
  const r = new DeviceRegistry(dir); assert.deepEqual(r.list().map(d => [d.id, d.host, d.port]), [['radar-room-01', '172.20.10.3', 3443]]);
  r.update('radar-room-01', { roomId: 'room-01' }); assert.ok(fs.existsSync(path.join(dir, 'devices.json')) && fs.existsSync(path.join(dir, 'radar-link.json')), 'tệp cũ còn nguyên để quay lại bản 2.1');
  fs.rmSync(dir, { recursive: true, force: true });
});
