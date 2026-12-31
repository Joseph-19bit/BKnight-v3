const { AppError, v, optional } = require('./validate');
const { probe } = require('../bridge/radar_link');
const { scan } = require('../bridge/discover');
const { PHASES } = require('../services/setup_walk');

const LAN = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|127\.)\d/;
const host = () => (x, label) => { const h = v.text(80)(x, label).toLowerCase(); if (!(LAN.test(h) && /^\d{1,3}(\.\d{1,3}){3}$/.test(h)) && !/^[a-z0-9-]{1,63}\.local$/.test(h)) throw new AppError(400, 'Địa chỉ phải là số IP trong mạng nhà, ví dụ 192.168.1.25.'); return h; };
const key = () => (x, label) => { const k = v.text(200)(x, label).toLowerCase(); if (!/^[0-9a-f]{64}$/.test(k)) throw new AppError(400, 'Khóa thiết bị gồm đúng 64 ký tự, từ 0 đến 9 và a đến f.'); return k; };
const link = { host: [host(), 'Địa chỉ thiết bị'], port: [optional(v.number(1, 65535, { int: true })), 'Cổng'], token: [optional(key()), 'Khóa thiết bị'], device_id: [optional(v.id()), 'Thiết bị'] };

module.exports = ({ repo, pipeline, getPool, hardwareMode, setupWalk, changed, record }) => {
  const pool = () => { const p = getPool(); if (!p) throw new AppError(400, 'Bản trình diễn không nối radar thật. Hãy đóng cửa sổ này và mở CHAY-RADAR-THAT.bat.'); return p; };
  const tokenOf = body => body.token || pool().registry.get(body.device_id)?.token || pool().registry.localToken() || (() => { throw new AppError(400, 'Máy này chưa có khóa của ESP32. Hãy nạp ESP32 bằng NAP-ESP32.bat trên máy này, hoặc nhập khóa vào ô Khóa thiết bị.'); })();
  let scanning = null;
  return [
    { method: 'POST', path: '/api/exhibition', role: 'ADMIN', about: 'Trình chiếu radar tại máy nhà',
      body: { enabled: [v.bool(), 'Chia sẻ'], room_id: [optional(v.id()), 'Phòng'] },
      handler: ({ body }) => {
        const p = pool(), show = p.exhibition;
        if (!show?.view().configured) throw new AppError(400, 'Chưa liên kết website.');
        if (body.enabled) {
          if (!p.registry.list().some(d => d.roomId === body.room_id)) throw new AppError(400, 'Chọn phòng có radar.');
          show.start(body.room_id);
        } else show.stop();
        return show.view();
      } },
    { method: 'GET', path: '/api/devices', role: 'ADMIN', about: 'Radar đã khai báo (không kèm khóa)', handler: () => ({ exhibition: getPool()?.exhibition?.view(), devices: getPool()?.view() || [], hardwareMode, hasLocalToken: Boolean(getPool()?.registry.localToken()) }) },
    { method: 'POST', path: '/api/devices/scan', role: 'ADMIN', about: 'Tìm ESP32 trong mạng nhà', handler: async () => { pool(); const r = await (scanning ||= scan().finally(() => { scanning = null; })), known = pool().registry.list(); return { networks: r.networks, found: r.found.map(h => ({ host: h, known: known.find(d => d.host === h)?.name || null })) }; } },
    { method: 'POST', path: '/api/devices/test', role: 'ADMIN', about: 'Thử kết nối trước khi lưu', body: link, handler: async ({ body }) => { pool(); const token = tokenOf(body); try { return { info: await probe({ host: body.host, port: body.port || 3443, token }, { timeoutMs: 4000 }) }; } catch (err) { throw new AppError(502, err.message); } } },
    { method: 'POST', path: '/api/devices', role: 'ADMIN', about: 'Gắn radar vào phòng', body: { ...link, name: [v.text(40), 'Tên radar'], room_id: [v.id(), 'Phòng'] }, handler: async ({ body, me }) => {
      const p = pool(); if (!repo.getRoomContext(body.room_id)) throw new AppError(404, 'Không tìm thấy phòng này.');
      let added; try { added = await p.add({ id: body.device_id || null, name: body.name, host: body.host, port: body.port || 3443, token: tokenOf(body), roomId: body.room_id }); } catch (err) { if (err instanceof AppError) throw err; throw new AppError(502, err.message); }
      record({ roomId: body.room_id, category: 'DEVICE', commandType: 'ADD_DEVICE', actor: me.name, summary: `Gắn radar "${body.name}" vào phòng` }); changed(); return added;
    } },
    { method: 'DELETE', path: '/api/devices/:id', role: 'ADMIN', about: 'Gỡ radar', handler: ({ params, me }) => { const p = pool(), d = p.registry.get(params.id); if (!d) throw new AppError(404, 'Không tìm thấy radar này.'); p.remove(params.id); record({ category: 'DEVICE', commandType: 'REMOVE_DEVICE', actor: me.name, summary: `Gỡ radar "${d.name}"`, status: 'WARN' }); changed(); return {}; } },
    { method: 'POST', path: '/api/devices/:id/threshold', role: 'ADMIN', about: 'Sau bao nhiêu giây im lặng thì coi là mất kết nối', body: { offline_threshold_sec: [v.number(10, 600, { int: true }), 'Số giây'] }, handler: ({ params, body }) => { if (!repo.getDevice(params.id)) throw new AppError(404, 'Không tìm thấy radar này.'); repo.setDeviceThreshold(params.id, body.offline_threshold_sec); changed(); return {}; } },
    { method: 'GET', path: '/api/setup-walk', role: 'ADMIN', about: 'Tiến độ đi thử và gợi ý sơ đồ', handler: () => setupWalk.status() },
    { method: 'POST', path: '/api/setup-walk', role: 'ADMIN', about: 'Bắt đầu hoặc dừng một bước đi thử', body: { action: [v.oneOf(['start', 'finish', 'clear']), 'Thao tác'], phase: [optional(v.oneOf(Object.keys(PHASES))), 'Bước'], room_id: [optional(v.id()), 'Phòng'] }, handler: ({ body }) => {
      if (body.action === 'clear') { setupWalk.clear(); return setupWalk.status(); }
      if (body.action === 'finish') return setupWalk.finish();
      const roomId = body.room_id || pipeline.activeRoomId;
      if (!pipeline.monitor(roomId)?.connected || !hardwareMode) throw new AppError(400, 'Phòng này chưa có radar đang chạy. Hãy gắn radar trước khi đi thử.');
      return setupWalk.start(roomId, body.phase || 'walls');
    } }
  ];
};
