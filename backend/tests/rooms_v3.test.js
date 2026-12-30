const test = require('node:test');
const assert = require('node:assert/strict');
const { createAppServer } = require('../app/server');
const { SimulatorService, SCENARIO_NAMES } = require('../services/simulator_service');
const { RoutineService } = require('../services/routine_service');
const { monoNow } = require('../config/clock');
const { faller, asTarget, until } = require('./ho_tro/gia_lap');
process.env.DEMO_MODE = 'true'; process.env.RADAR_LIVE_ALERTS = 'false';

const start = t => { const app = createAppServer({ dbPath: ':memory:', hardwareMode: true, botOptions: false }); t.after(() => app.close()); app.db.exec("UPDATE devices SET provisioned = 1"); app.pipeline.refresh(); return app; };
const play = (app, rooms, seconds, path = faller) => { const from = monoNow() - seconds * 1000 - 50; for (let k = 0; k <= seconds * 10; k++) for (const [id, mount] of rooms) app.pipeline.ingestFrame({ roomId: id, tsMs: from + k * 100, targets: [asTarget(path(k / 10).map((v, i) => (i ? v : v + mount - 2.5)), mount)] }); };

test('hai phòng cùng có người té: hai cảnh báo độc lập, đóng cái này không ảnh hưởng cái kia', async t => {
  const app = start(t); play(app, [['room-01', 2.5], ['room-02', 3]], 13);
  const a = app.repo.getActiveEvent('room-01'), b = app.repo.getActiveEvent('room-02'); assert.ok(a && b && a.id !== b.id);
  const first = app.chatbot.handleUserInput({ caregiverId: 'cg-01', text: '#resolved:' + a.id }); assert.match(first.message.text, /Còn một cảnh báo khác ở phòng khách tầng 2/);
  assert.equal(app.repo.getActiveEvent('room-01'), undefined); assert.equal(app.repo.getEventById(b.id).status, 'CONFIRMED_ALERT');
  assert.equal(app.pipeline.fsmFor('room-01').state, 'RESOLVED'); assert.equal(app.pipeline.fsmFor('room-02').state, 'CONFIRMED_ALERT');
  const summary = app.pipeline.buildLiveState().rooms; assert.equal(summary.find(r => r.id === 'room-02').event.id, b.id); assert.equal(summary.find(r => r.id === 'room-01').event, null);
});

test('phòng này nghi té thì phòng kia vẫn bình thường; đổi phòng đang xem không làm mất theo dõi', async t => {
  const app = start(t); play(app, [['room-02', 3]], 5); assert.equal(app.pipeline.fsmFor('room-02').state, 'SUSPECT'); assert.equal(app.pipeline.fsmFor('room-01').state, 'NORMAL');
  app.pipeline.selectRoom('room-03'); assert.equal(app.pipeline.fsmFor('room-02').state, 'SUSPECT');
});

test('các tình huống trình diễn cho kết quả đúng như mô tả, qua đúng bộ phát hiện thật', async t => {
  const app = createAppServer({ dbPath: ':memory:', botOptions: false }); t.after(() => app.close());
  const expected = { walk: null, sleep_bed: null, fall_bathroom: 'FALL_OR_IMMOBILITY', fall_two_people: 'FALL_OR_IMMOBILITY', two_walk: null, stumble_recover: null, target_lost_room: 'TARGET_LOST_FALL', link_lost: 'LINK_LOST_SUSPECT', fall_two_rooms: 'FALL_OR_IMMOBILITY', exit_room: null, fan_noise: null };
  assert.deepEqual(Object.keys(expected).sort(), [...SCENARIO_NAMES].sort());
  for (const [name, type] of Object.entries(expected)) {
    app.simulator.reset(app.escalationService); let at = null; const rooms = name === 'fall_two_rooms' ? ['room-01', 'room-02'] : ['room-01'], base = monoNow();
    for (let k = 0; k < 250; k++) for (const id of rooms) { const f = app.simulator.buildScenarioFrame(name === 'fall_two_rooms' ? 'fall_bathroom' : name, k, id); if (f) app.pipeline.ingestFrame({ roomId: id, tsMs: base + k * 100, simulated: true, ...f }); if (at == null && app.repo.getActiveEvent('room-01')) at = k / 10; }
    if (name === 'link_lost') app.linkGuard.check(monoNow() + 9000);
    assert.equal(app.repo.getActiveEvent('room-01')?.event_type ?? null, type, name); if (name === 'fall_bathroom') assert.ok(at > 9 && at < 11, 'báo ở giây ' + at);
    if (name === 'fall_two_rooms') assert.ok(app.repo.getActiveEvent('room-02'));
  }
  app.simulator.reset(app.escalationService); assert.equal(app.repo.listOpenEvents().length, 0);
});

