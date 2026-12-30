const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { initializeDatabase, LATEST } = require('../../database/migrations/migrator');
const { listBackups, backupDatabase } = require('../../database/migrations/backup');
const { CareRepository } = require('../../database/repositories/care_repository');
const { createAppServer } = require('../app/server');
const { fakeZalo, until } = require('./ho_tro/gia_lap');
process.env.DEMO_MODE = 'true';

const OLD = fs.readFileSync(path.join(__dirname, 'ho_tro/du_lieu_ban_2_1.sql'), 'utf8');
function folder(t) { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-dữ liệu ')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return path.join(dir, 'radar-live-prototype.db'); }
function oldFile(t) { const file = folder(t), db = new DatabaseSync(file); db.exec(OLD); db.close(); return file; }

test('nâng cấp từ bản 2.1: sao lưu trước, giữ nguyên nhà, phòng, người thân, liên kết Zalo và lịch sử', t => {
  const file = oldFile(t), db = initializeDatabase(file, { seedDemo: false }), repo = new CareRepository(db), ctx = repo.getRoomContext('room-01');
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, LATEST); assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
  assert.equal(ctx.house.name, 'Nhà thật của nhóm'); assert.equal(ctx.room.name, 'Phòng bà'); assert.equal(ctx.elderly.full_name, 'Bà Nội (80 tuổi)'); assert.equal(ctx.objects[0].name, 'Ghế mây');
  assert.equal(ctx.caregivers[0].zalo_bot_chat_id, 'chat-A'); assert.equal(repo.getEventById('evt-cu-dong').status, 'RESOLVED');
  const [backup] = listBackups(file); assert.match(backup.name, /truoc-nang-cap/); const old = new DatabaseSync(backup.path); assert.equal(old.prepare('SELECT COUNT(*) n FROM fall_events').get().n, 2); old.close(); db.close();
  const again = initializeDatabase(file, { seedDemo: false }); assert.equal(listBackups(file).length, 1, 'mở lần sau không sao lưu nữa'); again.close();
});

test('nâng cấp khi đang có cảnh báo mở và tin chưa gửi: người nhà vẫn nhận được tin', async t => {
  const file = oldFile(t), zalo = await fakeZalo(), saved = [process.env.RADAR_LIVE_ALERTS, process.env.DEMO_MODE]; process.env.RADAR_LIVE_ALERTS = 'true'; process.env.DEMO_MODE = 'false';
  const app = createAppServer({ dbPath: file, hardwareMode: true, seedDemo: false, botOptions: { token: 't', apiBase: zalo.url } }); await app.start(0);
  t.after(async () => { await app.close(); zalo.close(); [process.env.RADAR_LIVE_ALERTS, process.env.DEMO_MODE] = saved.map(v => v ?? ''); });
  await until(() => zalo.to('chat-A').length === 1, 'tin bị kẹt từ bản 2.1'); assert.match(zalo.to('chat-A')[0].text, /Bà Nội, phòng bà/); assert.equal(app.fsm.state, 'ESCALATED'); assert.ok(app.repo.getEventById('evt-dang-mo').next_step_at > Date.now());
});

