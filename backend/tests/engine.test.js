const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { PassThrough } = require('node:stream');

const { initializeDatabase } = require('../../database/migrations/migrator');
const { CareRepository } = require('../../database/repositories/care_repository');
const { radarToRoom, outsideRoomBy } = require('../engine/calibration');
const { classifyZone } = require('../engine/zone_mapper');
const { FallStateMachine } = require('../engine/fall_fsm');
const { verifyZaloSignature, buildAlertDispatch } = require('../channels/zalo_adapter');
const { Notifier } = require('../channels/notifier');
const { ZaloNotifier } = require('../channels/zalo_notifier');
const { RadarPipelineService } = require('../services/radar_pipeline_service');
const { ChatbotRouter } = require('../channels/chatbot_router');
const { EscalationService } = require('../services/escalation_service');
const { createAppServer } = require('../app/server');
const { createAdminToken } = require('../config/auth');
const admin = () => ({ Authorization: 'Bearer ' + createAdminToken() });
process.env.DEMO_MODE = 'true';
const { FSM_STATES, SLA_PRESETS } = require('../config/constants');

function invokeHttp(server, method, url, body = null, headers = {}) {
  return new Promise((resolve) => {
    const req = new PassThrough();
    req.method = method;
    req.url = url;
    const normalizedHeaders = { host: 'localhost:3000' };
    for (const [k, v] of Object.entries(headers)) {
      normalizedHeaders[k.toLowerCase()] = v;
    }
    req.headers = normalizedHeaders;

    const chunks = [];
    let statusCode = 200;
    let resHeaders = {};
    const res = {
      writeHead(code, hdrs = {}) {
        statusCode = code;
        resHeaders = hdrs;
      },
      write(chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      },
      end(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        resolve({ statusCode, headers: resHeaders, body: Buffer.concat(chunks).toString('utf8') });
      }
    };

    server.emit('request', req, res);
    if (body !== null) {
      req.end(typeof body === 'string' ? body : JSON.stringify(body));
    } else {
      req.end();
    }
  });
}

test('Room objects persist without changing detection zones or the monitored room', async () => {
  const app = createAppServer({ dbPath: ':memory:' });
  try {
    const active = app.pipeline.activeRoomId;
    const created = await invokeHttp(app.server, 'POST', '/api/rooms', {
      house_id: 'house-01', name: 'Phòng mới', floor_label: 'Tầng 3', select: false
    }, admin());
    assert.equal(created.statusCode, 200);
    const id = JSON.parse(created.body).room_id;
    assert.equal(app.pipeline.activeRoomId, active);
    const before = app.repo.getRoomContext(id).zones;
    const object = { name: 'Quạt', object_type: 'FAN', polygon: [[1,1],[2,1],[2,2],[1,2]] };
    const saved = await invokeHttp(app.server, 'PUT', `/api/rooms/${id}/layout`, { objects: [object] }, admin());
    assert.equal(saved.statusCode, 200);
    assert.equal(app.repo.getRoomContext(id).objects[0].object_type, 'FAN');
    assert.deepEqual(app.repo.getRoomContext(id).zones, before);
    const invalid = await invokeHttp(app.server, 'PUT', `/api/rooms/${id}/layout`, {
      objects: [{ ...object, polygon: [[-1,1],[2,1],[2,2],[1,2]] }]
    }, admin());
    assert.equal(invalid.statusCode, 400);
    assert.equal(app.repo.getRoomContext(id).objects.length, 1);
  } finally { await app.close(); }
});

test('Layout dragging stays within room bounds and preserves shape on resize', async () => {
  const { moveZone } = await import('../../frontend/components/radar_canvas.js');
  const p = [[1,1],[2,1],[2,2],[1,2]];
  assert.deepEqual(moveZone(p, 9, -9, 5, 4), [[4,0],[5,0],[5,1],[4,1]]);
  assert.deepEqual(moveZone(p, 9, -9, 5, 4, true), [[1,1],[5,1],[5,1.25],[1,1.25]]);
  assert.deepEqual(p, [[1,1],[2,1],[2,2],[1,2]]);
});

