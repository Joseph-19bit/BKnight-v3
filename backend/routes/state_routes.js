const { AppError } = require('./validate');

const MAX_CLIENTS = 60;

module.exports = ({ repo, pipeline, simulator, live, selfTest }) => [
  { method: 'GET', path: '/api/health', role: 'PUBLIC', about: 'Máy chủ còn chạy không', handler: () => ({ status: 'healthy', timestamp: Date.now() }) },
  { method: 'GET', path: '/api/state', role: 'FAMILY', about: 'Toàn bộ trạng thái của một phòng và tóm tắt mọi phòng', handler: ({ query }) => {
    const roomId = query.get('roomId');
    if (roomId && !repo.getRoomContext(roomId)) throw new AppError(404, 'Không tìm thấy phòng này.');
    const state = pipeline.buildLiveState(Date.now(), roomId || pipeline.activeRoomId);
    return { ...state, simulator: simulator.getStatus(), ...(state.demoEnabled ? { chatMessages: repo.listChatMessages(60) } : {}) };
  } },
  { method: 'GET', path: '/api/houses', role: 'FAMILY', about: 'Danh sách nhà và phòng', handler: () => ({ houses: repo.listHousesWithRooms() }) },
  { method: 'GET', path: '/api/logs', role: 'ADMIN', about: 'Nhật ký hệ thống', handler: ({ query }) => ({ logs: repo.listCommandLogs({ category: query.get('category') || 'ALL', limit: Math.min(500, Math.max(1, Number(query.get('limit')) || 100)) }) }) },
  { method: 'GET', path: '/api/self-test', role: 'ADMIN', about: 'Tự kiểm tra toàn hệ thống', handler: async () => ({ checks: await selfTest() }) },
  { method: 'GET', path: '/api/stream', role: 'FAMILY', about: 'Luồng cập nhật trực tiếp (SSE)', handler: ({ req, res, me }) => {
    if (live.size >= MAX_CLIENTS) throw new AppError(503, 'Đang có quá nhiều trang mở. Hãy đóng bớt.');
    live.open(req, res, me);
  } }
];
