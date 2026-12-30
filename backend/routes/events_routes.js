const { AppError, v, optional } = require('./validate');
const { eventSummary } = require('../services/state_view');
const { classifyZone } = require('../engine/zone_mapper');

const ACTIONS = { ack: '#ack_coming', safe: '#resolved', false: '#false_alarm' };
const TAGS = ['ASSISTED_SAFE', 'ANIMAL_FAN', 'SITTING_PICKUP', 'OTHER'];

module.exports = ({ repo, pipeline, simulator, chatbot, broadcast, changed, record }) => {
  const parse = text => { try { return text ? JSON.parse(text) : null; } catch { return null; } };
  const load = id => { const e = repo.getEventById(id); if (!e) throw new AppError(404, 'Không tìm thấy cảnh báo này.'); return e; };
  const cancel = ({ body, me }) => {
    const roomId = body.room_id || pipeline.activeRoomId, fsm = pipeline.fsmFor(roomId);
    const cancelled = Boolean(fsm?.cancelSuspicion(fsm.lastTick ?? Date.now()));
    if (cancelled) { if (simulator.rooms.includes(roomId)) simulator.stop(); pipeline.monitor(roomId).saveSuspicion(); record({ roomId, category: 'ALERT', commandType: 'CANCELLED', actor: me.name, summary: `${me.name} bấm "Không sao, đừng báo", không báo người thân` }); }
    broadcast('state', pipeline.buildLiveState());
    return { cancelled };
  };
  return [
    { method: 'GET', path: '/api/events', role: 'FAMILY', about: 'Lịch sử cảnh báo, có lọc', handler: ({ query }) => {
      const roomId = query.get('roomId'), before = Number(query.get('before')) || null, result = query.get('result');
      const rows = repo.listEvents({ roomIds: roomId ? [roomId] : null, before, result: ['open', 'safe', 'false'].includes(result) ? result : null, limit: 31 });
      return { events: rows.slice(0, 30).map(eventSummary), more: rows.length > 30 };
    } },
    { method: 'GET', path: '/api/events/:id', role: 'FAMILY', about: 'Chi tiết một cảnh báo: ảnh sơ đồ, đường đi, đã báo ai', handler: ({ params }) => {
      const e = load(params.id), ctx = repo.getRoomContext(e.room_id);
      return { event: { ...eventSummary(e), snapshot_svg: e.snapshot_svg }, trail: parse(e.trajectory_json) || [], deliveries: repo.listDeliveriesForEvent(e.id).map(d => ({ id: d.id, caregiver_name: d.caregiver_name, delivery_status: d.delivery_status, channel: d.channel, sent_at: d.sent_at, ack_at: d.ack_at })),
        room: ctx?.room || null, zones: ctx ? [...ctx.zones, ...ctx.objects] : [], sensors: ctx?.sensors || [], closed_by_name: ctx?.caregivers.find(c => c.id === e.closed_by)?.full_name || null };
    } },
    { method: 'POST', path: '/api/family/action', role: 'FAMILY', about: 'Tôi đang tới, đã an toàn, báo nhầm', body: { event_id: [v.id(), 'Cảnh báo'], action: [v.oneOf(Object.keys(ACTIONS)), 'Thao tác'], caregiver_id: [optional(v.id(), { nullable: true }), 'Người thân'], reason_tag: [optional(v.oneOf(TAGS), { nullable: true }), 'Lý do'] },
      handler: ({ body, me }) => {
        const event = load(body.event_id), ctx = repo.getRoomContext(event.room_id);
        const actor = ctx.caregivers.find(c => c.id === (body.caregiver_id || me.caregiverId || event.responder_id)) || ctx.caregivers[0];
        if (!actor) throw new AppError(400, 'Nhà này chưa có người thân nào. Hãy thêm người thân trước.');
        const result = chatbot.handleUserInput({ caregiverId: actor.id, text: ACTIONS[body.action] + ':' + event.id, simulated: true });
        if (!result.ok) throw new AppError(400, result.error);
        if (body.action === 'false' && body.reason_tag) repo.db.prepare("UPDATE fall_events SET reason_tag = ? WHERE id = ? AND status = 'RESOLVED' AND closed_by = ?").run(body.reason_tag, event.id, actor.id);
        if (simulator.rooms.includes(event.room_id)) simulator.stop();
        return { message: result.message, event: eventSummary(repo.getEventById(event.id)) };
      } },
    { method: 'POST', path: '/api/family/cancel', role: 'FAMILY', about: 'Không sao, đừng báo (lúc đếm ngược)', body: { room_id: [optional(v.id()), 'Phòng'] }, handler: cancel },
    { method: 'POST', path: '/api/family/im-ok', role: 'FAMILY', about: 'Tên cũ của /api/family/cancel', body: { room_id: [optional(v.id()), 'Phòng'] }, handler: cancel },
    { method: 'POST', path: '/api/events/:id/seat', role: 'ADMIN', about: 'Khai báo chỗ ngồi ngay tại nơi vừa báo nhầm', body: { name: [v.text(60), 'Tên chỗ ngồi'] }, handler: ({ params, body, me }) => {
      const e = load(params.id), ctx = repo.getRoomContext(e.room_id), { width_m: w, height_m: h } = ctx.room;
      if (classifyZone({ x: e.last_x, y: e.last_y }, [...ctx.zones, ...ctx.objectZones]).zone_type === 'REST_ZONE') throw new AppError(400, 'Chỗ này đã được khai báo là chỗ nghỉ rồi.');
      const half = 0.5, x = Math.max(0, Math.min(w - 2 * half, e.last_x - half)), y = Math.max(0, Math.min(h - 2 * half, e.last_y - half)), r = n => Math.round(n * 100) / 100;
      repo.saveRoomLayout(ctx.room.id, { objects: [...ctx.objects, { name: body.name, object_type: 'CHAIR', zone_role: 'REST_ZONE', polygon: [[x, y], [x + 2 * half, y], [x + 2 * half, y + 2 * half], [x, y + 2 * half]].map(p => p.map(r)) }] });
      record({ roomId: ctx.room.id, category: 'ADMIN_LAYOUT', commandType: 'ADD_SEAT', actor: me.name, summary: `Thêm chỗ ngồi "${body.name}" sau khi báo nhầm` });
      changed(); return {};
    } },
    { method: 'POST', path: '/api/maintenance', role: 'ADMIN', about: 'Tạm dừng cảnh báo tối đa 2 giờ, hoặc bật lại', body: { room_id: [optional(v.id()), 'Phòng'], minutes: [optional(v.number(1, 120, { int: true })), 'Số phút'], resume: [optional(v.bool()), 'Bật lại'] },
      handler: ({ body, me }) => {
        const ctx = repo.getRoomContext(body.room_id || pipeline.activeRoomId);
        if (!ctx?.device) throw new AppError(404, 'Không tìm thấy phòng này.');
        if (!body.resume && !body.minutes) throw new AppError(400, 'Hãy chọn thời gian tạm dừng, từ 1 đến 120 phút.');
        repo.setPause(ctx.device.device_id, body.resume ? null : Date.now() + body.minutes * 60000);
        record({ roomId: ctx.room.id, category: 'SYSTEM', commandType: body.resume ? 'RESUME' : 'PAUSE', actor: me.name, summary: body.resume ? `Bật lại cảnh báo ở ${ctx.room.name}` : `Tạm dừng cảnh báo ở ${ctx.room.name} trong ${body.minutes} phút` });
        changed(); return {};
      } }
  ];
};