test('House settings and explicit object roles persist with authorization', async () => {
  const app = createAppServer({ dbPath: ':memory:' });
  try {
    assert.equal((await invokeHttp(app.server, 'PUT', '/api/houses/house-01/settings', {
      name: 'Nhà mới', elderly_name: 'Người A', address: ''
    })).statusCode, 403);
    assert.equal((await invokeHttp(app.server, 'PUT', '/api/houses/house-01/settings', {
      name: 'Nhà mới', elderly_name: 'Người A', address: 'Địa chỉ'
    }, admin())).statusCode, 200);
    assert.equal(app.repo.getHouseSettings('house-01').elderly.full_name, 'Người A');
    assert.equal((await invokeHttp(app.server, 'PUT', '/api/rooms/room-02/settings', {
      name: 'Phòng đọc', floor_label: 'Tầng 2 mới'
    }, admin())).statusCode, 200);
    assert.equal(app.repo.getRoomContext('room-02').room.floor_label, 'Tầng 2 mới');
    const object = { name: 'Quạt phòng đọc', object_type: 'FAN', zone_role: 'IGNORE_ZONE', polygon: [[1,1],[2,1],[2,2],[1,2]] };
    assert.equal((await invokeHttp(app.server, 'PUT', '/api/rooms/room-02/layout', { objects: [object] }, admin())).statusCode, 200);
    const ctx = app.repo.getRoomContext('room-02');
    assert.equal(classifyZone({ x: 1.5, y: 1.5 }, ctx.objectZones).zone_type, 'IGNORE_ZONE');
    assert.equal((await invokeHttp(app.server, 'PUT', '/api/rooms/room-02/layout', {
      objects: [{ ...object, zone_role: 'INVALID' }]
    }, admin())).statusCode, 400);
  } finally { await app.close(); }
});

test('Calibration transforms radar coordinates and exposes points outside the walls', () => {
  const room = { width_m: 5.0, height_m: 4.0, radar_mount_x: 2.5, radar_mount_y: 0.0, radar_angle_deg: 0 };
  const mapped = radarToRoom({ xM: 1.0, yM: 2.0 }, room);
  assert.deepEqual(mapped, { x: 3.5, y: 2.0 });

  assert.equal(outsideRoomBy(mapped, room), 0);
  assert.equal(outsideRoomBy(radarToRoom({ xM: 3.5, yM: 1 }, room), room), 1);
});

test('Zone mapper prioritizes IGNORE_ZONE, EXIT_ZONE, HIGH_RISK_ZONE, REST_ZONE, and fallback WALK_ZONE', () => {
  const db = initializeDatabase(':memory:');
  const repo = new CareRepository(db);
  const zones = repo.getZones('room-01');

  assert.equal(classifyZone({ x: 1.0, y: 1.5 }, zones).zone_type, 'REST_ZONE');
  assert.equal(classifyZone({ x: 4.1, y: 3.1 }, zones).zone_type, 'HIGH_RISK_ZONE');
  assert.equal(classifyZone({ x: 4.6, y: 0.4 }, zones).zone_type, 'EXIT_ZONE');
  assert.equal(classifyZone({ x: 3.2, y: 0.5 }, zones).zone_type, 'IGNORE_ZONE');
  assert.equal(classifyZone({ x: 2.5, y: 1.8 }, zones).zone_type, 'WALK_ZONE');
  db.close();
});

test('Database seeds at least 2 houses / 3 floorplans and pipeline hydrates latest telemetry from SQLite', () => {
  const db = initializeDatabase(':memory:');
  const repo = new CareRepository(db);
  const houses = repo.listHousesWithRooms();
  assert.ok(houses.length >= 2);
  const totalRooms = houses.reduce((sum, h) => sum + h.rooms.length, 0);
  assert.ok(totalRooms >= 3);

  const fsm = new FallStateMachine();
  const pipeline = new RadarPipelineService({ repo, fsm, escalationService: null, broadcast: () => {} });
  // On startup, latestPoint must be hydrated from seeded telemetry_logs (not null!)
  assert.ok(pipeline.latestPoint !== null);
  assert.ok(pipeline.latestFeatures.trail.length >= 3);

  const switched = pipeline.selectRoom('room-03');
  assert.equal(switched.room.id, 'room-03');
  assert.equal(switched.house.id, 'house-02');
  assert.ok(switched.latestPoint !== null);
  db.close();
});

