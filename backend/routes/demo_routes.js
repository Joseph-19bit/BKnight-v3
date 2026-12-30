const { AppError, v, optional } = require('./validate');
const { monoNow } = require('../config/clock');

const point = v.shape({ x: [v.number(-50, 50), 'Vị trí'], y: [v.number(-50, 50), 'Vị trí'] });
const target = v.shape({ x_mm: [v.number(-20000, 20000), 'Tọa độ'], y_mm: [v.number(-20000, 20000), 'Tọa độ'], speed_cms: [optional(v.number(-2000, 2000)), 'Tốc độ'] });
const frame = { device_id: [optional(v.id()), 'Thiết bị'], room_id: [optional(v.id()), 'Phòng'], targets: [optional(v.list(target, 3), { nullable: true }), 'Mục tiêu'], room_point: [optional(point, { nullable: true }), 'Vị trí'], has_target: [optional(v.bool()), 'Có người'], speed_mps: [optional(v.number(-20, 20), { nullable: true }), 'Tốc độ'], rssi_dbm: [optional(v.number(-120, 0)), 'Sóng Wi-Fi'] };

module.exports = ({ repo, pipeline, simulator, chatbot, escalationService, broadcast }) => {
  const push = (body, simulated) => {
    if (body.has_target !== false && !body.room_point && !body.targets) throw new AppError(400, 'Khung radar không có dữ liệu.');
    const device = body.device_id && repo.getDevice(body.device_id);
    if (body.device_id && !device) throw new AppError(400, 'Thiết bị này chưa được khai báo.');
    if (simulated) simulator.stop();
    const snapshot = pipeline.ingestFrame({ roomId: device?.room_id || body.room_id || pipeline.activeRoomId, tsMs: monoNow(), targets: body.targets || null, roomPoint: body.room_point || null, hasTarget: body.has_target !== false, reportedSpeedMps: body.speed_mps ?? null, rssiDbm: body.rssi_dbm ?? null, simulated });
    return { state: { state: snapshot?.state } };
  };
  return [
    { method: 'POST', path: '/api/telemetry', role: 'DEVICE', fast: true, noCsrf: false, about: 'Thiết bị đẩy một khung radar (cầu nối trong máy không cần đường này)', body: frame, handler: ({ body }) => push(body, false) },
    { method: 'POST', path: '/api/heartbeat', role: 'DEVICE', fast: true, about: 'Thiết bị báo còn sống', body: { device_id: [v.id(), 'Thiết bị'], rssi_dbm: [optional(v.number(-120, 0)), 'Sóng Wi-Fi'] }, handler: ({ body }) => {
      if (!repo.getDevice(body.device_id)) throw new AppError(400, 'Thiết bị này chưa được khai báo.');
      repo.updateDeviceHeartbeat(body.device_id, Date.now(), body.rssi_dbm ?? -54); escalationService.clearOfflineFlag(body.device_id); return {};
    } },
    { method: 'POST', path: '/api/demo/telemetry', role: 'ADMIN', demoOnly: true, fast: true, about: 'Tự kéo người ảo trên bản đồ', body: frame, handler: ({ body }) => push(body, true) },
    { method: 'POST', path: '/api/simulator/scenario', role: 'ADMIN', demoOnly: true, about: 'Chạy, dừng, đặt lại tình huống trình diễn', body: { action: [optional(v.oneOf(['start', 'stop', 'reset', 'force_offline'])), 'Thao tác'], scenario: [optional(v.id()), 'Tình huống'] }, handler: ({ body }) => {
      const action = body.action || 'start';
      if (action === 'stop') simulator.stop();
      if (action === 'reset') simulator.reset(escalationService);
      if (action === 'start') simulator.startScenario(body.scenario || 'walk');
      if (action === 'force_offline') { simulator.stop(); const d = repo.getRoomContext(pipeline.activeRoomId)?.device; if (!d) throw new AppError(404, 'Phòng này chưa có thiết bị.'); repo.updateDeviceHeartbeat(d.device_id, Date.now() - 3600000, -88, 'ONLINE'); escalationService.checkDeviceHealth(); }
      broadcast('state', pipeline.buildLiveState()); return { simulator: simulator.getStatus() };
    } },
    { method: 'POST', path: '/api/demo/chat-command', role: 'ADMIN', demoOnly: true, about: 'Trả lời thay người thân trên điện thoại mô phỏng', body: { text: [v.text(200), 'Tin nhắn'], caregiver_id: [optional(v.id()), 'Người thân'], zalo_user_id: [optional(v.text(64)), 'Zalo'] }, handler: ({ body }) => {
      const first = repo.getRoomContext(pipeline.activeRoomId)?.caregivers[0];
      const r = chatbot.handleUserInput({ caregiverId: body.caregiver_id || (body.zalo_user_id ? null : first?.id), zaloUserId: body.zalo_user_id, text: body.text, simulated: true });
      if (!r.ok) throw new AppError(400, r.error);
      if (/^#(resolved|false_alarm)/.test(body.text)) simulator.stop();
      return { ...r, mode: 'SIMULATED' };
    } },
    { method: 'POST', path: '/api/config/sla', role: 'ADMIN', demoOnly: true, about: 'Đổi nhịp chờ: trình diễn hay như dùng thật', body: { mode: [v.oneOf(['demo', 'live', 'production']), 'Nhịp'] }, handler: ({ body }) => { const sla = pipeline.setSlaMode(body.mode === 'demo' ? 'demo' : 'live'); broadcast('state', pipeline.buildLiveState()); return { sla }; } }
  ];
};
