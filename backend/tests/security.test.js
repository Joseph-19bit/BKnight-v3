const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createAppServer } = require('../app/server');
const { apiTable } = require('../../scripts/lib/api_table');
const { until, wait } = require('./ho_tro/gia_lap');
process.env.DEMO_MODE = 'true';

function client(port) {
  let cookie = '', csrf = '';
  const call = (method, url, body, headers = {}) => new Promise((resolve, reject) => {
    const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const r = http.request({ port, method, path: url, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text), ...(cookie ? { Cookie: cookie } : {}), ...(csrf ? { 'X-CSRF': csrf } : {}), ...headers } }, res => {
      let raw = ''; res.on('data', d => { raw += d; }); res.on('end', () => { let json = null; try { json = JSON.parse(raw); } catch { /* không phải JSON */ } resolve({ status: res.statusCode, headers: res.headers, json, raw }); });
    });
    r.on('error', reject); r.end(text);
  });
  return { call, async login(pin) { const r = await call('POST', '/api/auth/login', { pin }); if (r.status === 200) { cookie = r.headers['set-cookie'][0].split(';')[0]; csrf = r.json.csrf; } return r; }, get csrf() { return csrf; }, set csrf(v) { csrf = v; }, get cookie() { return cookie; }, set cookie(v) { cookie = v; } };
}
async function start(t, options = {}) {
  const app = createAppServer({ dbPath: ':memory:', botOptions: false, ...options }); await app.start(0); t.after(() => app.close());
  const port = app.server.address().port, guest = client(port), admin = client(port), family = client(port);
  assert.equal((await guest.call('POST', '/api/auth/setup', { pin: 'quanly-2026' })).status, 200); await admin.login('quanly-2026');
  assert.equal((await admin.call('POST', '/api/users', { name: 'Em Nam', role: 'FAMILY', pin: 'nguoinha-01' })).status, 200); await family.login('nguoinha-01');
  return { app, port, guest, admin, family };
}

test('từng đường API: khách bị chặn, người thân không làm được việc của người quản lý', async t => {
  const { app, guest, family } = await start(t);
  for (const r of app.routes) {
    const url = r.path.replace(/:\w+/g, 'khong-co'), label = `${r.method} ${r.path}`;
    if (r.role === 'PUBLIC') { assert.notEqual((await guest.call(r.method, url, r.method === 'GET' ? undefined : {})).status, 403, label); continue; }
    assert.equal((await guest.call(r.method, url, r.method === 'GET' ? undefined : {})).status, 403, label + ' phải chặn khách');
    if (['ADMIN', 'DEVICE'].includes(r.role)) assert.equal((await family.call(r.method, url, r.method === 'GET' ? undefined : {})).status, 403, label + ' phải chặn người thân');
    else if (r.path !== '/api/stream' && r.path !== '/api/auth/logout') assert.notEqual((await family.call(r.method, url, r.method === 'GET' ? undefined : {})).status, 403, label + ' người thân phải dùng được');
  }
  assert.ok(app.routes.length > 50); assert.equal((await guest.call('GET', '/api/khong-ton-tai')).status, 403, 'không lộ đường nào có thật');
});