test('Fall FSM ignores sleeping in REST_ZONE but triggers alert on bathroom fall + immobility', () => {
  const db = initializeDatabase(':memory:');
  const repo = new CareRepository(db);
  const fsm = new FallStateMachine();
  const broadcasts = [];
  const pipeline = new RadarPipelineService({
    repo,
    fsm,
    escalationService: null,
    broadcast: (ev, data) => broadcasts.push({ ev, data })
  });
  pipeline.resetMonitoring();

  for (let i = 0; i < 30; i++) {
    pipeline.ingestFrame({ tsMs: 1000 + i * 1000, roomPoint: { x: 1.0, y: 1.5 }, hasTarget: true });
  }
  assert.equal(fsm.state, FSM_STATES.NORMAL);
  assert.equal(repo.listRecentEvents('room-01').length, 0);

  pipeline.resetMonitoring();
  // Đi bộ 0,7 m/s rồi ngã 1,3 m trong 0,6 giây vào nhà vệ sinh.
  const at = t => t < 2 ? [2.3 + 0.45 * t, 1.6 + 0.4 * t] : t < 2.6 ? [3.2 + 0.95 * (t - 2) / 0.6, 2.4 + 0.75 * (t - 2) / 0.6] : [4.15, 3.15];
  let suspected = false;
  for (let k = 0; k <= 130; k++) {
    const [x, y] = at(k / 10);
    pipeline.ingestFrame({ tsMs: 100000 + k * 100, roomPoint: { x, y }, hasTarget: true });
    suspected ||= fsm.state === FSM_STATES.SUSPECT;
  }
  assert.ok(suspected);
  assert.equal(fsm.state, FSM_STATES.CONFIRMED_ALERT);

  const events = repo.listRecentEvents('room-01');
  assert.equal(events.length, 1);
  assert.equal(events[0].zone_type, 'HIGH_RISK_ZONE');
  assert.ok(events[0].snapshot_svg.includes('<svg'));
  assert.ok(broadcasts.some((b) => b.ev === 'chat'));
  db.close();
});

test('Mất dấu: đi ra cửa hoặc biến mất khi đi bình thường thì im lặng, ngã rồi mất dấu thì báo', () => {
  const run = path => {
    const db = initializeDatabase(':memory:'), repo = new CareRepository(db), fsm = new FallStateMachine();
    const pipeline = new RadarPipelineService({ repo, fsm, escalationService: null, broadcast: () => {} });
    pipeline.resetMonitoring();
    for (let k = 0; k <= 250; k++) { const p = path(k / 10); pipeline.ingestFrame({ tsMs: 1e6 + k * 100, roomPoint: p && { x: p[0], y: p[1] }, hasTarget: Boolean(p) }); }
    const event = repo.listRecentEvents('room-01')[0]; db.close(); return event?.event_type || null;
  };
  assert.equal(run(t => t < 4 ? [2.4 + 0.55 * t, 2 - 0.4 * t] : null), null);
  assert.equal(run(t => t < 5 ? [2.4, 1.2 + 0.2 * t] : null), null);
  assert.equal(run(t => t < 3.5 ? [2.4, 1 + 0.2 * t] : t < 4.1 ? [2.4 + 1.3 * (t - 3.5) / 0.6, 1.7 + 0.5 * (t - 3.5)] : t < 6 ? [3.7 + 0.004 * Math.sin(t * 7), 2] : null), 'TARGET_LOST_FALL');
});

