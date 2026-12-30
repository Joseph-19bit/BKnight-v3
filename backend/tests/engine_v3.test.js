const test = require('node:test');
const assert = require('node:assert/strict');
const { FallStateMachine, FALL_TUNING: T } = require('../engine/fall_fsm');
const { measureMotion, scoreMotion } = require('../engine/evidence');
const { Tracker } = require('../engine/tracker');
const { makeIdleLimit, isSleepHour } = require('../engine/idle_policy');
const { suggestFromWalk } = require('../engine/room_from_walk');
const { radarToRoom } = require('../engine/calibration');
const { SLA_PRESETS } = require('../config/constants');
const { faller } = require('./ho_tro/gia_lap');

const sla = SLA_PRESETS.live;
const feed = (fsm, at, p) => fsm.evaluate({ nowMs: at, detections: p ? [{ x: p[0], y: p[1], speedMps: 0 }] : [], sla });

test('điểm nghi ngờ tách được cú té với đi nhanh rồi dừng, và giải thích bằng tiếng thường', () => {
  const path = f => Array.from({ length: 60 }, (_, k) => { const [x, y] = f(k / 10); return { x, y, tsMs: k * 100, doppler: 0 }; });
  const fall = scoreMotion(measureMotion(path(faller), 3300));
  const walk = scoreMotion(measureMotion(path(t => (t < 2 ? [2, 1] : t < 3.4 ? [2, 1 + 1.4 * (t - 2)] : [2, 2.96])), 2300));
  assert.ok(fall.score >= T.SCORE_MIN, 'té: ' + fall.score); assert.ok(walk.score < T.SCORE_MIN, 'đi nhanh: ' + walk.score);
  assert.match(fall.text, /di chuyển nhanh tới 2,\d m\/s/); assert.match(fall.text, /dừng gấp/);
  assert.equal(fall.parts.reduce((a, p) => a + p.points, 0), fall.score);
});

test('đồng hồ máy tính bị chỉnh lùi một giờ đúng lúc nghi té thì vẫn báo, không đợi một giờ', () => {
  const fsm = new FallStateMachine(); let alertAt = null;
  for (let k = 0; k <= 45; k++) feed(fsm, 1e10 + k * 100, faller(k / 10));
  assert.equal(fsm.state, 'SUSPECT');
  for (let k = 46; k <= 200 && alertAt == null; k++) if (feed(fsm, 1e10 - 3600000 + k * 100, faller(k / 10)).triggerAlert) alertAt = k / 10;
  assert.ok(alertAt > 10 && alertAt < 13, 'báo ở giây ' + alertAt);
});

test('mạng khựng 3 giây giữa lúc đang nghi thì tiếp tục đếm, không xóa nghi ngờ', () => {
  const fsm = new FallStateMachine(); let alertAt = null;
  for (let k = 0; k <= 250; k++) { if (k > 45 && k < 75) continue; if (feed(fsm, 1e6 + k * 100, faller(k / 10)).triggerAlert) alertAt ??= k / 10; }
  assert.ok(alertAt && alertAt < 14, 'báo ở giây ' + alertAt);
});

test('đứng dậy đi quanh quẩn gần chỗ vừa vấp thì tự hủy, ngồi dậy tại chỗ thì KHÔNG hủy', () => {
  const run = after => { const fsm = new FallStateMachine(); let hit = false; for (let k = 0; k <= 250; k++) hit ||= feed(fsm, 1e6 + k * 100, k < 50 ? faller(k / 10) : after(k / 10)).triggerAlert; return hit; };
  assert.equal(run(t => [2 + 0.35 * Math.sin(1.9 * (t - 5)), 3 - 0.35 * (1 - Math.cos(1.9 * (t - 5)))]), false);
  assert.equal(run(t => [2 + 0.08 * Math.min(1, t - 5), 3 - 0.1 * Math.min(1, t - 5)]), true);
});

test('người thân tới đỡ rồi cả hai đi khỏi thì hủy; người đỡ đi một mình thì vẫn báo', () => {
  const run = together => {
    const fsm = new FallStateMachine(); let hit = false;
    for (let k = 0; k <= 250; k++) {
      const t = k / 10, a = t < 5.5 || !together ? faller(t) : [2 - 0.5 * Math.min(2, t - 5.5) * 0.5, 3 - 0.6 * Math.min(3, t - 5.5)], b = t < 5.5 ? [Math.max(2.55, 4 - 0.35 * t), 2.9] : [2.55 - 0.5 * Math.min(2, t - 5.5) * 0.5, 2.9 - 0.6 * Math.min(3, t - 5.5)];
      hit ||= fsm.evaluate({ nowMs: 1e6 + k * 100, detections: [a, b].map(([x, y]) => ({ x, y, speedMps: 0 })), sla }).triggerAlert;
    }
    return hit;
  };
  assert.equal(run(true), false); assert.equal(run(false), true);
});

