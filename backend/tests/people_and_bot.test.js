const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { FallStateMachine } = require('../engine/fall_fsm');
const { SLA_PRESETS } = require('../config/constants');
const { createAppServer } = require('../app/server');
const { createAdminToken } = require('../config/auth');
const { initializeDatabase } = require('../../database/migrations/migrator');
process.env.DEMO_MODE = 'true';

/** paths: mỗi người là một hàm t(giây) -> [x, y] hoặc null. */
function play(paths, seconds = 25, { zones = [], fsm = new FallStateMachine(), from = 1e6 } = {}) {
  const alerts = [];
  for (let k = 0; k <= seconds * 10; k++) {
    const detections = paths.map(p => p(k / 10)).filter(Boolean).map(([x, y]) => ({ x, y, speedMps: 0 }));
    const r = fsm.evaluate({ nowMs: from + k * 100, detections, zones, sla: SLA_PRESETS.live });
    if (r.triggerAlert) alerts.push({ at: k / 10, ...r });
  }
  return { alerts, fsm };
}
const faller = t => t < 3 ? [2, 1 + 0.25 * t] : t < 3.6 ? [2, 1.75 + 2.1 * (t - 3)] : [2, 3];

test('một người ngã khi có 1 hoặc 2 người khác vẫn được báo đúng vị trí', () => {
  const walker = t => [4 + 0.3 * Math.sin(t), 1.5 + 0.5 * Math.cos(t)], seated = () => [0.5, 0.6];
  for (const others of [[seated], [walker], [seated, walker]]) {
    const { alerts } = play([faller, ...others]);
    assert.equal(alerts.length, 1);
    assert.ok(Math.hypot(alerts[0].alertPoint.x - 2, alerts[0].alertPoint.y - 3) < 0.3);
    assert.equal(alerts[0].othersPresent, others.length);
  }
});

test('thứ tự mục tiêu do radar trả về bị tráo liên tục không làm lẫn người', () => {
  const fsm = new FallStateMachine(); let n = 0;
  for (let k = 0; k <= 200; k++) {
    const list = [faller(k / 10), [4, 1]].map(([x, y]) => ({ x, y, speedMps: 0 }));
    if (k % 2) list.reverse();
    if (fsm.evaluate({ nowMs: 1e6 + k * 100, detections: list, sla: SLA_PRESETS.live }).triggerAlert) n++;
  }
  assert.equal(n, 1);
});

test('hai người đi cắt ngang nhau không gây báo nhầm', () => {
  const a = t => [1 + 3 * (0.5 - 0.5 * Math.cos(t / 2)), 2], b = t => [4 - 3 * (0.5 - 0.5 * Math.cos(t / 2)), 2.1];
  assert.equal(play([a, b], 60).alerts.length, 0);
});

test('đi nhanh đều 1,4 m/s không bị coi là ngã', () => {
  const zigzag = t => { const u = (t * 1.4) % 5; return [1 + (u < 2.5 ? u : 5 - u), 2]; };
  assert.equal(play([zigzag], 40).alerts.length, 0);
});

test('đóng cảnh báo rồi, người vẫn nằm yên thì không báo lại; bấm "Tôi ổn" thì dừng đếm', () => {
  const { alerts, fsm } = play([faller], 15); assert.equal(alerts.length, 1);
  fsm.markResolved(1e6 + 15100);
  assert.equal(play([() => [2, 3]], 60, { fsm, from: 1e6 + 15200 }).alerts.length, 0);
  const second = play([faller], 8).fsm; assert.equal(second.state, 'PRE_ALERT');
  assert.equal(second.cancelSuspicion(1e6 + 8100), true);
  assert.equal(play([() => [2, 3]], 30, { fsm: second, from: 1e6 + 8200 }).alerts.length, 0);
});

test('mất dữ liệu lâu (rớt Wi-Fi) không được suy ra là ngã', () => {
  const { fsm } = play([faller], 4); assert.equal(fsm.state, 'SUSPECT');
  const r = fsm.evaluate({ nowMs: 1e6 + 30000, detections: [], sla: SLA_PRESETS.live });
  assert.equal(r.triggerAlert, false); assert.equal(fsm.state, 'NORMAL');
});

