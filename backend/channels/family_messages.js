/**
 * Nội dung tin gửi người thân. Màn hình khóa chỉ hiện vài chữ đầu, nên dòng đầu phải đủ: chuyện gì, ai, ở đâu, lúc nào.
 * Không có tọa độ, không có mã sự cố, không có từ kỹ thuật. Luôn nói "nghi ngờ".
 */
const clock = ms => new Date(ms).toLocaleTimeString('vi-VN', { hour12: false, hour: '2-digit', minute: '2-digit' });
const person = elderly => String(elderly?.full_name || 'Người thân').replace(/\s*\(\d+ tuổi\)/, '');
const shortName = caregiver => String(caregiver?.full_name || 'Người thân').replace(/\s*\(.*\)$/, '');
const lower = text => { const s = String(text || ''); return s.charAt(0).toLocaleLowerCase('vi') + s.slice(1); };
const place = (room, event) => [room?.name, event.zone_name && event.zone_name !== room?.name ? (event.zone_type === 'WALK_ZONE' ? 'ở ' : 'gần ') + lower(event.zone_name) : ''].filter(Boolean).join(', ');
const minutes = ms => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? m + ' phút' : Math.floor(m / 60) + ' giờ' + (m % 60 ? ' ' + (m % 60) + ' phút' : ''); };

const REPLY_GUIDE = 'Trả lời bằng một số:\n1 = Tôi đang tới\n2 = Đã an toàn\n3 = Báo nhầm';
const WHY = {
  TARGET_LOST_FALL: 'Radar thấy di chuyển nhanh đột ngột rồi không còn thấy người đó nữa.',
  LINK_LOST_SUSPECT: 'Radar vừa thấy dấu hiệu nghi té thì MẤT TÍN HIỆU, nên không biết tình hình sau đó.',
  RESTART_SUSPECT: 'Radar vừa thấy dấu hiệu nghi té thì máy chủ BKnight bị tắt, nên không biết tình hình sau đó.'
};

function alertText({ elderly, room, event, escalation = false, previous = null, simulated = false, reminder = false, others = event.others_present || 0, guide = true, delayMs = 0 }) {
  return [
    simulated ? '[THỬ NGHIỆM, không phải sự cố thật]' : null,
    `⚠️ ${reminder ? 'NHẮC LẠI: ' : ''}NGHI NGỜ TÉ NGÃ: ${person(elderly)}, ${lower(place(room, event))}, lúc ${clock(event.fell_at || event.triggered_at)}.`,
    `Hãy gọi điện ngay${elderly?.phone ? ' (số ở nhà: ' + elderly.phone.replace(/^\+84/, '0') + ')' : ''}. Nếu không ai nghe máy, đến xem hoặc nhờ người gần nhất. Bị thương nặng hoặc gọi không tỉnh: gọi 115.`,
    '',
    (WHY[event.event_type] || 'Radar thấy di chuyển nhanh đột ngột rồi nằm yên.') + ' Đây là nghi ngờ, chưa chắc chắn.',
    others ? 'Trong phòng có thể đang có người khác.' : null,
    escalation ? `${previous ? shortName(previous) : 'Người nhận trước'} chưa phản hồi nên hệ thống báo tiếp cho bạn.` : null,
    delayMs > 180000 ? `Tin này tới trễ ${minutes(delayMs)} vì mất mạng.` : null,
    guide ? '\n' + REPLY_GUIDE : null
  ].filter(line => line !== null).join('\n');
}