test('Zalo adapter verifies SHA256 signature and ZaloNotifier switches SIMULATED vs LIVE mode cleanly', async () => {
  const appId = '123456';
  const data = '{"event_name":"user_send_text"}';
  const timeStamp = '1795713600000';
  const oaSecretKey = 'secret-key-demo';
  const mac = crypto.createHash('sha256').update(`${appId}${data}${timeStamp}${oaSecretKey}`).digest('hex');

  assert.equal(verifyZaloSignature({ appId, data, timeStamp, oaSecretKey, signatureHeader: mac }), true);
  assert.equal(verifyZaloSignature({ appId, data, timeStamp, oaSecretKey, signatureHeader: 'bad-sig' }), false);

  const nowMs = Date.now();
  const dispatch = buildAlertDispatch({
    elderly: { full_name: 'Bác Minh' },
    room: { name: 'Phòng 1' },
    event: { id: 'evt-1', triggered_at: nowMs, zone_name: 'Nhà vệ sinh', last_x: 4.1, last_y: 3.1 },
    snapshotSvg: '<svg/>',
    caregiver: { full_name: 'Minh Anh', phone_e164: '+84901234567', zalo_user_id: '123456', last_zalo_interaction_at: nowMs - 1000 },
    nowMs
  });
  assert.equal(dispatch.channel, 'OA_CS');

  const base = new Notifier('Base');
  await assert.rejects(() => base.send({}), /must be implemented/);

  delete process.env.ZALO_OA_ACCESS_TOKEN;
  const simNotifier = new ZaloNotifier();
  assert.equal(simNotifier.getStatus().mode, 'SIMULATED');
  const simRes = await simNotifier.send({ channel: 'OA_CS', recipientId: 'uid-1', text: 'Test alert' });
  assert.equal(simRes.ok, true);
  assert.equal(simRes.mode, 'SIMULATED');

  process.env.ZALO_OA_ACCESS_TOKEN = 'fake-live-token';
  process.env.DEMO_MODE = 'false';
  let calledUrl = null;
  const liveNotifier = new ZaloNotifier({
    fetchImpl: async (url) => {
      calledUrl = url;
      return { ok: true, status: 200, json: async () => ({ error: 0, message: 'Success' }) };
    }
  });
  const liveRes = await liveNotifier.send({
    channel: 'OA_CS',
    zaloApiPayload: dispatch.zaloApiPayload,
    freeEligible: true
  });
  assert.equal(liveRes.ok, true);
  assert.equal(liveRes.mode, 'LIVE');
  assert.ok(calledUrl.includes('openapi.zalo.me'));
  delete process.env.ZALO_OA_ACCESS_TOKEN;
  process.env.DEMO_MODE = 'true';
});

test('Admin layout editing requires Admin token, notifies homeowner, and logs commands', async () => {
  const app = createAppServer({ dbPath: ':memory:' });
  try {
    // Guest cannot save layout
    const guestRes = await invokeHttp(app.server, 'PUT', '/api/rooms/room-01/layout', { width_m: 7.5, height_m: 5.5 });
    assert.equal(guestRes.statusCode, 403);

    // THAY ĐỔI CÓ CHỦ ĐÍCH ở bản 3.0: không còn PIN mặc định, phiên nằm trong cookie HttpOnly thay vì token trả về cho trang web.
    assert.equal((await invokeHttp(app.server, 'POST', '/api/auth/login', { pin: 'admin123' })).statusCode, 401);
    const setup = await invokeHttp(app.server, 'POST', '/api/auth/setup', { pin: 'pin-rieng-2026' });
    assert.equal(setup.statusCode, 200);
    const loginRes = await invokeHttp(app.server, 'POST', '/api/auth/login', { pin: 'pin-rieng-2026' });
    assert.equal(loginRes.statusCode, 200);
    const { csrf, token } = JSON.parse(loginRes.body), cookie = loginRes.headers['Set-Cookie'];
    assert.equal(token, undefined); assert.match(cookie, /HttpOnly; SameSite=Strict/);

    // Admin saves updated dimensions and radar list
    const saveRes = await invokeHttp(
      app.server,
      'PUT',
      '/api/rooms/room-01/layout',
      {
        name: 'Phòng ngủ Master',
        width_m: 6.5,
        height_m: 4.8,
        sensors: [
          { id: 'sen-01-radar', name: 'Radar Trần', sensor_type: 'RADAR_2D', x_m: 3.2, y_m: 0.2 },
          { id: 'sen-new-radar', name: 'Radar phụ', sensor_type: 'RADAR_2D', x_m: 5.8, y_m: 4.2 }
        ]
      },
      { Cookie: cookie.split(';')[0], 'X-CSRF': csrf }
    );
    assert.equal(saveRes.statusCode, 200);
    const saved = JSON.parse(saveRes.body);
    assert.equal(saved.state.room.width_m, 6.5);
    assert.equal(saved.state.sensors.length, 2);

    // Nhật ký có ghi. THAY ĐỔI CÓ CHỦ ĐÍCH: không còn tạo tin "đã báo chủ nhà" vì tin đó chưa bao giờ được gửi thật.
    const logsRes = await invokeHttp(app.server, 'GET', '/api/logs?category=ADMIN_LAYOUT', null, admin());
    const logs = JSON.parse(logsRes.body).logs;
    assert.ok(logs.some((l) => l.command_type === 'SAVE_LAYOUT'));
  } finally {
    await app.close();
  }
});

