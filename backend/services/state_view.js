const { isWithin48hWindow } = require('../channels/zalo_adapter');
const { demoEnabled } = require('../config/auth');
const { SLA_PRESETS } = require('../config/constants');

/** Người thân như trình duyệt được thấy: không có định danh Zalo Bot. */
const publicCaregiver = (c, nowMs) => ({ ...c, zalo_bot_chat_id: undefined, bot_linked: Boolean(c.zalo_bot_chat_id), within_48h_window: isWithin48hWindow(c, nowMs) });
const publicDevice = d => d && { ...d, health: d.health_json ? JSON.parse(d.health_json) : null, health_json: undefined };
/** Ảnh và đường đi chỉ tải khi mở chi tiết. */
const eventSummary = e => e && { ...e, snapshot_svg: undefined, trajectory_json: undefined, evidence_json: undefined, evidence: e.evidence_json ? JSON.parse(e.evidence_json) : null };

function roomSummary(pipeline, room, house, nowMs) {
  const { repo } = pipeline, m = pipeline.monitors.get(room.id), device = publicDevice(repo.db.prepare('SELECT * FROM devices WHERE room_id = ? ORDER BY provisioned DESC LIMIT 1').get(room.id));
  const simulated = !pipeline.hardwareMode, ctx = repo.getRoomContext(room.id), order = pipeline.family.callOrder(ctx?.caregivers || [], nowMs, simulated), all = ctx?.elderly?.alert_mode === 'ALL', active = eventSummary(repo.getActiveEvent(room.id)) || null;
  // Hết đếm ngược thì ai sẽ thật sự được báo. Danh sách rỗng nghĩa là chưa gửi được cho ai, và màn hình phải nói đúng như vậy.
  const tells = (all ? order : order.slice(0, 1)).filter(c => pipeline.family.reachable(c, simulated)).map(c => c.full_name);
  if (active?.responder_id) active.responder_name = ctx.caregivers.find(c => c.id === active.responder_id)?.full_name || null;
  return { id: room.id, name: room.name, floor_label: room.floor_label, house_id: house.id, house_name: house.name, device: device || null, monitored: pipeline.hardwareMode ? Boolean(device?.provisioned) : true,
    paused_until: device?.maintenance_until > nowMs ? device.maintenance_until : null, event: active, tells, live: m ? m.live() : null };
}

/** Toàn bộ những gì một màn hình cần. Chỉ dựng khi có thay đổi thật; vị trí người đi lại gửi riêng bằng sự kiện "live". */
function buildLiveState(pipeline, nowMs, roomId) {
  const { repo, family, sla, hardwareMode } = pipeline, houses = repo.listHousesWithRooms(), ctx = roomId ? repo.getRoomContext(roomId) : null;
  const shared = {
    nowMs, version: '3.0', dataSource: 'SQLite', houses, rooms: houses.flatMap(h => h.rooms.map(r => roomSummary(pipeline, r, h, nowMs))), mainRoomId: pipeline.activeRoomId,
    hardwareMode, demoEnabled: !hardwareMode && demoEnabled(), sla: sla || SLA_PRESETS.demo, recordingEnabled: pipeline.recordingEnabled, modelShadow: pipeline.modelShadow?.snapshot() || null,
    sendMode: { live: family.liveAlerts, demoReal: process.env.ZALO_BOT_DEMO === 'true', bot: family.bot?.status() || { enabled: false }, queue: repo.outboxSummary() },
    notifierStatuses: pipeline.dispatcher ? pipeline.dispatcher.getStatuses() : [], storageError: pipeline.storageError?.atMs > nowMs - 600000 ? pipeline.storageError : null
  };
  if (!ctx) return { ...shared, house: houses[0] || null, room: null, elderly: null, device: null, caregivers: [], sensors: [], zones: [], objects: [], fsm: { state: 'UNAVAILABLE', reason: 'Chưa có phòng nào' }, activeEvent: null, activeDeliveries: [], recentEvents: [], latestPoint: null, trail: [], commandLogs: [] };

  const m = pipeline.monitor(roomId), live = m.live(), active = repo.getActiveEvent(roomId), primary = ctx.caregivers[0];
  return {
    ...shared, house: ctx.house, room: ctx.room, elderly: ctx.elderly, device: publicDevice(ctx.device), sensors: ctx.sensors, zones: ctx.zones, objects: ctx.objects,
    allDevices: repo.listAllDevices().map(publicDevice), caregivers: ctx.caregivers.map(c => publicCaregiver(c, nowMs)),
    within48h: primary ? nowMs - primary.last_zalo_interaction_at <= 48 * 3600000 : false, maintenanceActive: Boolean(ctx.device?.maintenance_until > nowMs),
    simulated: live.simulated || shared.demoEnabled, latestPoint: live.latestPoint, currentZone: live.currentZone, trail: m.latestFeatures.trail, kinematics: { ...m.latestFeatures, trail: undefined },
    fsm: live.fsm, radarFps: live.radarFps, hardwareConnected: hardwareMode && live.connected, lastSeenAt: live.lastSeenAt,
    activeEvent: eventSummary(active) || null, responder: active?.responder_id ? publicCaregiver(ctx.caregivers.find(c => c.id === active.responder_id) || { full_name: 'Một người thân' }, nowMs) : null,
    activeDeliveries: active ? repo.listDeliveriesForEvent(active.id) : [], recentEvents: repo.listRecentEvents(roomId, 8).map(eventSummary), commandLogs: []
  };
}

module.exports = { buildLiveState, eventSummary, publicDevice, publicCaregiver };