test('bảng API trong tài liệu khớp với mã nguồn', () => {
  const doc = fs.readFileSync(path.join(__dirname, '../../docs/API.md'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(doc.includes(apiTable().trim()), 'Chạy: node scripts/tao-bang-api.js');
});

test('lần đầu bắt đặt PIN riêng; PIN mặc định cũ và PIN dễ đoán bị từ chối', async t => {
  const app = createAppServer({ dbPath: ':memory:', botOptions: false }); await app.start(0); t.after(() => app.close()); const c = client(app.server.address().port);
  assert.equal((await c.call('GET', '/api/auth/session')).json.needSetup, true);
  for (const pin of ['admin123', '123456', '111111', 'abc']) assert.equal((await c.call('POST', '/api/auth/setup', { pin })).status, 400, pin);
  assert.equal((await c.login('admin123')).status, 401); assert.equal((await c.call('POST', '/api/auth/setup', { pin: 'mã riêng 77' })).status, 200);
  assert.equal((await c.call('POST', '/api/auth/setup', { pin: 'chiem-quyen-1' })).status, 409, 'không đặt lại được lần hai'); assert.equal((await c.login('mã riêng 77')).status, 200);
});

test('phiên: cookie an toàn, thu hồi được, đổi PIN thì phiên cũ hết hiệu lực, chống CSRF', async t => {
  const { admin, family, port } = await start(t), again = await admin.login('quanly-2026');
  assert.match(again.headers['set-cookie'][0], new RegExp(`^bk_session_${port}=[\\w-]{40,}; Path=/; HttpOnly; SameSite=Strict`)); assert.equal(/token/i.test(again.raw), false);
  const good = admin.csrf; admin.csrf = 'sai'; assert.equal((await admin.call('POST', '/api/maintenance', { resume: true })).status, 403); admin.csrf = good;
  assert.equal((await admin.call('POST', '/api/maintenance', { resume: true }, { Origin: 'http://trang-xau.example' })).status, 403); assert.equal((await admin.call('POST', '/api/maintenance', { resume: true }, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await admin.call('POST', '/api/maintenance', { resume: true })).status, 200);
  assert.equal((await family.call('GET', '/api/state')).status, 200); const list = (await admin.call('GET', '/api/sessions')).json.sessions, target = list.find(s => s.name === 'Em Nam');
  assert.equal((await admin.call('DELETE', '/api/sessions/' + target.id)).status, 200); assert.equal((await family.call('GET', '/api/state')).status, 403, 'phiên bị thu hồi');
  const other = client(port); await other.login('quanly-2026'); const changed = await admin.call('POST', '/api/auth/pin', { current: 'quanly-2026', pin: 'quanly-moi-9' }); assert.equal(changed.status, 200);
  assert.equal((await other.call('GET', '/api/state')).status, 403); assert.equal((await other.login('quanly-2026')).status, 401);
});

test('header bảo vệ có ở mọi phản hồi; tên máy lạ bị chặn; tệp nội bộ không lấy được', async t => {
  const { guest, admin } = await start(t);
  for (const url of ['/', '/frontend/app/main.js', '/api/health', '/khong-co']) { const h = (await guest.call('GET', url)).headers; assert.match(h['content-security-policy'], /default-src 'self'/, url); assert.doesNotMatch(h['content-security-policy'], /unsafe/); assert.equal(h['x-frame-options'], 'DENY'); assert.equal(h['x-content-type-options'], 'nosniff'); }
  assert.equal((await admin.call('GET', '/api/state', undefined, { Host: 'ke-xau.example:80' })).status, 403);
  for (const url of ['/.env', '/frontend/../.env', '/frontend/%2e%2e/.env', '/ui-ux/..%2f.local/secrets.json', '/database/data/radar_demo.db', '/backend/app/server.js', '/uploads/a.png', '/frontend/%00', '/%']) assert.equal((await guest.call('GET', url)).status, 404, url);
});

test('dữ liệu xấu không làm sập máy chủ và báo lỗi bằng tiếng Việt', async t => {
  const { app, admin, port } = await start(t), big = 'x'.repeat(70000);
  for (const [method, url, body, status] of [['POST', '/api/caregivers', '{hỏng', 400], ['POST', '/api/caregivers', '[1]', 400], ['POST', '/api/caregivers', { full_name: big, phone_e164: '0901234567' }, 413], ['POST', '/api/caregivers', { full_name: 'A', phone_e164: '12' }, 400], ['POST', '/api/caregivers', { full_name: 'x'.repeat(200), phone_e164: '0901234567' }, 400],
    ['PUT', '/api/rooms/room-01/layout', { width_m: 1e9 }, 400], ['PUT', '/api/rooms/room-01/layout', { objects: [{ name: 'Ghế', object_type: 'CHAIR', polygon: [[0, 0], [9, 0], [9, 1], [0, 1]] }] }, 400], ['PUT', '/api/rooms/room-01/layout', { objects: null, zones: 'x' }, 400], ['POST', '/api/demo/telemetry', { room_point: { x: 'a', y: 1 } }, 400], ['POST', '/api/demo/telemetry', { targets: [{ x_mm: 1e12, y_mm: 0 }] }, 400],
    ['POST', '/api/family/action', { event_id: "x' OR 1=1", action: 'ack' }, 400], ['POST', '/api/import', { data: { format: 'bknight-household', version: 1, tables: { houses: [{ id: 1 }] } } }, 400], ['POST', '/api/rooms/room-01/background', { data_url: 'data:image/png;base64,AAAA' }, 400], ['GET', '/api/events?before=abc&result=xyz', undefined, 200], ['GET', '/api/rooms/%E0%A4%A/background', undefined, 404], ['PATCH', '/api/state', {}, 405]]) {
    const r = await admin.call(method, url, body); assert.equal(r.status, status, `${method} ${url} ${JSON.stringify(body)?.slice(0, 60)}: ${r.raw.slice(0, 120)}`); if (status >= 400) { assert.ok(r.json.error.length > 5); assert.doesNotMatch(r.json.error, /undefined|TypeError|SQLITE|at /); }
  }
  assert.equal(app.repo.exportHousehold('house-01').tables.houses.length, 1); // nhập dở dang phải được hoàn tác
  const raw = text => new Promise(resolve => { const s = require('node:net').connect(port, '127.0.0.1', () => s.write(text)); s.on('data', () => s.destroy()); s.on('error', () => {}); s.on('close', resolve); setTimeout(() => s.destroy(), 500); });
  await raw('XIN CHAO\r\n\r\n'); await raw('GET //\\ HTTP/1.1\r\nHost: a b[\r\n\r\n'); await raw('POST /api/auth/login HTTP/1.1\r\nHost: localhost\r\nContent-Length: 99999999\r\n\r\nabc');
  assert.equal((await admin.call('GET', '/api/health')).status, 200);
});

test('tên có thẻ HTML, có dấu và rất dài được lưu nguyên, ảnh sơ đồ không bị chèn mã', async t => {
  const { app, admin } = await start(t), evil = '<img src=x onerror=alert(1)> "Bà" & Ông';
  assert.equal((await admin.call('PUT', '/api/rooms/room-01/settings', { name: evil, floor_label: 'Tầng ấm áp' })).status, 200); app.pipeline.refresh();
  const e = app.pipeline.handleConfirmedAlert({ ctx: app.repo.getRoomContext('room-01'), alertPoint: { x: 1, y: 1 }, alertZone: { name: '</text><script>', zone_type: 'WALK_ZONE' }, eventType: 'X', trail: [], nowMs: Date.now(), simulated: true });
  assert.equal(app.repo.getRoomContext('room-01').room.name, evil); assert.doesNotMatch(e.snapshot_svg, /<script|<img/);
});

test('luồng trực tiếp: có nhịp giữ kết nối, bị ngắt khi phiên bị thu hồi, không phình bộ nhớ khi trình duyệt kẹt', async t => {
  const { app, port, family } = await start(t); let text = '', ended = false;
  const req = http.get({ port, path: '/api/stream', headers: { Cookie: family.cookie } }, res => { res.on('data', d => { text += d; }); res.on('end', () => { ended = true; }); }); t.after(() => req.destroy()); req.on('error', () => {});
  await until(() => text.includes('event: state'), 'trạng thái đầu tiên'); app.live.beat(); await until(() => text.includes(': con song'), 'nhịp giữ kết nối');
  app.live.send('log', { summary: 'bí mật' }); app.live.send('live', { a: 1 }); await until(() => text.includes('event: live'), 'cập nhật'); assert.equal(text.includes('bí mật'), false, 'người thân không nhận nhật ký');
  app.db.exec('DELETE FROM sessions'); app.live.beat(); await until(() => ended, 'bị ngắt');
  let closed = false; const stuck = { writableLength: 3e6, write() { throw new Error('không được ghi thêm'); }, destroy() { closed = true; } }; app.live.clients.set(stuck, { role: 'ADMIN' }); app.live.send('live', {}); assert.ok(closed); await wait(10);
});