test('lưu sơ đồ không làm xoay tọa độ radar, và cơ sở dữ liệu cũ bị xoay được sửa lại', async () => {
  const app = createAppServer({ dbPath: ':memory:', botOptions: false });
  try {
    const { sensors } = app.repo.getRoomContext('room-01');
    app.repo.saveRoomLayout('room-01', { name: 'P', sensors });
    assert.equal(app.repo.getRoomContext('room-01').room.radar_angle_deg, 0);
  } finally { app.db.close(); }
  const file = require('node:path').join(require('node:fs').mkdtempSync(require('node:os').tmpdir() + '/bk-'), 'a.db');
  let db = initializeDatabase(file); db.exec("UPDATE rooms SET radar_angle_deg = 90 WHERE id = 'room-01'"); db.close();
  db = initializeDatabase(file); assert.equal(db.prepare("SELECT radar_angle_deg a FROM rooms WHERE id = 'room-01'").get().a, 0); db.close();
});

/** Máy chủ giả đóng vai Zalo Bot Platform, theo tài liệu docs.zaloplatforms.com. */
async function fakeZalo() {
  const sent = [], queue = []; let waiting = null, fail = 0;
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => {
      const [, token, method] = req.url.match(/^\/bot([^/]+)\/(\w+)$/) || [], body = JSON.parse(raw || '{}');
      const reply = (obj, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (token !== 'test-token') return reply({ ok: false, description: 'Unauthorized', error_code: 401 }, 401);
      if (method === 'getMe') return reply({ ok: true, result: { id: '1', account_name: 'bot.BKnight' } });
      if (method === 'sendMessage') { if (fail-- > 0) return reply({ ok: false, description: 'busy', error_code: 500 }, 500); sent.push(body); return reply({ ok: true, result: { message_id: 'm' + sent.length, date: Date.now() } }); }
      if (method === 'getUpdates') { const next = queue.shift(); if (next) return reply({ ok: true, result: next }); waiting = u => reply({ ok: true, result: u }); }
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  let n = 0;
  const until = async fn => { for (let i = 0; i < 200; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 20)); } throw new Error('Quá giờ chờ'); };
  return { sent, until, url: 'http://127.0.0.1:' + server.address().port, failNext: k => { fail = k; }, close: () => { server.closeAllConnections(); server.close(); },
    async say(chat, text, date = Date.now()) {
      const before = sent.length, u = { event_name: 'message.text.received', message: { message_id: 'u' + ++n, date, text, from: { id: chat, display_name: chat, is_bot: false }, chat: { id: chat, chat_type: 'PRIVATE' } } };
      if (waiting) { const w = waiting; waiting = null; w(u); } else queue.push(u);
      await until(() => sent.length > before); return sent.slice(before);
    } };
}

