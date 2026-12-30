const { randomUUID } = require('node:crypto');
const { buildAlertDispatch, isWithin48hWindow } = require('../channels/zalo_adapter');
const { alertText } = require('../channels/family_messages');
const { demoEnabled } = require('../config/auth');
const { alertOrder } = require('./duty');
const { OutboxWorker } = require('./outbox_worker');
const log = require('./logger');

const PREFIX = { BOT: 'BOT_', OA: 'OA_', PREVIEW: 'PREVIEW_', SIMULATED: 'SIMULATED_' };

/**
 * Nơi duy nhất quyết định một tin gửi người thân đi đường nào:
 *   Zalo Bot (nếu đã liên kết) → Zalo OA/ZBS (nếu đã cấu hình) → chỉ hiện trên màn hình.
 * Luôn ghi đúng sự thật: SIMULATED_SENT khi mô phỏng, PREVIEW_ONLY khi radar thật nhưng chưa bật gửi,
 * NOT_LINKED khi đã bật gửi mà người này chưa nối Zalo.
 */
class FamilyNotifier {
  constructor({ repo, dispatcher = null, bot = null, broadcast = () => {} }) {
    Object.assign(this, { repo, dispatcher, bot, broadcast });
    this.outbox = new OutboxWorker({ repo, bot, dispatcher, onResult: (...args) => this.recordResult(...args) });
    this.onUndeliverable = () => {};
  }

  /** Đã bật gửi tin thật từ radar chưa? Cài trên web được ưu tiên, chưa cài thì theo RADAR_LIVE_ALERTS. Mặc định là chưa. */
  get liveAlerts() { return (this.repo.getSetting('live_alerts') ?? process.env.RADAR_LIVE_ALERTS) === 'true'; }

  route(caregiver, simulated) {
    const bot = Boolean(this.bot?.enabled && caregiver?.zalo_bot_chat_id);
    if (simulated) return bot && process.env.ZALO_BOT_DEMO === 'true' ? 'BOT' : 'SIMULATED';
    if (!this.liveAlerts) return 'PREVIEW';
    if (bot) return 'BOT';
    const s = this.dispatcher?.getStatuses()[0];
    return !demoEnabled() && s && (process.env.ZALO_COST_MODE === 'PAID_ALLOWED' ? s.zbsConfigured : s.hasOaToken) ? 'OA' : 'PREVIEW';
  }

  reachable(caregiver, simulated = false) { return this.route(caregiver, simulated) !== 'PREVIEW'; }
  /** Thứ tự báo tin: theo ca trực, nhưng người nhận được tin luôn đứng trước người chưa nối Zalo, để không mất phút nào chờ một người chẳng nhận được gì. */
  callOrder(caregivers, nowMs = Date.now(), simulated = false) {
    const order = alertOrder(caregivers, nowMs); if (simulated || !this.liveAlerts) return order;
    return [...order.filter(c => this.reachable(c)), ...order.filter(c => !this.reachable(c))];
  }

  chat({ caregiver, text, buttons, snapshotSvg, route, event, nowMs, kind }) {
    const msg = this.repo.addChatMessage({ senderRole: 'OA_BOT', recipientId: caregiver.zalo_user_id || caregiver.id, text, buttons, snapshotSvg, channelType: PREFIX[route] + kind, eventId: event?.id, createdAt: nowMs });
    this.broadcast('chat', { ...msg, recipient_name: caregiver.full_name });
    return msg;
  }

  /** round: lần nhắc lại thứ mấy, để tin nhắc không bị coi là tin trùng. */
  sendAlert({ ctx, caregiver, event, escalation = false, reminder = false, round = 0, previous = null, simulated = false, others = event.others_present || 0, snapshotSvg = event.snapshot_svg, nowMs = Date.now() }) {
    const route = this.route(caregiver, simulated);
    const oa = buildAlertDispatch({ caregiver, elderly: ctx.elderly, room: ctx.room, event, snapshotSvg, isEscalation: escalation, nowMs });
    const text = alertText({ elderly: ctx.elderly, room: ctx.room, event, escalation, previous, reminder, others, simulated: simulated || event.source === 'SIMULATED' });
    const channel = route === 'BOT' ? 'ZALO_BOT' : route === 'OA' ? oa.channel : 'OA_CS';
    const deliveryId = this.repo.recordDelivery({ eventId: event.id, caregiverId: caregiver.id, channel, messageText: text, sentAt: nowMs,
      deliveryStatus: route === 'SIMULATED' ? 'SIMULATED_SENT' : route === 'PREVIEW' ? (this.liveAlerts ? 'NOT_LINKED' : 'PREVIEW_ONLY') : 'PENDING' });
    this.chat({ caregiver, text, buttons: oa.buttons, snapshotSvg, route, event, nowMs, kind: escalation ? 'BACKUP' : 'ALERT' });
    if (route === 'SIMULATED' || route === 'PREVIEW') return Promise.resolve({ ok: route === 'SIMULATED', mode: route });
    return this.outbox.add({ dedupeKey: `${event.id}:${caregiver.id}:${reminder ? 'remind-' + round : 'alert'}`, eventId: event.id, deliveryId, caregiverId: caregiver.id, kind: 'ALERT',
      ...(route === 'BOT' ? { channel: 'BOT', payload: { chatId: caregiver.zalo_bot_chat_id, text } } : { channel: 'OA', payload: { notification: { channel: oa.channel, recipientId: caregiver.zalo_user_id, recipientPhone: caregiver.phone_e164, freeEligible: oa.within48h, text: oa.text, zaloApiPayload: oa.zaloApiPayload } } }) });
  }

