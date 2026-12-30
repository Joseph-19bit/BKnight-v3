const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAppServer } = require('../app/server');
const { alertOrder } = require('../services/duty');
const { monoNow } = require('../config/clock');
const { fakeZalo, until, wait, faller, asTarget } = require('./ho_tro/gia_lap');

/** Nhà có hai người thân đã nối Zalo, radar thật, đã bật gửi thật. */
async function home(t, { file = ':memory:', retryMs = 30 } = {}) {
  const zalo = await fakeZalo(), saved = { live: process.env.RADAR_LIVE_ALERTS, demo: process.env.DEMO_MODE };
  process.env.RADAR_LIVE_ALERTS = 'true'; process.env.DEMO_MODE = 'false';
  const open = async () => { const app = createAppServer({ dbPath: file, hardwareMode: true, seedDemo: true, botOptions: { token: 't', apiBase: zalo.url } }); app.bot.retryMs = retryMs; await app.start(0); return app; };
  const app = await open(); app.db.exec("UPDATE caregivers SET zalo_bot_chat_id = 'A' WHERE id = 'cg-01'; UPDATE caregivers SET zalo_bot_chat_id = 'B' WHERE id = 'cg-02'; UPDATE devices SET provisioned = 1, last_heartbeat_at = unixepoch() * 1000 WHERE room_id IN ('room-01', 'room-02')"); app.pipeline.refresh();
  const apps = [app]; t.after(async () => { for (const a of apps) await a.close(); zalo.close(); process.env.RADAR_LIVE_ALERTS = saved.live ?? ''; process.env.DEMO_MODE = saved.demo ?? 'true'; });
  return { zalo, app, reopen: async () => { const a = await open(); apps.push(a); return a; } };
}
const alert = (app, roomId = 'room-01') => { const ctx = app.repo.getRoomContext(roomId); return app.pipeline.handleConfirmedAlert({ ctx, alertPoint: { x: 4, y: 3 }, alertZone: { name: 'Nhà vệ sinh', zone_type: 'HIGH_RISK_ZONE' }, eventType: 'FALL_OR_IMMOBILITY', trail: [], nowMs: Date.now() }); };

test('tin cảnh báo: dòng đầu đủ chuyện gì, ai, ở đâu, lúc nào; không có tọa độ hay mã sự cố', async t => {
  const { zalo, app } = await home(t), e = alert(app); await until(() => zalo.to('A').length, 'tin tới');
  const text = zalo.to('A')[0].text, first = text.split('\n')[0];
  assert.match(first, /NGHI NGỜ TÉ NGÃ: Bác Nguyễn Văn Minh, phòng ngủ tầng 1, gần nhà vệ sinh, lúc \d\d:\d\d/); assert.match(text, /gọi 115/); assert.match(text, /1 = Tôi đang tới\n2 = Đã an toàn\n3 = Báo nhầm/);
  assert.doesNotMatch(text, new RegExp(e.id + '|\\d,\\d+ ?m|100%|chính xác')); assert.equal(zalo.to('B').length, 0);
});

test('mạng rớt rồi có lại: tin vẫn tới, đúng một lần', async t => {
  const { zalo, app } = await home(t); zalo.state.mode = 'down'; alert(app); await wait(150); assert.equal(zalo.sent.length, 0);
  assert.equal(app.pipeline.buildLiveState().sendMode.queue.waiting >= 1, true, 'web thấy được tin đang chờ');
  zalo.state.mode = 'ok'; await until(() => zalo.to('A').length, 'tin tới sau khi có mạng'); await wait(200);
  assert.equal(zalo.to('A').length, 1);
});

test('giới hạn tốc độ (429) và lỗi 500 thì thử lại; bị từ chối vì nội dung thì không thử lại mà báo người sau', async t => {
  const { zalo, app } = await home(t); zalo.state.mode = 'busy'; const e = alert(app); await until(() => zalo.state.attempts >= 2, 'thử lại'); zalo.state.mode = 'error'; await wait(80); zalo.state.mode = 'ok';
  await until(() => zalo.to('A').length === 1, 'tới sau khi hết quá tải');
  app.repo.updateEventStatus(e.id, 'RESOLVED'); zalo.sent.length = 0; zalo.state.attempts = 0; zalo.state.mode = 'reject'; alert(app); await until(() => zalo.state.attempts >= 1, 'lần gửi đầu'); zalo.state.mode = 'ok';
  await until(() => zalo.to('B').length, 'báo luôn người sau, không đợi hết giờ'); assert.equal(zalo.to('A').length, 0);
});