test('hai người cắt ngang nhau không bị tráo danh tính', () => {
  let swapped = 0;
  for (let n = 0; n < 40; n++) {
    const tr = new Tracker(), off = 0.12 + n * 0.01; let left;
    for (let k = 0; k < 70; k++) {
      const t = k / 10 - 3.5, A = { x: 3 + 0.9 * t, y: 2 + 0.03 * Math.sin(k * 3 + n) }, B = { x: 3 - 0.8 * t, y: 2 + off + 0.03 * Math.cos(k * 5 + n) };
      tr.update(1e6 + k * 100, Math.hypot(A.x - B.x, A.y - B.y) < 0.45 ? [k % 2 ? A : B] : [A, B], []);
      if (k === 10) left = tr.tracks.find(q => q.point.x < 3).id;
    }
    if (!(tr.tracks.find(q => q.id === left)?.point.x > 3.5)) swapped++;
  }
  assert.equal(swapped, 0);
});

test('giờ ngủ, ngưỡng theo người và theo vùng có tác dụng thật', () => {
  const person = { sleep_start_hour: 22, sleep_end_hour: 6, idle_remind_min: 30 }, noon = new Date(2026, 0, 5, 12), night = new Date(2026, 0, 5, 23);
  const min = (e, d, z) => { const ms = makeIdleLimit(e, d)(z); return ms == null ? null : ms / 60000; };
  assert.equal(isSleepHour(person, night), true); assert.equal(isSleepHour({ sleep_start_hour: 1, sleep_end_hour: 9 }, noon), false);
  assert.equal(min(person, night, { zone_type: 'REST_ZONE' }), null, 'ngủ trên giường ban đêm thì không nhắc');
  assert.equal(min(person, noon, { zone_type: 'REST_ZONE' }), 240);
  assert.equal(min(person, noon, { zone_type: 'WALK_ZONE' }), 30); assert.equal(min(person, night, { zone_type: 'WALK_ZONE' }), 15, 'ban đêm ở yên ngoài giường thì nhắc sớm hơn');
  assert.equal(min(person, noon, { zone_type: 'HIGH_RISK_ZONE' }), 10); assert.equal(min(person, noon, { zone_type: 'HIGH_RISK_ZONE', idle_remind_min: 4 }), 4, 'vùng có số riêng thì dùng số đó');
  // Chạy qua bộ phát hiện thật: ngồi yên 7 phút, ngưỡng 5 phút thì nhắc, ngưỡng 30 phút thì không.
  const sit = limitMin => { const fsm = new FallStateMachine(); for (let k = 0; k < 4300; k++) fsm.evaluate({ nowMs: 1e6 + k * 100, detections: [{ x: k < 30 ? 1 + k * 0.02 : 1.6, y: 2, speedMps: 0 }], sla, idleLimit: () => limitMin * 60000 }); return fsm.attention?.kind; };
  assert.equal(sit(5), 'LONG_STILL'); assert.equal(sit(30), undefined);
});

test('đi thử quanh phòng gợi ý đúng kích thước, hướng radar, cửa và chỗ nhiễu', () => {
  // Phòng thật 4,2 x 3,4 m, radar ở x = 1,2 m trên tường, lắp lệch 12 độ. Đi men tường cách 25 cm.
  const room = { radar_angle_deg: 12, radar_mount_x: 1.2, radar_mount_y: 0 }, a = -12 * Math.PI / 180;
  const toRadar = ([x, y]) => { const dx = x - 1.2, dy = y; return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) }; };
  const check = radarToRoom({ xM: toRadar([3, 2]).x, yM: toRadar([3, 2]).y }, room); assert.ok(Math.hypot(check.x - 3, check.y - 2) < 0.01, 'phép đổi ngược phải khớp calibration.js');
  const loop = [[0.25, 0.4], [0.25, 3.15], [3.95, 3.15], [3.95, 0.4], [2.2, 0.35]], walls = [];
  for (let i = 1; i < loop.length; i++) for (let k = 0; k < 60; k++) walls.push(toRadar([loop[i - 1][0] + (loop[i][0] - loop[i - 1][0]) * k / 60 + 0.03 * Math.sin(k * 7), loop[i - 1][1] + (loop[i][1] - loop[i - 1][1]) * k / 60 + 0.03 * Math.cos(k * 5)]));
  const s = suggestFromWalk({ walls, door: Array.from({ length: 50 }, () => toRadar([3.8, 1.2])), empty: Array.from({ length: 60 }, (_, k) => toRadar([0.8 + 0.1 * Math.sin(k), 2.6])), emptyFrames: 200 });
  assert.ok(Math.abs(s.room.width_m - 4.2) <= 0.2 && Math.abs(s.room.height_m - 3.4) <= 0.25, JSON.stringify(s.room));
  assert.ok(Math.abs(s.room.radar_deg - 12) <= 3, 'góc ' + s.room.radar_deg); assert.ok(Math.abs(s.room.radar_x - 1.2) <= 0.2);
  assert.ok(s.door.polygon.some(p => p[0] === s.room.width_m), 'cửa dán vào tường phải'); assert.equal(s.noise.length, 1);
  assert.match(suggestFromWalk({ walls: walls.slice(0, 10) }).problem, /Chưa đủ/);
});