  /** Ghi kết quả gửi vào lịch sử. Người thân trả lời nhanh hơn Zalo báo về thì giữ trạng thái đã trả lời, không ghi đè. */
  recordResult(row, result, willRetry) {
    if (row.kind !== 'ALERT') { if (!result.ok && !willRetry) log.warn('Không gửi được tin thông báo:', result.error); return; }
    const event = row.event_id && this.repo.getEventById(row.event_id), caregiver = this.repo.db.prepare('SELECT * FROM caregivers WHERE id = ?').get(row.caregiver_id), name = caregiver?.full_name || 'người thân';
    if (!willRetry && row.delivery_id && this.repo.db.prepare('SELECT delivery_status AS s FROM alert_deliveries WHERE id = ?').get(row.delivery_id)?.s === 'PENDING') this.repo.finishDelivery(row.delivery_id, result);
    if (result.ok || row.attempts === 1 || !willRetry) {
      this.broadcast('log', this.repo.addCommandLog({ roomId: event?.room_id, category: 'NOTIFIER', commandType: 'SEND_' + row.channel, actor: 'BKnight', status: result.ok ? 'SUCCESS' : 'ERROR',
        summary: result.ok ? `Zalo đã nhận tin gửi ${name}` : `Chưa gửi được cho ${name}: ${result.error || 'lỗi không rõ'}${willRetry ? ' Đang tự gửi lại.' : ''}` }));
    }
    if (!result.ok && event && (row.attempts >= 3 || !willRetry)) this.onUndeliverable(event, caregiver);
    this.onChange?.();
  }

  /** Tin báo thêm (không phải cảnh báo): ai đang tới, đã đóng, mất kết nối. */
  sendInfo({ caregivers, text, event = null, simulated = false, nowMs = Date.now(), kind = 'INFO', urgent = false, dedupe = null }) {
    return Promise.all(caregivers.map(caregiver => {
      const route = this.route(caregiver, simulated);
      this.chat({ caregiver, text, route, event, nowMs, kind });
      if (route !== 'BOT' && route !== 'OA') return { ok: false, mode: route };
      return this.outbox.add({ dedupeKey: `${dedupe || randomUUID()}:${caregiver.id}`, eventId: event?.id, caregiverId: caregiver.id, kind: urgent ? 'ALERT' : 'INFO', channel: route,
        payload: route === 'BOT' ? { chatId: caregiver.zalo_bot_chat_id, text } : { notification: { channel: 'OA_CS', recipientId: caregiver.zalo_user_id, recipientPhone: caregiver.phone_e164, text, freeEligible: isWithin48hWindow(caregiver, nowMs),
          zaloApiPayload: { endpoint: 'https://openapi.zalo.me/v3.0/oa/message/cs', body: { recipient: { user_id: caregiver.zalo_user_id || '' }, message: { text } } } } } });
    })).catch(err => { log.error('Gửi tin thông báo:', err.message); return []; });
  }

  /** Đường cuối cùng: ổ đĩa không ghi được gì. Gửi thẳng cho mọi người, không qua hàng đợi, thử vài lần. */
  async sendWithoutStorage(ctx, fields) {
    const event = { id: 'khong-luu', event_type: fields.eventType, triggered_at: fields.triggeredAt, fell_at: fields.fellAt, zone_name: fields.zoneName, zone_type: fields.zoneType, source: fields.source };
    log.error('Không lưu được cảnh báo vào ổ đĩa, đang gửi thẳng cho mọi người thân.');
    this.broadcast('storage-alert', { room: ctx.room.name, zone: fields.zoneName, atMs: fields.triggeredAt });
    const text = alertText({ elderly: ctx.elderly, room: ctx.room, event, simulated: fields.source === 'SIMULATED', guide: false }) + '\n\nHệ thống đang lỗi ổ đĩa nên không nhận được trả lời. Hãy gọi cho nhau.';
    return Promise.all(ctx.caregivers.filter(c => this.route(c, fields.source === 'SIMULATED') === 'BOT').map(c => this.bot.send(c.zalo_bot_chat_id, text)));
  }

  /** Những người đã nhận tin về sự cố này, trừ người vừa thao tác. */
  othersAlerted(event, ctx, actorId) {
    const ids = new Set(this.repo.listDeliveriesForEvent(event.id).map(d => d.caregiver_id));
    return ctx.caregivers.filter(c => c.id !== actorId && ids.has(c.id));
  }
}
module.exports = { FamilyNotifier };