test('Caregivers CRUD, priority reordering, and device offline notification work end-to-end', async () => {
  const app = createAppServer({ dbPath: ':memory:' });
  try {
    // Add a 3rd caregiver and reorder
    const addRes = await invokeHttp(app.server, 'POST', '/api/caregivers', {
      full_name: 'Cô Ba (Hàng xóm)',
      phone_e164: '+84999888777',
      channel: 'CALL',
      wait_seconds: 8
    }, admin());
    assert.equal(addRes.statusCode, 200);
    const cgList = JSON.parse(addRes.body).state.caregivers;
    assert.equal(cgList.length, 3);

    const reversedIds = [...cgList].reverse().map((c) => c.id);
    const reorderRes = await invokeHttp(app.server, 'POST', '/api/caregivers/reorder', { ordered_ids: reversedIds }, admin());
    assert.equal(reorderRes.statusCode, 200);
    const reordered = JSON.parse(reorderRes.body).state.caregivers;
    assert.equal(reordered[0].id, reversedIds[0]);
    assert.equal(reordered[0].priority_order, 1);

    // Trigger device offline check
    app.repo.updateDeviceHeartbeat('radar-room-01', Date.now() - 60000);
    app.escalationService.checkDeviceHealth();

    const devLogs = app.repo.listCommandLogs({ category: 'DEVICE' });
    assert.ok(devLogs.some((l) => l.command_type === 'DEVICE_OFFLINE_ALERT'));
  } finally {
    await app.close();
  }
});

test('Chatbot commands /tamdung and #ack_coming update DB and re-open 48h window', async () => {
  const db = initializeDatabase(':memory:');
  const repo = new CareRepository(db);
  const fsm = new FallStateMachine();
  const escalationService = new EscalationService({
    repo,
    fsm,
    getSla: () => SLA_PRESETS.demo,
    getLiveState: () => pipeline.buildLiveState(),
    broadcast: () => {}
  });
  const pipeline = new RadarPipelineService({ repo, fsm, escalationService, broadcast: () => {} });
  const chatbot = new ChatbotRouter({
    repo,
    fsm,
    escalationService,
    getLiveState: () => pipeline.buildLiveState(),
    broadcast: () => {}
  });

  const nowMs = Date.now();
  repo.updateCaregiverInteraction('zalo-uid-minhanh', nowMs - 60 * 3600 * 1000);
  assert.equal(pipeline.buildLiveState(nowMs).within48h, false);

  chatbot.handleUserInput({ zaloUserId: 'zalo-uid-minhanh', text: '/tamdung 15p', nowMs });
  const state = pipeline.buildLiveState(nowMs);
  assert.equal(state.within48h, false);
  assert.equal(state.maintenanceActive, true);

  const event = repo.createFallEvent({
    roomId: 'room-01',
    eventType: 'FALL_OR_IMMOBILITY',
    status: 'CONFIRMED_ALERT',
    lastX: 4.1,
    lastY: 3.1,
    zoneName: 'Nhà vệ sinh',
    zoneType: 'HIGH_RISK_ZONE',
    snapshotSvg: '<svg/>',
    triggeredAt: nowMs
  });
  chatbot.handleUserInput({ zaloUserId: 'zalo-uid-minhanh', text: `#ack_coming:${event.id}`, nowMs: nowMs + 1000 });
  assert.equal(repo.getEventById(event.id).status, 'ACKNOWLEDGED');
  assert.equal(fsm.state, FSM_STATES.ACKNOWLEDGED);

  escalationService.stop();
  db.close();
});

test('HTTP request handler serves frontend HTML, static assets, and manual Notifier endpoint', async () => {
  const app = createAppServer({ dbPath: ':memory:' });
  try {
    const pageRes = await invokeHttp(app.server, 'GET', '/');
    assert.equal(pageRes.statusCode, 200);
    assert.ok(pageRes.body.includes('BKnight'));

    const notifyRes = await invokeHttp(app.server, 'POST', '/api/notifier/send', { text: 'Kiểm tra Notifier' }, admin());
    assert.equal(notifyRes.statusCode, 200);
    assert.equal(JSON.parse(notifyRes.body).ok, true);
  } finally {
    await app.close();
  }
});

