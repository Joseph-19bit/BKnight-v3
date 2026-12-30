const { AppError, v, optional } = require('./validate');
const { isLoopback } = require('./http');

module.exports = ({ repo, pipeline, simulator, recording, backup, listBackups, changed, record }) => [
  { method: 'GET', path: '/api/houses/:id/export', role: 'ADMIN', about: 'Tải về toàn bộ dữ liệu của một nhà', handler: ({ params }) => { const data = repo.exportHousehold(params.id); if (!data) throw new AppError(404, 'Không tìm thấy nhà này.'); return { data }; } },
  { method: 'POST', path: '/api/import', role: 'ADMIN', limit: 12 * 1024 * 1024, about: 'Nhập dữ liệu thành một nhà mới', handler: ({ body, me }) => {
    const id = repo.importHousehold(body.data), room = repo.getHouseSettings(id).rooms[0];
    if (room && !pipeline.activeRoomId) pipeline.selectRoom(room.id);
    record({ category: 'SYSTEM', commandType: 'IMPORT', actor: me.name, summary: 'Nhập dữ liệu một nhà từ tệp' }); changed(); return { house_id: id };
  } },
  { method: 'DELETE', path: '/api/houses/:id', role: 'ADMIN', about: 'Xóa hẳn một nhà, cần gõ lại đúng tên nhà', body: { confirm_name: [v.text(80), 'Tên nhà'] }, handler: ({ params, body, me }) => {
    const h = repo.getHouseSettings(params.id); if (!h) throw new AppError(404, 'Không tìm thấy nhà này.');
    if (h.house.name.normalize('NFC') !== body.confirm_name) throw new AppError(400, 'Tên nhà gõ lại chưa khớp.');
    simulator.stop(); repo.deleteHousehold(params.id); pipeline.refresh();
    record({ category: 'SYSTEM', commandType: 'DELETE_HOUSE', actor: me.name, summary: 'Đã xóa toàn bộ dữ liệu của một nhà', status: 'WARN' }); changed(); return {};
  } },
  { method: 'GET', path: '/api/backups', role: 'ADMIN', about: 'Danh sách bản sao lưu', handler: () => ({ backups: listBackups().map(({ name, at, bytes }) => ({ name, at, bytes })) }) },
  { method: 'POST', path: '/api/backups', role: 'ADMIN', about: 'Sao lưu ngay', handler: () => ({ name: backup('thu-cong') }) },
  { method: 'GET', path: '/api/prototype/recording', role: 'ADMIN', about: 'Trạng thái ghi dữ liệu radar', handler: () => { if (!recording) throw new AppError(404, 'Chỉ có khi chạy radar thật.'); return recording.status(); } },
  { method: 'POST', path: '/api/prototype/recording', role: 'ADMIN', about: 'Ghi 20 giây dữ liệu radar, chỉ từ máy tính này, cần mọi người đồng ý', body: { action: [v.oneOf(['start', 'stop', 'preview']), 'Thao tác'], label: [optional(v.id()), 'Hoạt động'], consent: [optional(v.bool()), 'Đồng ý'], everyone: [optional(v.bool()), 'Mọi người đồng ý'], room_id: [optional(v.id()), 'Phòng'] }, handler: ({ req, body }) => {
    if (!recording) throw new AppError(404, 'Chỉ có khi chạy radar thật.');
    if (!isLoopback(req)) throw new AppError(403, 'Chỉ ghi được từ chính máy tính chạy BKnight.');
    if (body.action === 'preview') return require('../bridge/preview').previewAlert();
    return body.action === 'start' ? recording.start(body.label, body.consent, { everyone: body.everyone === true, roomId: body.room_id || pipeline.activeRoomId }) : recording.stop();
  } }
];
