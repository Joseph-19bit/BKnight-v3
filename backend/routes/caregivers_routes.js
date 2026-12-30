const { AppError, v, optional } = require('./validate');

const hour = optional(v.number(0, 23, { int: true }), { nullable: true });
const extra = { zalo_user_id: [optional(v.text(64, { min: 0 })), 'Zalo UID'], channel: [optional(v.oneOf(['ZALO', 'SMS', 'CALL'])), 'Kênh'], priority_order: [optional(v.number(1, 50, { int: true })), 'Thứ tự'],
  wait_seconds: [optional(v.number(5, 1800, { int: true })), 'Thời gian chờ'], duty_days: [optional(v.number(0, 127, { int: true }), { nullable: true }), 'Ngày trực'], duty_from: [hour, 'Giờ bắt đầu trực'], duty_to: [hour, 'Giờ hết trực'] };
const toRow = b => ({ fullName: b.full_name, phoneE164: b.phone_e164, channel: b.channel, zaloUserId: b.zalo_user_id, priorityOrder: b.priority_order, waitSeconds: b.wait_seconds, dutyDays: b.duty_days, dutyFrom: b.duty_from, dutyTo: b.duty_to });

module.exports = ({ repo, pipeline, hardwareMode, changed, record }) => {
  const elderlyOf = body => { const id = body.elderly_id || repo.getRoomContext(pipeline.activeRoomId)?.elderly?.id; if (!id || !repo.db.prepare('SELECT 1 FROM elderly_profiles WHERE id = ?').get(id)) throw new AppError(400, 'Hãy tạo nhà trước khi thêm người thân.'); return id; };
  const need = id => { const c = repo.db.prepare('SELECT * FROM caregivers WHERE id = ?').get(id); if (!c) throw new AppError(404, 'Không tìm thấy người thân này.'); return c; };
  const done = () => { changed(); return { state: pipeline.buildLiveState() }; };
  return [
    { method: 'POST', path: '/api/caregivers', role: 'ADMIN', about: 'Thêm người thân', body: { full_name: [v.text(80), 'Tên người thân'], phone_e164: [v.phone(), 'Số điện thoại'], elderly_id: [optional(v.id()), 'Người được theo dõi'], ...extra }, handler: ({ body, me }) => {
      const elderlyId = elderlyOf(body); if (repo.getCaregivers(elderlyId).length >= 15) throw new AppError(400, 'Tối đa 15 người thân.');
      const row = toRow(body); repo.createCaregiver({ ...row, elderlyId, channel: row.channel || 'ZALO', waitSeconds: row.waitSeconds || (hardwareMode ? 60 : 12), dutyDays: row.dutyDays ?? null, dutyFrom: row.dutyFrom ?? null, dutyTo: row.dutyTo ?? null });
      record({ category: 'SYSTEM', commandType: 'ADD_CAREGIVER', actor: me.name, summary: `Thêm người thân ${body.full_name}` }); return done();
    } },
    { method: 'POST', path: '/api/caregivers/reorder', role: 'ADMIN', about: 'Đổi thứ tự báo tin', body: { ordered_ids: [v.list(v.id(), 50, { min: 1 }), 'Thứ tự'] }, handler: ({ body, me }) => {
      const elderlyId = need(body.ordered_ids[0]).elderly_id, all = repo.getCaregivers(elderlyId).map(c => c.id);
      if (new Set(body.ordered_ids).size !== all.length || !all.every(id => body.ordered_ids.includes(id))) throw new AppError(409, 'Danh sách người thân vừa thay đổi. Hãy tải lại trang.');
      repo.transaction(() => repo.reorderCaregivers(elderlyId, body.ordered_ids)); record({ category: 'SYSTEM', commandType: 'REORDER_CAREGIVERS', actor: me.name, summary: 'Đổi thứ tự báo tin' }); return done();
    } },
    { method: 'PUT', path: '/api/caregivers/:id', role: 'ADMIN', about: 'Sửa người thân, ca trực, thời gian chờ', body: { full_name: [optional(v.text(80)), 'Tên người thân'], phone_e164: [optional(v.phone()), 'Số điện thoại'], ...extra }, handler: ({ params, body }) => { need(params.id); repo.updateCaregiver(params.id, toRow(body)); return done(); } },
    { method: 'DELETE', path: '/api/caregivers/:id', role: 'ADMIN', about: 'Xóa người thân', handler: ({ params, me }) => { const c = need(params.id); repo.transaction(() => repo.deleteCaregiver(params.id)); record({ category: 'SYSTEM', commandType: 'DELETE_CAREGIVER', actor: me.name, summary: `Xóa người thân ${c.full_name}` }); return done(); } }
  ];
};