test('Webhook fails closed and persists duplicate IDs without replaying actions', async () => {
  const app = createAppServer({ dbPath: ':memory:' });
  const old = process.env.ZALO_OA_SECRET;
  const oldApp = process.env.ZALO_APP_ID;
  try {
    process.env.ZALO_OA_SECRET = 'test-secret';
    process.env.ZALO_APP_ID = 'app';
    const body = { app_id: 'app', event_name: 'user_send_text', timestamp: '123', sender: { id: 'zalo-uid-minhanh' }, message: { msg_id: 'm1', text: '/trangthai' } };
    const signature = crypto.createHash('sha256').update('app' + JSON.stringify(body) + '123' + 'test-secret').digest('hex');
    assert.equal((await invokeHttp(app.server, 'POST', '/api/chatbot/webhook', body)).statusCode, 401);
    assert.equal((await invokeHttp(app.server, 'POST', '/api/chatbot/webhook', body, { 'X-ZEvent-Signature': 'bad' })).statusCode, 401);
    const headers = { 'X-ZEvent-Signature': signature };
    assert.equal((await invokeHttp(app.server, 'POST', '/api/chatbot/webhook', body, headers)).statusCode, 200);
    const duplicate = await invokeHttp(app.server, 'POST', '/api/chatbot/webhook', body, headers);
    assert.equal(JSON.parse(duplicate.body).duplicate, true);
    assert.equal(app.repo.db.prepare('SELECT COUNT(*) n FROM webhook_events').get().n, 1);
  } finally {
    if (old === undefined) delete process.env.ZALO_OA_SECRET; else process.env.ZALO_OA_SECRET = old;
    if (oldApp === undefined) delete process.env.ZALO_APP_ID; else process.env.ZALO_APP_ID = oldApp;
    await app.close();
  }
});

test('State reads never change monitoring and mutations require authorization', async () => {
  const app = createAppServer({ dbPath: ':memory:' });
  try {
    const room = app.pipeline.activeRoomId;
    const fsm = app.fsm.state;
    // THAY ĐỔI CÓ CHỦ ĐÍCH ở bản 3.0: xem trạng thái cũng phải đăng nhập, kể cả khi bật chế độ trình diễn.
    assert.equal((await invokeHttp(app.server, 'GET', '/api/state?roomId=room-02')).statusCode, 403);
    assert.equal((await invokeHttp(app.server, 'GET', '/api/state?roomId=room-02', null, admin())).statusCode, 200);
    assert.equal(app.pipeline.activeRoomId, room);
    assert.equal(app.fsm.state, fsm);
    assert.equal((await invokeHttp(app.server, 'GET', '/api/state?roomId=missing', null, admin())).statusCode, 404);
    for (const path of ['/api/caregivers', '/api/zones', '/api/telemetry', '/api/maintenance', '/api/notifier/send']) {
      assert.equal((await invokeHttp(app.server, 'POST', path, {})).statusCode, 403);
    }
    assert.equal((await invokeHttp(app.server, 'GET', '/api/logs')).statusCode, 403);
  } finally { await app.close(); }
});

test('SVG is rejected and failed layout writes roll back', async () => {
  const app = createAppServer({ dbPath: ':memory:' });
  try {
    const res = await invokeHttp(app.server, 'POST', '/api/rooms/room-01/background', { data_url: 'data:image/svg+xml;base64,PHN2Zy8+' }, admin());
    assert.equal(res.statusCode, 400);
    const before = app.repo.getRoomContext('room-01');
    assert.throws(() => app.repo.saveRoomLayout('room-01', {
      name: 'Changed', sensors: [before.sensors[0], before.sensors[0]]
    }));
    assert.deepEqual(app.repo.getRoomContext('room-01'), before);
  } finally { await app.close(); }
});