test('bản 2.1 vẫn đọc được dữ liệu sau khi đã nâng cấp (quay lại bản cũ)', t => {
  const file = oldFile(t); initializeDatabase(file, { seedDemo: false }).close();
  const db = new DatabaseSync(file); // các câu lệnh lấy nguyên văn từ care_repository.js của bản 2.1
  db.prepare("INSERT INTO fall_events (id, room_id, event_type, status, last_x, last_y, zone_name, zone_type, snapshot_svg, triggered_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run('e', 'room-01', 'F', 'CONFIRMED_ALERT', 1, 1, 'P', 'W', '', 1);
  db.prepare('INSERT INTO caregivers (id, elderly_id, full_name, phone_e164, channel, zalo_user_id, priority_order, wait_seconds, last_zalo_interaction_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run('c', 'elderly-01', 'A', '+84901234567', 'ZALO', '', 9, 12, 0);
  db.prepare("INSERT INTO devices (device_id, room_id, status, last_heartbeat_at, rssi_dbm, battery_pct, offline_threshold_sec, firmware_version) VALUES (?, ?, 'ONLINE', ?, -55, 100, 20, 'v1')").run('d', 'room-01', 1);
  db.prepare('INSERT INTO room_zones (id, room_id, name, zone_type, polygon_json, max_idle_sec) VALUES (?, ?, ?, ?, ?, ?)').run('z', 'room-01', 'V', 'REST_ZONE', '[]', 20); db.close();
});

test('tệp dữ liệu hỏng: cất riêng, tự lấy bản sao lưu gần nhất, không sập', t => {
  const file = folder(t); let db = initializeDatabase(file, { seedDemo: true }); db.exec("UPDATE houses SET name = 'Đã lưu' WHERE id = 'house-01'"); backupDatabase(db, file, 'hang-ngay'); db.close();
  for (const f of [file + '-wal', file + '-shm']) fs.rmSync(f, { force: true }); fs.writeFileSync(file, 'rác '.repeat(5000));
  db = initializeDatabase(file, { seedDemo: false }); assert.equal(db.prepare("SELECT name FROM houses WHERE id = 'house-01'").get().name, 'Đã lưu'); assert.ok(fs.readdirSync(path.dirname(file)).some(f => f.includes('.hong-')));
  assert.match(db.prepare('SELECT summary FROM command_logs ORDER BY id DESC LIMIT 1').get().summary, /bị hỏng, đã lấy lại bản sao lưu/); db.close();
});

test('cơ sở dữ liệu bị chương trình khác khóa thì báo cách sửa', t => {
  const file = folder(t); initializeDatabase(file, { seedDemo: true }).close(); const lock = new DatabaseSync(file); lock.exec('PRAGMA journal_mode = DELETE; BEGIN EXCLUSIVE'); t.after(() => lock.close());
  assert.throws(() => initializeDatabase(file, { seedDemo: false }), /chương trình khác giữ/);
});

test('radar thật chạy lần đầu thì nhà trống, không có dữ liệu mẫu hay số điện thoại giả', t => {
  const app = createAppServer({ dbPath: folder(t), hardwareMode: true, botOptions: false, seedDemo: false }); t.after(() => app.close());
  const s = app.pipeline.buildLiveState(); assert.deepEqual([s.houses.length, s.rooms.length, s.caregivers.length, s.room], [0, 0, 0, null]); assert.equal(app.pipeline.ingestFrame({ targets: [] }), null);
});

test('xuất, xóa hẳn rồi nhập lại một nhà: đủ dữ liệu, không kèm định danh Zalo, nhà khác không bị ảnh hưởng', t => {
  const db = initializeDatabase(':memory:'), repo = new CareRepository(db); t.after(() => db.close()); db.exec("UPDATE caregivers SET zalo_bot_chat_id = 'bi-mat'");
  const e = repo.createFallEvent({ roomId: 'room-01', eventType: 'F', status: 'RESOLVED', lastX: 1, lastY: 1, zoneName: 'P', zoneType: 'WALK_ZONE', snapshotSvg: '', triggeredAt: 5 }); repo.recordDelivery({ eventId: e.id, caregiverId: 'cg-01', channel: 'X', deliveryStatus: 'S', messageText: 'm', sentAt: 5 });
  const text = JSON.stringify(repo.exportHousehold('house-01')); assert.equal(text.includes('bi-mat'), false); const before = JSON.parse(text).tables;
  assert.equal(repo.deleteHousehold('house-01'), true); assert.equal(repo.getHouseSettings('house-01'), null); assert.ok(repo.getRoomContext('room-03'), 'nhà khác còn nguyên');
  for (const table of ['rooms', 'caregivers', 'fall_events', 'alert_deliveries', 'devices', 'telemetry_logs']) assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE CAST(${table === 'telemetry_logs' ? 'device_id' : 'rowid'} AS TEXT) LIKE '%room-01'`).get().n, 0, table);
  const id = repo.importHousehold(JSON.parse(text)), after = repo.exportHousehold(id).tables; for (const name of Object.keys(before)) assert.equal(after[name].length, before[name].length, name);
  assert.equal(after.rooms[0].name, before.rooms[0].name); assert.notEqual(after.rooms[0].id, before.rooms[0].id); assert.throws(() => repo.importHousehold({ format: 'khác' }), /không phải tệp dữ liệu BKnight/);
});