test('Zalo Bot: liên kết bằng mã, nhận cảnh báo, trả lời 1 và 2, người còn lại được báo', async t => {
  const zalo = await fakeZalo(), old = [process.env.RADAR_LIVE_ALERTS, process.env.ZALO_BOT_DEMO];
  process.env.RADAR_LIVE_ALERTS = 'true'; process.env.ZALO_BOT_DEMO = 'false';
  const app = createAppServer({ dbPath: ':memory:', hardwareMode: true, botOptions: { token: 'test-token', apiBase: zalo.url } });
  app.bot.retryMs = 5; app.bot.start();
  t.after(async () => { app.bot.stop(); zalo.close(); await app.close(); [process.env.RADAR_LIVE_ALERTS, process.env.ZALO_BOT_DEMO] = old.map(v => v ?? ''); });
  app.repo.provisionDevice('radar-room-01', 'room-01'); // bản 3.0 phân biệt phòng đã gắn radar với phòng chưa gắn
  const [first, second] = app.repo.getRoomContext('room-01').caregivers;

  assert.match((await zalo.say('A', 'xin chào'))[0].text, /mã 6 số/);
  assert.match((await zalo.say('A', '000000'))[0].text, /không đúng|hết hạn/);
  assert.match((await zalo.say('A', app.bot.createLinkCode(first.id).code))[0].text, /đã được liên kết/);
  const code = app.bot.createLinkCode(second.id).code; await zalo.say('B', code);
  assert.match((await zalo.say('C', code))[0].text, /không đúng/, 'mã chỉ dùng được một lần');
  assert.equal(app.pipeline.buildLiveState().caregivers[0].bot_linked, true);
  assert.equal(JSON.stringify(app.pipeline.buildLiveState()).includes('"zalo_bot_chat_id"'), false, 'không lộ chat_id ra web');
  assert.match((await zalo.say('A', 'Trạng thái'))[0].text, /không có cảnh báo|mất kết nối/);

  const ctx = app.repo.getRoomContext('room-01'), before = zalo.sent.length;
  zalo.failNext(1); // lần gửi đầu lỗi 500, phải tự gửi lại
  const base = Date.now() - 12000;
  for (let k = 0; k <= 118; k++) { const [x, y] = faller(k / 10); app.pipeline.ingestFrame({ tsMs: base + k * 100, targets: [{ x_mm: (x - 2.5) * 1000, y_mm: y * 1000, speed_cms: 0 }, { x_mm: 1500, y_mm: 2000, speed_cms: 0 }] }); }
  await zalo.until(() => zalo.sent.length > before);
  const alert = zalo.sent.at(-1);
  assert.equal(alert.chat_id, 'A'); assert.match(alert.text, /^⚠️ NGHI NGỜ TÉ NGÃ/); assert.match(alert.text, /1 = Tôi đang tới/); assert.match(alert.text, /người khác/);
  assert.doesNotMatch(alert.text, /\d,\d+m|MÔ PHỎNG|THỬ NGHIỆM|LEO THANG/);
  const event = app.repo.getActiveEvent('room-01');
  await zalo.until(() => app.repo.listDeliveriesForEvent(event.id)[0].delivery_status === 'PROVIDER_ACCEPTED');

  app.escalationService.escalateToCaregiver(event, ctx, app.repo.getRoomContext('room-01').caregivers[1], '');
  await zalo.until(() => zalo.sent.at(-1).chat_id === 'B'); assert.match(zalo.sent.at(-1).text, /chưa phản hồi/);
  assert.match((await zalo.say('A', '1', event.triggered_at - 60000))[0].text, /trước cảnh báo/);
  assert.equal(app.repo.getEventById(event.id).status, 'ESCALATED');

  let mark = zalo.sent.length; await zalo.say('A', '1'); await zalo.until(() => zalo.sent.length >= mark + 2);
  assert.equal(app.repo.getEventById(event.id).status, 'ACKNOWLEDGED');
  assert.ok(zalo.sent.slice(mark).some(m => m.chat_id === 'B' && /đang tới/.test(m.text)));
  mark = zalo.sent.length; await zalo.say('B', '2.'); await zalo.until(() => zalo.sent.length >= mark + 2);
  assert.equal(app.repo.getEventById(event.id).status, 'RESOLVED'); assert.equal(app.fsm.state, 'RESOLVED');
  assert.match((await zalo.say('B', '1'))[0].text, /không có cảnh báo/);
});