test('token sai: tin nằm lại trong hàng, sửa token xong thì gửi tiếp', async t => {
  const { zalo, app } = await home(t); zalo.state.mode = 'badToken'; alert(app); await wait(100);
  assert.match(app.pipeline.buildLiveState().sendMode.queue.lastError, /token/); zalo.state.mode = 'ok'; await until(() => zalo.to('A').length === 1, 'gửi sau khi sửa');
});

test('tắt máy chủ lúc chưa kịp gửi: mở lại thì gửi tiếp và hẹn giờ báo người sau vẫn còn', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { zalo, app, reopen } = await home(t, { file: path.join(dir, 'a.db') }); zalo.state.mode = 'down'; const e = alert(app); await wait(60);
  const step = app.repo.getEventById(e.id).next_step_at; assert.ok(step > Date.now()); await app.close();
  zalo.state.mode = 'ok'; const again = await reopen(); await until(() => zalo.to('A').length === 1, 'gửi tiếp sau khi mở lại');
  assert.equal(again.repo.getEventById(e.id).next_step_at, step, 'mốc báo người kế tiếp không bị đếm lại'); assert.equal(again.fsm.state, 'ESCALATED');
  again.repo.setNextStep(e.id, Date.now() - 1); await until(() => zalo.to('B').length === 1, 'tới lượt người sau'); await wait(150); assert.equal(zalo.to('A').length, 1, 'không gửi trùng');
});

test('tắt máy ĐÚNG lúc đang gửi: cảnh báo được gửi lại, tin thông tin thì không', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { zalo, app, reopen } = await home(t, { file: path.join(dir, 'a.db') }); let release; zalo.state.hold = new Promise(r => { release = r; });
  alert(app); void app.family.sendInfo({ caregivers: [app.repo.getRoomContext('room-01').caregivers[1]], text: 'tin thường' }); await until(() => zalo.state.attempts >= 2, 'đang gửi dở');
  await app.close(); zalo.state.hold = null; release(); await wait(50); zalo.sent.length = 0;
  await reopen(); await until(() => zalo.to('A').length === 1, 'cảnh báo được gửi lại'); await wait(100); assert.equal(zalo.to('B').length, 0);
});

test('hai người trả lời cùng lúc, trả lời muộn, và bấm liên tục mười lần', async t => {
  const { zalo, app } = await home(t), e = alert(app); await until(() => zalo.to('A').length, 'tin đầu'); app.repo.setNextStep(e.id, Date.now() - 1); await until(() => zalo.to('B').length, 'tin cho người hai');
  await Promise.all([zalo.say('A', '1')]); await zalo.say('B', '1'); await until(() => /đang tới rồi/.test(zalo.to('B').at(-1).text), 'người hai biết đã có người tới');
  assert.equal(app.repo.getEventById(e.id).responder_id, 'cg-01');
  for (let i = 0; i < 10; i++) app.chatbot.handleUserInput({ caregiverId: 'cg-01', text: '#ack_coming:' + e.id }); assert.equal(app.repo.getEventById(e.id).status, 'ACKNOWLEDGED');
  await zalo.say('A', '2'); await until(() => app.repo.getEventById(e.id).status === 'RESOLVED', 'đóng cảnh báo');
  await zalo.say('B', '3'); await until(() => /Cảnh báo đã đóng: Chị Minh Anh xác nhận đã an toàn/.test(zalo.to('B').at(-1).text), 'người trả lời muộn biết ai đã xử lý');
  assert.equal(app.repo.getEventById(e.id).reason_tag, 'ASSISTED_SAFE', 'trả lời muộn không đổi được kết quả');
  await wait(60); app.repo.setNextStep(e.id, Date.now() - 1); await wait(1200); assert.equal(zalo.sent.filter(m => /NHẮC LẠI/.test(m.text)).length, 0, 'đã đóng thì không nhắc nữa');
});