const prefix = simulated => simulated ? '[THỬ NGHIỆM] ' : '';
const messages = {
  ackSelf: ({ others }) => `Đã ghi nhận: bạn đang tới.${others.length ? ` Hệ thống đã báo cho ${others.map(shortName).join(', ')}.` : ''}\n\nKhi tới nơi, trả lời:\n2 = Đã an toàn\n3 = Báo nhầm`,
  ackOthers: ({ actor, elderly, simulated }) => `${prefix(simulated)}${shortName(actor)} đang tới chỗ ${lower(person(elderly))}. Bạn chưa cần làm gì thêm.`,
  safeSelf: () => 'Cảm ơn bạn. Đã ghi nhận mọi người an toàn, hệ thống tiếp tục theo dõi.',
  falseSelf: () => 'Đã ghi nhận là báo nhầm, hệ thống tiếp tục theo dõi. Cảm ơn bạn đã kiểm tra.',
  closedOthers: ({ actor, elderly, falseAlarm, simulated }) => `${prefix(simulated)}${falseAlarm ? 'Báo nhầm' : 'Đã an toàn'}: ${shortName(actor)} vừa xác nhận về ${lower(person(elderly))}.`,
  alreadyClosed: ({ actor, falseAlarm, atMs }) => `Cảnh báo đã đóng: ${actor ? shortName(actor) : 'một người khác'} xác nhận ${falseAlarm ? 'báo nhầm' : 'đã an toàn'} lúc ${clock(atMs)}. Hiện không có cảnh báo nào đang mở.`,
  stillOpen: ({ room, event }) => `\n\nCòn một cảnh báo khác ở ${lower(room?.name)}, lúc ${clock(event.fell_at || event.triggered_at)}. Trả lời 1, 2 hoặc 3 lần nữa cho cảnh báo đó.`,
  secondPerson: ({ elderly, room }) => `⚠️ Có thêm MỘT NGƯỜI nghi té ở ${lower(room?.name)} của ${lower(person(elderly))}. Hãy báo cho người đang tới.`,
  offline: ({ elderly, room, sinceMs }) => `📡 MẤT KẾT NỐI RADAR: ${lower(room?.name || 'phòng')} của ${lower(person(elderly))} không được theo dõi từ ${clock(sinceMs)}.\n\nTrước lúc mất kết nối chưa thấy dấu hiệu nghi té. Hãy gọi hỏi thăm và nhờ kiểm tra nguồn điện, Wi-Fi của thiết bị.`,
  offlineDuringAlert: ({ elderly, room, sinceMs }) => `📡 MẤT KẾT NỐI RADAR trong lúc đang có cảnh báo: ${lower(room?.name || 'phòng')} của ${lower(person(elderly))}, từ ${clock(sinceMs)}. Cảnh báo nghi ngờ té ngã vẫn còn hiệu lực.`,
  online: ({ room }) => `📡 Radar ở ${lower(room?.name || 'phòng')} đã hoạt động trở lại.`,
  hostSlept: ({ fromMs, toMs }) => `💻 Máy tính chạy BKnight đã ngủ từ ${clock(fromMs)} đến ${clock(toMs)}. Trong ${minutes(toMs - fromMs)} đó không ai được theo dõi. Hãy tắt chế độ ngủ của máy và gọi hỏi thăm.`,
  pauseLong: ({ room, sinceMs, untilMs }) => `⏸ Cảnh báo ở ${lower(room?.name)} đang tạm dừng từ ${clock(sinceMs)}, tự bật lại lúc ${clock(untilMs)}. Nếu đã xong việc, hãy mở web và bấm "Bật lại ngay".`,
  idle: ({ elderly, room, text }) => `Nhắc hỏi thăm, không phải cảnh báo té ngã: ${lower(person(elderly))} ở ${lower(room?.name)}. ${text}. Hãy gọi hỏi thăm.`,
  report: ({ elderly, lines, ok }) => `${ok ? '☀️ Đêm qua hệ thống hoạt động bình thường' : '☀️ Đêm qua có lúc hệ thống không theo dõi được'}, nhà ${lower(person(elderly))}.\n${lines.join('\n')}`,
  linked: ({ caregiver, elderly }) => `Xin chào ${lower(shortName(caregiver))}. Bạn đã được liên kết để nhận cảnh báo của ${lower(person(elderly))}.\n\nHãy bật thông báo cho cuộc trò chuyện này. Nhắn "trạng thái" để xem tình hình bất cứ lúc nào.`,
  help: () => 'Bạn có thể nhắn:\n"trạng thái" = xem tình hình lúc này\n"lịch sử" = các cảnh báo gần đây\n\nKhi có cảnh báo, trả lời 1 = đang tới, 2 = đã an toàn, 3 = báo nhầm.',
  notLinked: () => 'Đây là bot cảnh báo của BKnight. Để nhận tin, hãy nhắn mã 6 số mà người quản lý hệ thống đưa cho bạn.',
  test: () => 'BKnight: tin kiểm tra kết nối. Không có sự cố nào. Nếu bạn đọc được tin này thì kênh Zalo đã hoạt động.'
};
module.exports = { alertText, messages, clock, person, shortName, minutes, lower, place };