test('Delivery states and overdue acknowledgment remain honest', async () => {
  const app = createAppServer({ dbPath: ':memory:' });
  try {
    const ctx = app.repo.getRoomContext('room-01');
    const event = app.repo.createFallEvent({ roomId: 'room-01', eventType: 'FALL', status: 'CONFIRMED_ALERT',
      lastX: 1, lastY: 1, zoneName: 'Phòng', zoneType: 'WALK_ZONE', snapshotSvg: '', triggeredAt: Date.now() });
    const id = app.repo.recordDelivery({ eventId: event.id, caregiverId: ctx.caregivers[0].id, channel: 'OA_CS', deliveryStatus: 'PENDING', messageText: 'test', sentAt: Date.now() });
    const status = () => app.repo.listDeliveriesForEvent(event.id)[0].delivery_status;
    assert.equal(status(), 'PENDING');
    app.repo.finishDelivery(id, { ok: true, mode: 'SIMULATED' }); assert.equal(status(), 'SIMULATED_SENT');
    app.repo.finishDelivery(id, { ok: false, mode: 'FREE_ONLY' }); assert.equal(status(), 'SKIPPED_OUTSIDE_48H_FREE_WINDOW');
    app.repo.finishDelivery(id, { ok: false }); assert.equal(status(), 'FAILED');
    app.repo.finishDelivery(id, { ok: true, mode: 'SIMULATED' });
    app.chatbot.handleUserInput({ zaloUserId: ctx.caregivers[0].zalo_user_id, text: '#ack_coming:' + event.id });
    assert.equal(status(), 'ACKNOWLEDGED');
    assert.equal(app.repo.getEventById(event.id).responder_id, ctx.caregivers[0].id);
    app.escalationService.checkArrivals(Date.now() + 301000);
    assert.equal(app.repo.getEventById(event.id).status, 'ESCALATED');
    assert.ok(app.repo.listDeliveriesForEvent(event.id).some(d => d.delivery_status === 'SIMULATED_SENT'));
  } finally { await app.close(); }
});