test('nhận "đang tới" từ radar thật thì đợi 5 phút, không phải 15 giây như bản 2.1', async t => {
  const { app } = await home(t), e = alert(app); app.chatbot.handleUserInput({ caregiverId: 'cg-01', text: '#ack_coming:' + e.id });
  const row = app.repo.getEventById(e.id); assert.equal(Math.round((row.arrival_deadline - row.ack_at) / 1000), 300);
});

test('người té nằm im, không ai bấm gì: lần lượt từng người nhận tin, hết người thì nhắc lại tất cả', async t => {
  const { zalo, app } = await home(t), start = monoNow() - 13000; // phát 13 giây dữ liệu đã đo
  for (let k = 0; k <= 130; k++) app.pipeline.ingestFrame({ roomId: 'room-01', tsMs: start + k * 100, targets: [asTarget(faller(k / 10))] });
  await until(() => zalo.to('A').length === 1, 'người thứ nhất'); const e = app.repo.getActiveEvent('room-01'); assert.equal(e.source, 'RADAR');
  app.escalationService.runDueSteps(Date.now() + 61000); await until(() => zalo.to('B').length === 1, 'người thứ hai'); assert.match(zalo.to('B')[0].text, /Chị Minh Anh chưa phản hồi/);
  app.escalationService.runDueSteps(Date.now() + 200000); await until(() => zalo.to('A').length === 2 && zalo.to('B').length === 2, 'nhắc lại cả hai'); assert.match(zalo.to('A')[1].text, /NHẮC LẠI/);
});

test('mất kết nối đúng lúc đang nghi té: người nhà nhận tin nói rõ điều đó', async t => {
  const { zalo, app } = await home(t), start = monoNow() - 4500 - 9000;
  for (let k = 0; k <= 45; k++) app.pipeline.ingestFrame({ roomId: 'room-01', tsMs: start + k * 100, targets: [asTarget(faller(k / 10))] });
  assert.equal(app.pipeline.fsmFor('room-01').state, 'SUSPECT'); app.linkGuard.check(monoNow() + 5000); assert.equal(zalo.sent.length, 0, 'mới 5 giây thì chưa vội');
  app.linkGuard.check(monoNow() + 9000); await until(() => zalo.to('A').length, 'tin'); assert.match(zalo.to('A')[0].text, /NGHI NGỜ TÉ NGÃ/); assert.match(zalo.to('A')[0].text, /vừa thấy dấu hiệu nghi té thì MẤT TÍN HIỆU/);
  app.linkGuard.check(monoNow() + 20000); await wait(60); assert.equal(zalo.to('A').length, 1, 'chỉ báo một lần');
});

test('mất kết nối khi đang đi lại bình thường thì chỉ là tin mất kết nối, không phải cảnh báo té', async t => {
  const { zalo, app } = await home(t), start = monoNow() - 3000;
  for (let k = 0; k < 30; k++) app.pipeline.ingestFrame({ roomId: 'room-01', tsMs: start + k * 100, targets: [asTarget([2, 1 + 0.05 * k])] });
  app.linkGuard.check(monoNow() + 60000); assert.equal(app.repo.getActiveEvent('room-01'), undefined);
  app.repo.db.exec("UPDATE devices SET last_heartbeat_at = 1000 WHERE device_id = 'radar-room-02'"); app.pipeline.monitors.get('room-01').lastFrameAt -= 60000; app.escalationService.checkDeviceHealth();
  await until(() => zalo.to('A').length === 2, 'hai radar mất kết nối'); assert.ok(zalo.to('A').every(m => /MẤT KẾT NỐI RADAR/.test(m.text) && !/NGHI NGỜ/.test(m.text)));
  assert.ok(!zalo.sent.some(m => /804|sinh hoạt chính/.test(m.text)), 'phòng chưa gắn radar thì không báo');
});

