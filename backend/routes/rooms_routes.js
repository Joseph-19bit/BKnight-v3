const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { AppError, v, optional, check, polygonIn } = require('./validate');

const ZONES = ['REST_ZONE', 'HIGH_RISK_ZONE', 'EXIT_ZONE', 'IGNORE_ZONE', 'WALK_ZONE'];
const OBJECTS = ['BED', 'CHAIR', 'FAN', 'DOOR', 'OTHER', 'TOILET', 'CURTAIN'];
const size = v.number(1, 20), hour = v.number(0, 23, { int: true }), idle = optional(v.number(1, 1440, { int: true }), { nullable: true });
const phone = v.phone();
const IMAGE = /^\/uploads\/(bg-[a-zA-Z0-9-]+)\.(png|jpg|webp)$/;

module.exports = ({ repo, pipeline, uploadsDir, changed, record }) => {
  const need = id => { const ctx = repo.getRoomContext(id); if (!ctx) throw new AppError(404, 'Không tìm thấy phòng này.'); return ctx; };
  const note = (me, roomId, type, summary) => record({ roomId, category: 'ADMIN_LAYOUT', commandType: type, actor: me.name, summary });
  const removeImage = url => { const m = String(url || '').match(IMAGE); if (m) fs.rmSync(path.join(uploadsDir, `${m[1]}.${m[2]}`), { force: true }); };
  const state = () => pipeline.buildLiveState();

  return [
    { method: 'POST', path: '/api/houses', role: 'ADMIN', about: 'Tạo nhà mới kèm phòng đầu tiên', body: { name: [v.text(80), 'Tên nhà'], address: [optional(v.text(200, { min: 0 })), 'Địa chỉ'], elderly_name: [optional(v.text(80)), 'Người được theo dõi'], room_name: [optional(v.text(60)), 'Tên phòng'], floor_label: [optional(v.text(40)), 'Tên tầng'], width_m: [optional(size), 'Chiều rộng'], height_m: [optional(size), 'Chiều dài'] },
      handler: ({ body, me }) => {
        let ctx; const house = repo.transaction(() => { const h = repo.createHouse({ name: body.name, address: body.address || '', elderlyName: body.elderly_name || 'Người thân' }); ctx = repo.createRoom({ houseId: h.id, name: body.room_name || 'Phòng ngủ', floorLabel: body.floor_label || 'Tầng 1', widthM: body.width_m || 4, heightM: body.height_m || 4 }); return h; });
        note(me, ctx.room.id, 'CREATE_HOUSE', `Tạo nhà "${house.name}"`);
        pipeline.selectRoom(ctx.room.id); changed(); return { house, room_id: ctx.room.id, state: state() };
      } },
    { method: 'GET', path: '/api/houses/:id/settings', role: 'ADMIN', about: 'Thông tin nhà', handler: ({ params }) => repo.getHouseSettings(params.id) || (() => { throw new AppError(404, 'Không tìm thấy nhà này.'); })() },
    { method: 'PUT', path: '/api/houses/:id/settings', role: 'ADMIN', about: 'Sửa tên nhà, địa chỉ, người được theo dõi', body: { name: [v.text(80), 'Tên nhà'], address: [v.text(200, { min: 0 }), 'Địa chỉ'], elderly_name: [v.text(80), 'Người được theo dõi'], phone: [optional(phone, { nullable: true }), 'Số gọi về nhà'] },
      handler: ({ params, body }) => { const saved = repo.updateHouseSettings(params.id, body.name, body.address, body.elderly_name); if (!saved) throw new AppError(404, 'Không tìm thấy nhà này.'); if (body.phone !== undefined) repo.setHomePhone(saved.elderly.id, body.phone); changed(); return saved; } },
    { method: 'PUT', path: '/api/houses/:id/household', role: 'ADMIN', about: 'Giờ ngủ, nhắc ở yên, cách báo, bản tin sáng', body: { sleep_start_hour: [hour, 'Giờ đi ngủ'], sleep_end_hour: [hour, 'Giờ thức dậy'], idle_remind_min: [idle, 'Số phút ở yên'], idle_notify: [v.bool(), 'Nhắn hỏi thăm'], alert_mode: [v.oneOf(['SEQUENCE', 'ALL']), 'Cách báo'], report_hour: [optional(hour, { nullable: true }), 'Giờ gửi bản tin'] },
      handler: ({ params, body }) => { const h = repo.getHouseSettings(params.id); if (!h) throw new AppError(404, 'Không tìm thấy nhà này.'); repo.updateHousehold(h.house.elderly_id, body); changed(); return repo.getHouseSettings(params.id); } },

    { method: 'POST', path: '/api/rooms', role: 'ADMIN', about: 'Thêm phòng', body: { house_id: [v.id(), 'Nhà'], name: [v.text(60), 'Tên phòng'], floor_label: [optional(v.text(40)), 'Tên tầng'], width_m: [optional(size), 'Chiều rộng'], height_m: [optional(size), 'Chiều dài'], select: [optional(v.bool()), 'Chọn phòng'] },
      handler: ({ body, me }) => {
        const ctx = repo.createRoom({ houseId: body.house_id, name: body.name, floorLabel: body.floor_label || 'Tầng 1', widthM: body.width_m || 4, heightM: body.height_m || 4 });
        note(me, ctx.room.id, 'CREATE_ROOM', `Thêm phòng "${ctx.room.name}"`);
        if (body.select !== false) pipeline.selectRoom(ctx.room.id); changed(); return { room_id: ctx.room.id, state: state() };
      } },
    { method: 'POST', path: '/api/rooms/select', role: 'ADMIN', about: 'Chọn phòng hiện trước trên màn hình', body: { room_id: [v.id(), 'Phòng'] }, handler: ({ body }) => { need(body.room_id); const s = pipeline.selectRoom(body.room_id); changed(); return { state: s }; } },
    { method: 'PUT', path: '/api/rooms/:id/settings', role: 'ADMIN', about: 'Đổi tên phòng, tầng', body: { name: [v.text(60), 'Tên phòng'], floor_label: [v.text(40), 'Tên tầng'] }, handler: ({ params, body }) => { need(params.id); repo.updateRoomSettings(params.id, body.name, body.floor_label); changed(); return {}; } },
    { method: 'DELETE', path: '/api/rooms/:id', role: 'ADMIN', about: 'Xóa phòng và lịch sử của phòng', handler: ({ params, me }) => {
      const ctx = need(params.id); if (ctx.device?.provisioned && pipeline.hardwareMode) throw new AppError(400, 'Phòng này đang gắn radar. Hãy gỡ radar ở mục Thiết bị trước.');
      repo.deleteRoom(params.id); removeImage(ctx.room.background_image); pipeline.refresh(); note(me, null, 'DELETE_ROOM', `Xóa phòng "${ctx.room.name}"`); changed(); return {};
    } },
    { method: 'PUT', path: '/api/rooms/:id/layout', role: 'ADMIN', limit: 256 * 1024, about: 'Lưu sơ đồ phòng', handler: ({ params, body, me }) => {
      const { room } = need(params.id), w = body.width_m === undefined ? room.width_m : size(body.width_m, 'Chiều rộng'), h = body.height_m === undefined ? room.height_m : size(body.height_m, 'Chiều dài'), shape = polygonIn(w, h);
      const input = check(body, {
        name: [optional(v.text(60)), 'Tên phòng'], floor_label: [optional(v.text(40)), 'Tên tầng'], flip_x: [optional(v.bool(), { nullable: true }), 'Đảo trái phải'],
        sensors: [optional(v.list(v.shape({ id: [optional(v.id()), 'Radar'], name: [optional(v.text(60)), 'Tên radar'], sensor_type: [optional(v.oneOf(['RADAR_2D'])), 'Loại radar'], x_m: [v.number(0, w), 'Vị trí radar'], y_m: [v.number(0, h), 'Vị trí radar'], angle_deg: [optional(v.number(-360, 720)), 'Hướng radar'], fov_deg: [optional(v.number(10, 180)), 'Góc quét'] }), 4, { min: 1 })), 'Radar'],
        zones: [optional(v.list(v.shape({ id: [optional(v.id()), 'Vùng'], name: [v.text(60), 'Tên vùng'], zone_type: [v.oneOf(ZONES), 'Loại vùng'], polygon: [shape, 'Vùng'], max_idle_sec: [optional(v.number(0, 1e6)), 'Thời gian'], idle_remind_min: [idle, 'Số phút nhắc'] }))), 'Danh sách vùng'],
        objects: [optional(v.list(v.shape({ id: [optional(v.id()), 'Đồ đạc'], name: [v.text(60), 'Tên đồ đạc'], object_type: [v.oneOf(OBJECTS), 'Loại đồ đạc'], zone_role: [optional(v.oneOf(ZONES), { nullable: true }), 'Vai trò'], polygon: [polygonIn(w, h, { min: 4, max: 4 }), 'Đồ đạc'], idle_remind_min: [idle, 'Số phút nhắc'] }))), 'Danh sách đồ đạc']
      });
      const saved = repo.saveRoomLayout(params.id, { name: input.name, floorLabel: input.floor_label, widthM: w, heightM: h, sensors: input.sensors, zones: input.zones, objects: input.objects, flipX: input.flip_x });
      note(me, params.id, 'SAVE_LAYOUT', `Lưu sơ đồ ${saved.room.name}`); changed(); return { state: pipeline.buildLiveState(Date.now(), params.id) };
    } },

    { method: 'GET', path: '/api/rooms/:id/background', role: 'FAMILY', about: 'Ảnh nền của phòng, chia phần', handler: ({ params, query }) => {
      const m = String(need(params.id).room.background_image || '').match(IMAGE), part = Number(query.get('part') || 0), chunk = 750000;
      let data; try { data = m && fs.readFileSync(path.join(uploadsDir, `${m[1]}.${m[2]}`)); } catch { data = null; }
      if (!data) throw new AppError(404, 'Phòng này chưa có ảnh nền.');
      if (!Number.isInteger(part) || part < 0 || part > 4 || part * chunk >= data.length) throw new AppError(400, 'Phần ảnh không hợp lệ.');
      return { type: m[2] === 'jpg' ? 'jpeg' : m[2], parts: Math.ceil(data.length / chunk), data_part: data.subarray(part * chunk, (part + 1) * chunk).toString('base64') };
    } },
    { method: 'POST', path: '/api/rooms/:id/background', role: 'ADMIN', limit: 4 * 1024 * 1024, about: 'Tải ảnh nền PNG, JPEG, WebP', handler: ({ params, body }) => {
      const { room } = need(params.id), m = String(body.data_url || '').match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/i);
      if (!m) throw new AppError(400, 'Chỉ nhận ảnh PNG, JPEG hoặc WebP.');
      const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase(), data = Buffer.from(m[2], 'base64');
      const real = ext === 'png' ? data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) : ext === 'jpg' ? data.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) : data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP';
      if (!real) throw new AppError(400, 'Tệp này không phải ảnh thật.');
      fs.mkdirSync(uploadsDir, { recursive: true });
      const url = `/uploads/bg-${crypto.randomUUID()}.${ext}`; fs.writeFileSync(path.join(uploadsDir, path.basename(url)), data);
      repo.updateRoomBackground(params.id, url); removeImage(room.background_image); changed(); return { background_image: url };
    } },
    { method: 'DELETE', path: '/api/rooms/:id/background', role: 'ADMIN', about: 'Gỡ ảnh nền', handler: ({ params }) => { const { room } = need(params.id); repo.updateRoomBackground(params.id, null); removeImage(room.background_image); changed(); return {}; } }
  ];
};