test('dừng trình diễn giữa lúc nghi té thì không sinh cảnh báo mất kết nối giả', async t => {
  const app = createAppServer({ dbPath: ':memory:', botOptions: false }); t.after(() => app.close()); const sim = new SimulatorService({ pipeline: app.pipeline });
  sim.startScenario('fall_bathroom'); await until(() => app.fsm.state === 'SUSPECT', 'nghi ngờ'); sim.stop(); app.linkGuard.check(monoNow() + 60000); assert.equal(app.repo.listOpenEvents().length, 0);
});

test('bản tin sáng chỉ nói "bình thường" khi radar thật sự theo dõi được cả đêm', t => {
  const app = start(t); app.db.exec("UPDATE elderly_profiles SET report_hour = 7 WHERE id = 'elderly-01'; UPDATE devices SET provisioned = 0 WHERE room_id <> 'room-01'");
  const told = [], family = { callOrder: list => list, sendInfo: m => { told.push(m); return Promise.resolve([]); } }, r = new RoutineService({ repo: app.repo, family, pipeline: app.pipeline, hardwareMode: true });
  const seven = day => new Date(2026, 5, day, 7, 1).getTime(), fill = (day, skip = []) => { for (let h = 22; h < 30; h++) if (!skip.includes(h)) app.repo.addCoverage('radar-room-01', new Date(2026, 5, day - 1, h).getTime(), 36000, 3600); };
  r.reports(new Date(2026, 5, 10, 6, 59).getTime()); assert.equal(told.length, 0, 'chưa tới giờ');
  fill(10); r.reports(seven(10)); r.reports(seven(10) + 60000); assert.equal(told.length, 1, 'mỗi ngày một tin'); assert.match(told[0].text, /hoạt động bình thường/); assert.match(told[0].text, /Không có cảnh báo nào/);
  fill(11, [25, 26]); r.reports(seven(11)); assert.doesNotMatch(told[1].text, /bình thường/); assert.match(told[1].text, /khoảng 120 phút không theo dõi được/);
  r.reports(new Date(2026, 5, 12, 14).getTime()); assert.equal(told.length, 2, 'quá trễ thì thôi');
});

test('tạm dừng quá một tiếng thì nhắc; hết giờ thì tự bật lại', t => {
  const app = start(t), told = [], r = new RoutineService({ repo: app.repo, family: { callOrder: list => list, sendInfo: m => { told.push(m); return Promise.resolve([]); } }, pipeline: app.pipeline, hardwareMode: true }), now = Date.now();
  app.repo.setPause('radar-room-01', now + 7200000, now); app.pipeline.refresh(); r.pauses(now + 1800000); assert.equal(told.length, 0); r.pauses(now + 3700000); r.pauses(now + 3800000); assert.equal(told.length, 1); assert.match(told[0].text, /đang tạm dừng/);
  play(app, [['room-01', 2.5]], 13); assert.equal(app.repo.getActiveEvent('room-01'), undefined, 'đang tạm dừng thì không báo');
  app.repo.setPause('radar-room-01', now - 60000, now); app.pipeline.refresh(); app.pipeline.resetMonitoring('room-01'); // giờ tạm dừng đã qua
  play(app, [['room-01', 2.5]], 13); assert.ok(app.repo.getActiveEvent('room-01'), 'hết giờ thì báo lại như thường');
});
