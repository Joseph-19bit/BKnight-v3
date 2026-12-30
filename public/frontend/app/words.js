/** Mọi câu mô tả tình hình nằm ở đây, để trang chủ, cảnh báo, lịch sử và trình diễn luôn nói giống nhau. */
const two = n => String(n).padStart(2, '0');
export const clock = ms => { const d = new Date(ms); return two(d.getHours()) + ':' + two(d.getMinutes()); };
export const low = s => (s ? s.charAt(0).toLocaleLowerCase('vi') + s.slice(1) : '');
export const plainName = s => String(s || '').replace(/\s*\(.*\)\s*$/, '');
export const phoneText = p => String(p || '').replace(/^\+84/, '0').replace(/^(02\d)(\d{4})(\d{4})$/, '$1 $2 $3').replace(/^(\d{4})(\d{3})(\d+)$/, '$1 $2 $3');
export function dayTitle(ms, now = Date.now()) {
  const d = new Date(ms), days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return 'Hôm nay'; if (days === 1) return 'Hôm qua';
  return ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'][d.getDay()] + ', ' + d.getDate() + '/' + (d.getMonth() + 1) + (d.getFullYear() !== new Date(now).getFullYear() ? '/' + d.getFullYear() : '');
}
export function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000)); if (s < 60) return s + ' giây';
  const m = Math.floor(s / 60); if (m < 60) return m + ' phút'; const h = Math.floor(m / 60); return h < 48 ? h + ' giờ' + (m % 60 ? ' ' + (m % 60) + ' phút' : '') : Math.floor(h / 24) + ' ngày';
}
export const listNames = names => (names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' và ' + names.at(-1));

/** Tình hình của một phòng. tone quyết định ánh đèn của căn phòng trên màn hình. */
export function describe(room, state) {
  const live = room.live, fsm = live?.fsm, event = room.event, device = room.device, tells = (room.tells || []).map(plainName);
  if (event) {
    const place = room.name + (event.zone_name && event.zone_type !== 'WALK_ZONE' ? ', gần ' + low(event.zone_name) : '');
    if (event.status !== 'ACKNOWLEDGED') return { tone: 'alarm', step: 3, title: 'Nghi ngờ té ngã', text: place + '. Hãy gọi điện hoặc đến xem ngay.' };
    return { tone: 'coming', step: 4, title: (plainName(event.responder_name) || 'Người thân') + ' đang tới', text: place + '. Bấm "Đã an toàn" khi đã gặp và mọi người ổn.' };
  }
  if (state.cutOff) return { tone: 'off', step: -1, title: 'Không biết tình hình lúc này', text: 'Trang này mất liên lạc với BKnight. Hãy gọi hỏi thăm, rồi xem cửa sổ BKnight trên máy tính ở nhà còn mở không.' };
  if (!room.monitored) return { tone: 'none', step: -1, title: 'Chưa gắn radar', text: 'Phòng này chưa được theo dõi.' };
  const working = state.hardwareMode ? Boolean(live?.connected) && performance.now() - (room.liveAt ?? 0) < (state.staleMs || 6000) : device?.status === 'ONLINE';
  if (!working) return { tone: 'off', step: -1, title: 'Không thấy được trong phòng', text: (device?.last_heartbeat_at > 1e6 ? 'Mất kết nối với radar từ ' + clock(device.last_heartbeat_at) + '. ' : 'Radar chưa kết nối. ') + 'Hãy gọi hỏi thăm, rồi kiểm tra nguồn điện và Wi-Fi của radar.' };
  if (room.paused_until) return { tone: 'paused', step: -1, title: 'Đang tạm dừng cảnh báo', text: 'Nếu có người té lúc này, hệ thống sẽ không báo. Tự bật lại lúc ' + clock(room.paused_until) + '.' };
  if (fsm?.state === 'PRE_ALERT') return { tone: 'count', step: 2, title: 'Có thể vừa bị té', text: `Đang chờ xem có đứng dậy không. ${tells.length ? `Hết giờ sẽ báo ${listNames(tells)}.` : 'Hết giờ thì cảnh báo hiện ở đây, KHÔNG gửi tin cho ai, vì chưa cài xong phần gửi tin.'}` };
  if (fsm?.state === 'SUSPECT') return { tone: 'watch', step: 1, title: 'Đang để ý', text: 'Vừa có di chuyển nhanh đột ngột. Đang xem có nằm yên không.' };
  const n = fsm?.peopleCount || 0, zone = live?.currentZone;
  const where = n > 1 ? `Radar thấy ${n} người.` : n ? 'Một người ' + (zone && zone.zone_type !== 'WALK_ZONE' ? 'ở ' + low(zone.name) : 'đang ở trong phòng') + '.' : 'Radar chưa thấy ai. Phòng trống, hoặc người trong phòng đang nằm yên.';
  return { tone: 'ok', step: 0, title: 'Không có gì bất thường', text: where };
}
/** Giây còn lại của lúc đếm ngược, tính tiếp giữa hai lần cập nhật. */
export function secondsLeft(room, state) {
  const fsm = room.live?.fsm; if (fsm?.state !== 'PRE_ALERT') return null;
  return Math.max(0, Math.ceil((state.sla.confirmMs - fsm.elapsedMs - (performance.now() - (room.liveAt ?? performance.now()))) / 1000));
}