test('Zalo Bot: chưa bật gửi thật thì không gửi gì; bản trình diễn chỉ gửi khi được bật, có nhãn thử nghiệm', async t => {
  const sent = [], keep = [process.env.RADAR_LIVE_ALERTS, process.env.ZALO_BOT_DEMO];
  const app = createAppServer({ dbPath: ':memory:', botOptions: { token: 'x', fetchImpl: async (_u, o) => { sent.push(JSON.parse(o.body)); return { status: 200, json: async () => ({ ok: true, result: {} }) }; } } });
  t.after(async () => { await app.close(); [process.env.RADAR_LIVE_ALERTS, process.env.ZALO_BOT_DEMO] = keep.map(v => v ?? ''); });
  app.repo.db.exec("UPDATE caregivers SET zalo_bot_chat_id = 'A' WHERE id = 'cg-01'");
  process.env.RADAR_LIVE_ALERTS = 'false'; process.env.ZALO_BOT_DEMO = 'false';
  const fall = simulated => { const ctx = app.repo.getRoomContext('room-01'); app.pipeline.handleConfirmedAlert({ ctx, alertPoint: { x: 1, y: 1 }, alertZone: { name: 'Lối đi', zone_type: 'WALK_ZONE' }, eventType: 'FALL_OR_IMMOBILITY', trail: [], nowMs: Date.now(), simulated }); };
  fall(true); fall(false); await new Promise(r => setTimeout(r, 20)); assert.equal(sent.length, 0);
  assert.ok(app.repo.db.prepare("SELECT 1 FROM alert_deliveries WHERE delivery_status = 'PREVIEW_ONLY'").get());
  process.env.ZALO_BOT_DEMO = 'true'; fall(true); await new Promise(r => setTimeout(r, 20));
  assert.equal(sent.length, 1); assert.match(sent[0].text, /^\[THỬ NGHIỆM/);
});

test('header Host lạ không làm sập máy chủ; dò mã PIN bị chặn; khởi động lại vẫn nhớ cảnh báo đang mở', async t => {
  const app = createAppServer({ dbPath: ':memory:', botOptions: false }); await app.start(0);
  t.after(() => app.close());
  const port = app.server.address().port;
  const raw = (method, path, headers, body) => new Promise((resolve, reject) => { const r = http.request({ port, method, path, headers }, res => { res.resume(); resolve(res.statusCode); }); r.on('error', reject); r.end(body); });
  await raw('GET', '/api/health', { Host: 'a b[' }).catch(() => {}); await raw('GET', '//', { Host: '::::' }).catch(() => {});
  assert.equal(await raw('GET', '/api/health', {}), 200);
  const login = pin => raw('POST', '/api/auth/login', { 'Content-Type': 'application/json' }, JSON.stringify({ pin }));
  for (let i = 0; i < 5; i++) assert.equal(await login('sai'), 401);
  assert.equal(await login('sai'), 429);

  const mk = source => { const e = app.repo.createFallEvent({ roomId: 'room-01', eventType: 'FALL', status: 'CONFIRMED_ALERT', lastX: 1, lastY: 1, zoneName: 'P', zoneType: 'WALK_ZONE', snapshotSvg: '', triggeredAt: Date.now() }); app.db.prepare('UPDATE fall_events SET source = ? WHERE id = ?').run(source, e.id); return e.id; };
  const real = mk('RADAR'), demo = mk('SIMULATED'); app.escalationService.recover('room-01');
  assert.equal(app.repo.getEventById(demo).status, 'RESOLVED'); assert.equal(app.repo.getEventById(real).status, 'CONFIRMED_ALERT'); assert.equal(app.fsm.state, 'ESCALATED');
  // THAY ĐỔI CÓ CHỦ ĐÍCH ở bản 3.0: mọi phòng được theo dõi cùng lúc, nên đổi phòng đang xem không ảnh hưởng cảnh báo.
  app.pipeline.selectRoom('room-02'); assert.equal(app.repo.getEventById(real).status, 'CONFIRMED_ALERT'); assert.equal(app.pipeline.fsmFor('room-01').state, 'ESCALATED');
  assert.ok(createAdminToken());
});

test('đi qua nhà vệ sinh rồi ra khỏi tầm radar thì không báo, kể cả khi radar giữ điểm cuối vài giây', () => {
  const { RadarPipelineService } = require('../services/radar_pipeline_service');
  const { CareRepository } = require('../../database/repositories/care_repository');
  // Đi thường 2 giây, bước nhanh qua vùng Nhà vệ sinh ra ngoài tường (x > 5 m), giữ điểm cuối `hold` giây rồi mất.
  const run = (hold, fall) => {
    const db = initializeDatabase(':memory:'), repo = new CareRepository(db), fsm = new FallStateMachine();
    const pipeline = new RadarPipelineService({ repo, fsm, escalationService: null, broadcast: () => {}, hardwareMode: true });
    pipeline.resetMonitoring();
    let countdown = false, suspected = false;
    for (let k = 0; k <= 250; k++) {
      const t = k / 10, walk = t < 4 ? 2.5 + 0.25 * t : 3.5 + 2 * (t - 4), edge = 4.7;
      let x = walk; if (fall) x = (t < 4 ? 2.4 + 0.12 * t : Math.min(4.1, 2.88 + 2.2 * (t - 4))) + 0.004 * Math.sin(t * 7); else if (walk > edge) x = t < 4.6 + hold ? edge : null;
      if (fall && t > 7) x = null;
      pipeline.ingestFrame({ tsMs: 1e6 + k * 100, targets: x == null ? [] : [{ x_mm: Math.round((x - 2.5) * 1000), y_mm: 3000, speed_cms: 0 }] });
      countdown ||= fsm.state === 'PRE_ALERT'; suspected ||= fsm.state === 'SUSPECT';
    }
    assert.ok(suspected, 'bài thử phải tạo được nghi ngờ thì mới có nghĩa');
    const event = repo.listRecentEvents('room-01').some(e => e.triggered_at > 1e6 && e.triggered_at < 2e6); db.close(); return { countdown, event };
  };
  for (const hold of [0, 1]) assert.deepEqual(run(hold, false), { countdown: false, event: false }, 'giữ ' + hold + ' giây');
  // Radar đứng hình lâu thì có thể kịp hỏi, nhưng phải tự hủy ngay khi mất dấu, không được báo người thân.
  assert.equal(run(3, false).event, false);
  assert.deepEqual(run(0, true), { countdown: true, event: true }, 'ngã trong nhà vệ sinh rồi mất dấu vẫn báo');
});