test('máy chủ bị tắt giữa lúc đếm ngược: mở lại là báo ngay', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { zalo, app, reopen } = await home(t, { file: path.join(dir, 'a.db') }), start = monoNow() - 8000;
  for (let k = 0; k <= 80; k++) app.pipeline.ingestFrame({ roomId: 'room-01', tsMs: start + k * 100, targets: [asTarget(faller(k / 10))] });
  assert.equal(app.pipeline.fsmFor('room-01').state, 'PRE_ALERT'); await app.close(); await reopen();
  await until(() => zalo.to('A').length, 'tin sau khi mở lại'); assert.match(zalo.to('A')[0].text, /máy chủ BKnight bị tắt/);
});

test('người trong ca trực được báo trước, người ngoài ca xuống cuối chứ không bị bỏ', () => {
  const at = (d, h) => new Date(2026, 0, 4 + d, h).getTime(), ids = (list, t) => alertOrder(list, t).map(c => c.id).join(''); // 4/1/2026 là chủ nhật
  const a = { id: 'a', priority_order: 1, duty_days: 0b0111110 }, b = { id: 'b', priority_order: 2, duty_days: 0b1000001 }, c = { id: 'c', priority_order: 3 };
  assert.equal(ids([a, b, c], at(1, 10)), 'acb'); assert.equal(ids([a, b, c], at(0, 10)), 'bca');
  const night = { id: 'n', priority_order: 2, duty_days: 1 << 1, duty_from: 22, duty_to: 6 }, day = { id: 'd', priority_order: 1, duty_from: 6, duty_to: 22 };
  assert.equal(ids([day, night], at(1, 23)), 'nd'); assert.equal(ids([day, night], at(2, 3)), 'nd', 'ca đêm thứ hai kéo sang sáng thứ ba'); assert.equal(ids([day, night], at(2, 23)), 'dn');
});

test('chọn "báo tất cả cùng lúc" thì mọi người nhận tin ngay', async t => {
  const { zalo, app } = await home(t); app.db.exec("UPDATE elderly_profiles SET alert_mode = 'ALL'"); alert(app); await until(() => zalo.to('A').length && zalo.to('B').length, 'cả hai');
});

test('ổ đĩa đầy: vẫn gửi được cảnh báo tới mọi người', async t => {
  const { zalo, app } = await home(t); app.repo.createFallEvent = () => { throw new Error('database or disk is full'); };
  alert(app); await until(() => zalo.to('A').length && zalo.to('B').length, 'gửi thẳng'); assert.match(zalo.to('A')[0].text, /NGHI NGỜ TÉ NGÃ/);
});

test('người đầu danh sách chưa nối Zalo: báo ngay người đã nối, không mất phút nào chờ, và ghi đúng là chưa gửi', async t => {
  const { zalo, app } = await home(t); app.db.exec("UPDATE caregivers SET zalo_bot_chat_id = NULL WHERE id = 'cg-01'"); app.pipeline.refresh();
  assert.deepEqual(app.pipeline.buildLiveState().rooms.find(r => r.id === 'room-01').tells, ['Anh Hoàng Nam (Con trai)'], 'lúc đếm ngược web nói đúng người sẽ nhận tin');
  const e = alert(app); await until(() => zalo.to('B').length === 1, 'người đã nối nhận tin ngay');
  assert.ok(app.repo.getEventById(e.id).next_step_at > Date.now() + 20000, 'vẫn chờ người đã nhận tin trả lời');
  app.repo.setNextStep(e.id, Date.now() - 1); await until(() => app.repo.listDeliveriesForEvent(e.id).some(d => d.caregiver_id === 'cg-01'), 'ghi lại người chưa nối');
  assert.equal(app.repo.listDeliveriesForEvent(e.id).find(d => d.caregiver_id === 'cg-01').delivery_status, 'NOT_LINKED');
  await until(() => /NHẮC LẠI/.test(zalo.to('B').at(-1).text), 'nhắc lại người nhận được tin, không chờ người chưa nối'); assert.equal(app.db.prepare("SELECT COUNT(*) n FROM alert_deliveries WHERE delivery_status = 'NOT_LINKED'").get().n, 1);
});
test('chưa ai nối Zalo thì web nói rõ là không gửi tin cho ai', async t => {
  const { app } = await home(t); app.db.exec('UPDATE caregivers SET zalo_bot_chat_id = NULL'); app.pipeline.refresh(); assert.deepEqual(app.pipeline.buildLiveState().rooms[0].tells, []);
});