test('Production rejects weak secrets and disables demo routes', async () => {
  const saved = Object.fromEntries(['NODE_ENV', 'ADMIN_PIN', 'ADMIN_SESSION_SECRET'].map(k => [k, process.env[k]]));
  try {
    process.env.NODE_ENV = 'production';
    process.env.ADMIN_PIN = 'admin123';
    process.env.ADMIN_SESSION_SECRET = '';
    assert.throws(() => createAppServer({ dbPath: ':memory:' }), /Production requires/);
    process.env.ADMIN_PIN = 'unique-test-pin';
    process.env.ADMIN_SESSION_SECRET = 'a'.repeat(40);
    const app = createAppServer({ dbPath: ':memory:' });
    try {
      assert.equal((await invokeHttp(app.server, 'POST', '/api/demo/chat-command', { text: '/trangthai' })).statusCode, 404);
      assert.equal((await invokeHttp(app.server, 'GET', '/api/state')).statusCode, 403);
    } finally { await app.close(); }
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
});

test('Consultation eligibility distinguishes free 48 hours from seven days', () => {
  const { isWithin48hWindow, canSendConsultation } = require('../channels/zalo_adapter');
  const now = Date.now(), caregiver = { zalo_user_id: '123', last_zalo_interaction_at: now - 72 * 3600000 };
  assert.equal(isWithin48hWindow(caregiver, now), false);
  assert.equal(canSendConsultation(caregiver, now), true);
  caregiver.last_zalo_interaction_at = now - 8 * 86400000;
  assert.equal(canSendConsultation(caregiver, now), false);
  caregiver.last_zalo_interaction_at = now + 1000;
  assert.equal(canSendConsultation(caregiver, now), false);
});

test('ZBS sends approved fields with a tracking ID and rejects invalid phones', async t => {
  const keys = ['DEMO_MODE', 'ZALO_ZBS_ACCESS_TOKEN', 'ZALO_ZBS_TEMPLATE_ID', 'ZALO_ZBS_FIELDS', 'ZALO_REFRESH_TOKEN', 'ZALO_COST_MODE'];
  const old = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  t.after(() => keys.forEach(k => old[k] === undefined ? delete process.env[k] : process.env[k] = old[k]));
  Object.assign(process.env, { DEMO_MODE: 'false', ZALO_ZBS_ACCESS_TOKEN: 'test-token',
    ZALO_ZBS_TEMPLATE_ID: 'template-1', ZALO_ZBS_FIELDS: '{"name":"elderly_name","id":"event_id"}',
    ZALO_COST_MODE: 'PAID_ALLOWED' });
  delete process.env.ZALO_REFRESH_TOKEN;
  let sent;
  const notifier = new ZaloNotifier({ fetchImpl: async (url, options) => {
    assert.equal(url, 'https://business.openapi.zalo.me/message/template');
    sent = JSON.parse(options.body);
    return { ok: true, json: async () => ({ error: 0 }) };
  } });
  const { buildZbsPayload } = require('../channels/zalo_adapter');
  const payload = buildZbsPayload({ phone_e164: '+84901234567' }, { full_name: 'Test' }, { name: 'Room' },
    { id: 'evt-test', zone_name: 'Zone', last_x: 1, last_y: 2, triggered_at: Date.now() });
  const result = await notifier.send({ channel: 'ZBS_TEMPLATE', zaloApiPayload: payload });
  assert.equal(result.ok, true);
  assert.equal(sent.phone, '84901234567');
  assert.deepEqual(sent.template_data, { name: 'Test', id: 'evt-test' });
  assert.ok(sent.tracking_id);
  await assert.rejects(() => notifier.send({ channel: 'ZBS_TEMPLATE', recipientPhone: 'bad', zaloApiPayload: payload }));
});

test('Free only Zalo mode refuses paid routes and expired OA windows', async t => {
  const old = process.env.ZALO_COST_MODE;
  const oldDemo = process.env.DEMO_MODE;
  t.after(() => {
    if (old === undefined) delete process.env.ZALO_COST_MODE; else process.env.ZALO_COST_MODE = old;
    if (oldDemo === undefined) delete process.env.DEMO_MODE; else process.env.DEMO_MODE = oldDemo;
  });
  process.env.ZALO_COST_MODE = 'FREE_ONLY';
  process.env.DEMO_MODE = 'false';
  const { buildAlertDispatch } = require('../channels/zalo_adapter');
  const now = Date.now();
  const dispatch = buildAlertDispatch({ caregiver: { phone_e164: '+84901234567', zalo_user_id: '123',
    last_zalo_interaction_at: now - 49 * 3600000 }, elderly: { full_name: 'Test' }, room: { name: 'Room' },
    event: { id: 'evt-1', triggered_at: now, zone_name: 'Zone', last_x: 1, last_y: 1 }, nowMs: now });
  assert.equal(dispatch.channel, 'OA_UNAVAILABLE');
  const notifier = new ZaloNotifier({ fetchImpl: () => { throw new Error('Unexpected network call'); } });
  const result = await notifier.send({ channel: dispatch.channel, freeEligible: false });
  assert.equal(result.ok, false);
});

test('Zalo pairing requires admin and a signed webhook and consumes the code', async t => {
  const keys = ['DEMO_MODE', 'ZALO_APP_ID', 'ZALO_OA_SECRET'];
  const old = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  t.after(() => keys.forEach(k => old[k] === undefined ? delete process.env[k] : process.env[k] = old[k]));
  Object.assign(process.env, { DEMO_MODE: 'false', ZALO_APP_ID: 'app-test', ZALO_OA_SECRET: 'secret-test' });
  const app = createAppServer({ dbPath: ':memory:' });
  t.after(() => app.close());
  const caregiver = app.repo.getRoomContext(app.pipeline.activeRoomId).caregivers[0];
  const request = (url, body, headers) => invokeHttp(app.server, 'POST', url, body, headers);
  assert.equal((await request('/api/zalo/pair', { caregiver_id: caregiver.id })).statusCode, 403);
  const pair = JSON.parse((await request('/api/zalo/pair', { caregiver_id: caregiver.id }, admin())).body);
  const body = { app_id: 'app-test', timestamp: String(Date.now()), event_name: 'user_send_text',
    sender: { id: '987654321' }, message: { msg_id: 'pair-test', text: '#link ' + pair.code } };
  const signature = crypto.createHash('sha256').update(body.app_id + JSON.stringify(body) + body.timestamp + 'secret-test').digest('hex');
  assert.equal((await request('/api/chatbot/webhook', body, { 'X-ZEvent-Signature': signature })).statusCode, 200);
  assert.equal(app.repo.getRoomContext(app.pipeline.activeRoomId).caregivers[0].zalo_user_id, '987654321');
  assert.equal((await request('/api/chatbot/webhook', body, { 'X-ZEvent-Signature': signature })).statusCode, 400);
});
