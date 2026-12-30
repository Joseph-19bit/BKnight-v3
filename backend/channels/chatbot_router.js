const { FamilyNotifier } = require('../services/family_notifier');
const { messages, person, clock, lower } = require('./family_messages');
const { demoEnabled } = require('../config/auth');
const { monoNow } = require('../config/clock');

const OPEN = ['CONFIRMED_ALERT', 'ESCALATED', 'ACKNOWLEDGED'];
const plainText = text => text.toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[.!?]+$/, '').trim();

/** Xử lý mọi câu trả lời của người thân: từ Zalo Bot, từ nút trên Zalo OA, và từ nút trên web. */
class ChatbotRouter {
  constructor({ repo, fsm = null, fsmFor = null, escalationService, dispatcher, family, getLiveState, broadcast }) {
    Object.assign(this, { repo, escalationService, dispatcher, getLiveState, broadcast });
    this.fsmFor = fsmFor || (() => fsm);
    this.family = family || new FamilyNotifier({ repo, dispatcher, broadcast });
  }

  findCaregiver({ caregiverId, zaloUserId, elderlyId = null }) {
    const rows = caregiverId ? this.repo.db.prepare('SELECT * FROM caregivers WHERE id = ?').all(caregiverId)
      : zaloUserId ? this.repo.db.prepare('SELECT * FROM caregivers WHERE zalo_user_id = ?').all(zaloUserId) : [];
    return rows.find(c => c.elderly_id === elderlyId) || rows[0] || null;
  }

  /** Một tin nhắn hoặc một lần bấm nút. who: {caregiverId} hoặc {zaloUserId}. */
  handleUserInput({ zaloUserId = null, caregiverId = null, text, nowMs = Date.now(), simulated = true }) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return { ok: false, error: 'Tin nhắn trống' };
    const [command, eventId] = trimmed.split(':'), named = trimmed.startsWith('#') && eventId ? this.repo.getEventById(eventId) : null;
    const eventRoom = named && this.repo.getRoomContext(named.room_id), active = this.getLiveState();
    const caregiver = this.findCaregiver({ caregiverId, zaloUserId, elderlyId: eventRoom?.elderly?.id || active?.elderly?.id });
    if (!caregiver) return { ok: false, error: 'Người dùng chưa được cấp quyền' };
    const session = { caregiver, uid: caregiver.zalo_user_id || caregiver.id, simulated, nowMs };