export const DELIVERY = { PENDING: 'đang gửi', PROVIDER_ACCEPTED: 'Zalo đã nhận tin', ACKNOWLEDGED: 'đã trả lời', SIMULATED_SENT: 'mô phỏng, không gửi thật', PREVIEW_ONLY: 'CHƯA gửi, vì chưa bật gửi tin thật', NOT_LINKED: 'CHƯA gửi, vì người này chưa nối Zalo', FAILED: 'gửi không được', CANCELLED: 'không cần gửi nữa', SKIPPED_OUTSIDE_48H_FREE_WINDOW: 'chưa gửi, ngoài 48 giờ của Zalo OA' };
export const deliveryText = d => DELIVERY[d.delivery_status] || 'không rõ';
export function eventResult(e) {
  if (e.status === 'RESOLVED') return e.resolution_note === 'DEMO_RESET' ? 'Lần thử đã đặt lại' : e.resolution_note === 'IMPORTED' ? 'Đã đóng khi chuyển máy' : e.reason_tag === 'ASSISTED_SAFE' ? 'Đã an toàn' : { ANIMAL_FAN: 'Báo nhầm, do thú nuôi, quạt hoặc rèm', SITTING_PICKUP: 'Báo nhầm, do ngồi xuống hoặc nhặt đồ' }[e.reason_tag] || 'Báo nhầm';
  return { CONFIRMED_ALERT: 'Chưa ai nhận', ACKNOWLEDGED: 'Có người đang tới', ESCALATED: 'Chưa ai nhận, đã báo tiếp' }[e.status] || '';
}
export const EVENT_WHY = { TARGET_LOST_FALL: 'Di chuyển nhanh đột ngột rồi radar không còn thấy người đó.', LINK_LOST_SUSPECT: 'Vừa có dấu hiệu nghi té thì mất kết nối với radar.', RESTART_SUSPECT: 'Vừa có dấu hiệu nghi té thì máy chủ bị tắt.', FALL_OR_IMMOBILITY: 'Di chuyển nhanh đột ngột rồi nằm yên.' };
/** Những việc còn thiếu để hệ thống báo được thật. */
export function todo(state) {
  if (!state.hardwareMode) return [];
  const list = [], mine = state.rooms.filter(r => r.house_id === state.house?.id);
  if (!mine.some(r => r.monitored)) list.push({ text: 'Gắn radar vào phòng', go: 'devices' });
  if (!state.caregivers.length) list.push({ text: 'Thêm người nhận tin', go: 'people' });
  else if (!state.sendMode.bot.enabled) list.push({ text: 'Cài Zalo để gửi được tin', go: 'people' });
  else if (!state.caregivers.some(c => c.bot_linked)) list.push({ text: 'Nối Zalo cho ít nhất một người thân', go: 'people' });
  else if (!state.sendMode.live) list.push({ text: 'Bật gửi tin thật (đang tắt, tin chỉ hiện trên web)', go: 'people' });
  if (state.room && ![...state.zones, ...state.objects].some(z => (z.zone_role ?? z.zone_type) === 'REST_ZONE')) list.push({ text: 'Khai báo giường và ghế, để ngồi hay nằm xuống không bị báo nhầm', go: 'rooms' });
  return list;
}