    this.broadcast('chat', this.repo.addChatMessage({ senderRole: 'USER', recipientId: 'OA', text: trimmed, channelType: simulated ? 'SIMULATED_USER' : 'ZALO_USER', createdAt: nowMs }));
    this.broadcast('log', this.repo.addCommandLog({ roomId: named?.room_id || active?.room?.id || null, category: 'CHAT_CMD', commandType: trimmed.startsWith('#') ? command : trimmed.split(/\s+/)[0], actor: caregiver.full_name, summary: `${caregiver.full_name} trả lời: ${{ '#ack_coming': 'đang tới', '#resolved': 'đã an toàn', '#false_alarm': 'báo nhầm' }[command] || trimmed.slice(0, 80)}` }));
    if (!trimmed.startsWith('#')) return this.handleCommand(trimmed, session);
    const event = named || this.openEventsFor(caregiver)[0] || null;
    return this.handleChoice(command, event, session);
  }

  /** Cảnh báo đang mở của người mà người thân này chăm. Cái chưa ai nhận đứng trước, rồi tới cái mới hơn. */
  openEventsFor(caregiver) {
    return this.repo.listOpenEvents().filter(e => this.repo.getRoomContext(e.room_id)?.elderly?.id === caregiver.elderly_id)
      .sort((a, b) => (a.status === 'ACKNOWLEDGED') - (b.status === 'ACKNOWLEDGED') || b.triggered_at - a.triggered_at);
  }

  handleChoice(action, event, session) {
    const { caregiver, nowMs } = session, ctx = event && this.repo.getRoomContext(event.room_id), mine = ctx?.caregivers.some(c => c.id === caregiver.id);
    if (!event || !mine || !OPEN.includes(event.status)) return this.reply(session, this.closedText(event && mine ? event : null, caregiver, nowMs), { state: 'CLOSED' });
    if (action === '#ack_coming') return this.acknowledge(event, ctx, session);
    if (action === '#resolved' || action === '#false_alarm') return this.close(event, ctx, session, action === '#false_alarm');
    if (action === '#call_115') return this.reply(session, 'Hệ thống không tự gọi được 115. Hãy bấm số 115 trên điện thoại của bạn ngay.', { event });
    return { ok: false, error: 'Không hiểu thao tác này' };
  }
  /** Trả lời muộn: nói rõ ai đã xử lý thay vì chỉ "không có cảnh báo". */
  closedText(event, caregiver, nowMs) {
    const last = event?.status === 'RESOLVED' ? event : this.repo.lastClosedEvent(caregiver.elderly_id, nowMs - 3600000);
    if (!last || last.resolution_note === 'DEMO_RESET' || last.closed_by === caregiver.id) return 'Hiện không có cảnh báo nào đang mở.';
    return messages.alreadyClosed({ actor: this.repo.getCaregivers(caregiver.elderly_id).find(c => c.id === last.closed_by), falseAlarm: last.reason_tag !== 'ASSISTED_SAFE', atMs: last.resolved_at });
  }

  acknowledge(event, ctx, session) {
    const { caregiver, nowMs } = session;
    if (event.status === 'ACKNOWLEDGED') {
      const who = ctx.caregivers.find(c => c.id === event.responder_id);
      return this.reply(session, who?.id === caregiver.id ? 'Đã ghi nhận bạn đang tới. Khi xong, trả lời 2 = Đã an toàn hoặc 3 = Báo nhầm.' : `${who?.full_name || 'Một người thân khác'} đang tới rồi. Cảm ơn bạn.`, { event });
    }
    const configured = Number(process.env.ARRIVAL_DEADLINE_MS), sla = this.escalationService.getSla?.() || {};
    const deadline = nowMs + (configured >= 1000 ? configured : sla.arrivalMs || (demoEnabled() ? 15000 : 300000));
    this.repo.transaction(() => {
      this.repo.updateEventStatus(event.id, 'ACKNOWLEDGED', { ackAt: nowMs });
      this.repo.db.prepare("UPDATE alert_deliveries SET delivery_status = 'ACKNOWLEDGED', user_action = 'ack_coming', ack_at = ? WHERE event_id = ? AND caregiver_id = ? AND delivery_status IN ('SIMULATED_SENT', 'PROVIDER_ACCEPTED', 'PENDING', 'PREVIEW_ONLY', 'NOT_LINKED')").run(nowMs, event.id, caregiver.id);
      this.repo.db.prepare('UPDATE fall_events SET responder_id = ?, arrival_deadline = ? WHERE id = ?').run(caregiver.id, deadline, event.id);
      this.escalationService.cancelEscalation(event.id);
    });
    this.fsmFor(event.room_id)?.markAcknowledged(event.id, monoNow());
    this.broadcast('state', this.getLiveState());
    const others = this.family.othersAlerted(event, ctx, caregiver.id), simulated = event.source !== 'RADAR';
    if (others.length) void this.family.sendInfo({ caregivers: others, event, simulated, nowMs, text: messages.ackOthers({ actor: caregiver, elderly: ctx.elderly, simulated }) });
    return this.reply(session, messages.ackSelf({ others }) + this.moreOpen(event, caregiver), { event, buttons: [['Đã an toàn', '#resolved'], ['Báo nhầm', '#false_alarm']] });
  }

  close(event, ctx, session, falseAlarm) {
    const { caregiver, nowMs } = session, tag = falseAlarm ? 'FALSE_ALARM' : 'ASSISTED_SAFE';
    this.repo.transaction(() => {
      this.repo.db.prepare('UPDATE fall_events SET reason_tag = ?, closed_by = ? WHERE id = ?').run(tag, caregiver.id, event.id);
      this.repo.updateEventStatus(event.id, 'RESOLVED', { ackAt: event.ack_at || nowMs, resolvedAt: nowMs, resolutionNote: tag });
      this.escalationService.cancelEscalation(event.id);
    });
    const left = this.repo.getActiveEvent(event.room_id), fsm = this.fsmFor(event.room_id);
    if (!left) fsm?.markResolved(monoNow(), falseAlarm ? 'Người thân xác nhận báo nhầm' : 'Người thân xác nhận đã an toàn');
    const others = this.family.othersAlerted(event, ctx, caregiver.id), simulated = event.source !== 'RADAR';
    if (others.length) void this.family.sendInfo({ caregivers: others, event, simulated, nowMs, text: messages.closedOthers({ actor: caregiver, elderly: ctx.elderly, falseAlarm, simulated }) });
    this.broadcast('state', this.getLiveState());
    return this.reply(session, (falseAlarm ? messages.falseSelf() : messages.safeSelf()) + this.moreOpen(event, caregiver), { event });
  }
  moreOpen(event, caregiver) {
    const other = this.openEventsFor(caregiver).find(e => e.id !== event.id && e.status !== 'ACKNOWLEDGED');
    return other ? messages.stillOpen({ room: this.repo.getRoomContext(other.room_id).room, event: other }) : '';
  }

  /** Tin đến từ Zalo Bot: người thân chỉ cần trả lời 1, 2, 3 hoặc hỏi "trạng thái". Trả về câu trả lời. */
  handleBotMessage({ caregivers, text, sentAt, nowMs = Date.now() }) {
    const open = caregivers.map(c => ({ caregiver: c, events: this.openEventsFor(c) })), pick = open.find(o => o.events.length) || open[0];
    const { caregiver, events: [event] } = pick, plain = plainText(text);
    const choice = /^1$|^(toi )?dang (toi|den)/.test(plain) ? '#ack_coming' : /^2$|^(da )?an toan$/.test(plain) ? '#resolved' : /^3$|^bao nham$/.test(plain) ? '#false_alarm' : null;
    const run = t => this.handleUserInput({ caregiverId: caregiver.id, text: t, nowMs, simulated: false }).message?.text;
    if (choice) {
      if (!event) return this.closedText(null, caregiver, nowMs);
      // Tin trả lời gửi TRƯỚC khi cảnh báo này xuất hiện (máy vừa bật lại) thì không được tính cho nó.
      if (sentAt && sentAt < event.triggered_at - 5000) return 'Tin này gửi trước cảnh báo mới nhất nên chưa được tính. Hãy trả lời lại 1, 2 hoặc 3.';
      return run(choice + ':' + event.id);
    }
    if (/^\/?(trang thai|trangthai|tinh hinh|status)$/.test(plain)) return run('/trangthai');
    if (/^\/?(lich su|lichsu)$/.test(plain)) return run('/lichsu');
    return event ? 'Đang có cảnh báo. Trả lời 1 = Tôi đang tới, 2 = Đã an toàn, 3 = Báo nhầm.' : messages.help();
  }

  /** Lời mô tả tình hình bằng tiếng thường, không có tọa độ hay tên trạng thái kỹ thuật. */
  statusText(roomId, nowMs) {
    const live = this.getLiveState(undefined, roomId), room = this.repo.getRoomContext(roomId), at = clock(nowMs), who = person(room.elderly);
    if (live.hardwareMode && !room.device?.provisioned) return `${room.room.name}: chưa gắn radar.`;
    if (room.device?.status !== 'ONLINE') return `Lúc ${at}: radar ở ${lower(room.room.name)} đang mất kết nối, chưa biết tình hình của ${who}. Hãy gọi hỏi thăm.`;
    if (room.device.maintenance_until > nowMs) return `Lúc ${at}: cảnh báo ở ${lower(room.room.name)} đang tạm dừng, tự bật lại lúc ${clock(room.device.maintenance_until)}.`;
    const event = this.repo.getActiveEvent(roomId);
    if (event) return `Lúc ${at}: đang có cảnh báo nghi ngờ té ngã tại ${lower(room.room.name)}, ${event.status === 'ACKNOWLEDGED' ? (room.caregivers.find(c => c.id === event.responder_id)?.full_name || 'người thân') + ' đang tới' : 'chưa ai nhận'}.`;
    const n = live.fsm?.peopleCount || 0;
    return `Lúc ${at}: không có cảnh báo tại ${lower(room.room.name)}. ${n > 1 ? `Radar thấy ${n} người.` : live.latestPoint ? `Radar thấy có người ở ${lower(live.currentZone?.name || 'trong phòng')}.` : 'Radar chưa thấy chuyển động (có thể phòng trống hoặc đang nằm yên).'}`;
  }

  handleCommand(text, session) {
    const { caregiver, nowMs } = session, command = text.toLowerCase();
    const rooms = this.repo.db.prepare('SELECT r.id, r.name, d.device_id FROM rooms r LEFT JOIN devices d ON d.room_id = r.id WHERE r.elderly_id = ? ORDER BY r.id').all(caregiver.elderly_id);
    const live = this.getLiveState(), main = rooms.find(r => r.id === live?.room?.id) || rooms[0];
    if (!main) return this.reply(session, 'Chưa có phòng nào được cài đặt.');
    if (command.startsWith('/trangthai')) {
      const shown = live?.hardwareMode ? rooms.filter(r => this.repo.getDevice(r.device_id)?.provisioned) : [main];
      return this.reply(session, (shown.length ? shown : [main]).map(r => this.statusText(r.id, nowMs)).join('\n'));
    }
    if (command.startsWith('/lichsu')) {
      const events = this.repo.listEvents({ roomIds: rooms.map(r => r.id), limit: 5 }), result = e => e.status !== 'RESOLVED' ? 'đang mở' : e.reason_tag === 'ASSISTED_SAFE' ? 'đã an toàn' : e.resolution_note === 'DEMO_RESET' ? 'thử nghiệm' : 'báo nhầm';
      return this.reply(session, events.length ? 'Cảnh báo gần đây:\n' + events.map(e => `• ${new Date(e.triggered_at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}, ${lower(rooms.find(r => r.id === e.room_id)?.name)}, ${lower(e.zone_name)}: ${result(e)}`).join('\n') : 'Chưa có cảnh báo nào.');
    }
    if (command.startsWith('/tamdung')) {
      const minutes = Number(command.match(/\d+/)?.[0] || 30);
      if (minutes < 1 || minutes > 120) return { ok: false, error: 'Thời gian tạm dừng phải từ 1 đến 120 phút' };
      this.repo.setPause(main.device_id, nowMs + minutes * 60000, nowMs); this.onRoomChanged?.();
      this.broadcast('state', this.getLiveState());
      return this.reply(session, `Đã tạm dừng cảnh báo ở ${lower(main.name)} trong ${minutes} phút. Hệ thống sẽ tự bật lại.`);
    }
    if (command.startsWith('/batlai')) {
      this.repo.setPause(main.device_id, null, nowMs); this.onRoomChanged?.();
      this.broadcast('state', this.getLiveState());
      return this.reply(session, `Đã bật lại cảnh báo ở ${lower(main.name)}.`);
    }
    return this.reply(session, messages.help());
  }

  reply({ uid, simulated, nowMs }, text, { event = null, buttons = null, state = null } = {}) {
    const message = this.repo.addChatMessage({ senderRole: 'OA_BOT', recipientId: uid, text, channelType: simulated ? 'SIMULATED_OA_REPLY' : 'OA_REPLY_PENDING', eventId: event?.id || null, createdAt: nowMs,
      buttons: buttons?.map(([title, payload]) => ({ title, type: 'oa.query.show', payload: payload + ':' + event.id })) || null });
    this.broadcast('chat', message);
    return { ok: true, message, ...(state ? { state } : {}) };
  }
}

module.exports = { ChatbotRouter };
