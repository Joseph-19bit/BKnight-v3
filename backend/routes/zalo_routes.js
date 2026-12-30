const crypto = require('node:crypto');
const { verifyZaloSignature, buildZbsPayload, isWithin48hWindow } = require('../channels/zalo_adapter');
const { messages } = require('../channels/family_messages');
const { demoEnabled } = require('../config/auth');
const { setSecret } = require('../config/secrets');
const { AppError, v, optional } = require('./validate');

const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const OA_URL = 'https://openapi.zalo.me/v3.0/oa/message/cs';

module.exports = ({ repo, pipeline, chatbot, bot, family, dispatcher, changed, record, broadcast }) => {
  const caregiver = id => { const c = repo.db.prepare('SELECT * FROM caregivers WHERE id = ?').get(id); if (!c) throw new AppError(404, 'Không tìm thấy người thân này.'); return c; };
  const who = { caregiver_id: [v.id(), 'Người thân'] };

  async function sendTest(c) {
    if (bot?.enabled && c.zalo_bot_chat_id) { const r = await bot.send(c.zalo_bot_chat_id, messages.test()); return { ...r, retry: undefined }; }
    const free = process.env.ZALO_COST_MODE !== 'PAID_ALLOWED';
    if (free && !demoEnabled() && !isWithin48hWindow(c)) throw new AppError(400, `${c.full_name} chưa nối Zalo. Bấm "Nối Zalo" trước, rồi gửi thử.`);
    const text = 'BKnight: tin kiểm tra kết nối. Không phải cảnh báo.';
    const payload = free ? { endpoint: OA_URL, body: { recipient: { user_id: c.zalo_user_id }, message: { text } } } : buildZbsPayload(c, { full_name: 'KIỂM TRA' }, { name: 'Phòng thử' }, { id: 'TEST', zone_name: 'Vùng thử', last_x: 0, last_y: 0, triggered_at: Date.now() });
    const [r] = await dispatcher.notifyAll({ channel: free ? 'OA_CS' : 'ZBS_TEMPLATE', recipientId: c.zalo_user_id, recipientPhone: c.phone_e164, freeEligible: free && !demoEnabled() && isWithin48hWindow(c), text, zaloApiPayload: payload });
    return r || { ok: false };
  }

  function webhook({ req, body, raw }) {
    const secret = process.env.ZALO_OA_SECRET, appId = process.env.ZALO_APP_ID;
    if (!secret || !appId || !req.headers['x-zevent-signature'] || (body.app_id && String(body.app_id) !== appId) ||
        !verifyZaloSignature({ appId: body.app_id || appId, data: raw, timeStamp: body.timestamp || '', oaSecretKey: secret, signatureHeader: req.headers['x-zevent-signature'] })) throw new AppError(401, 'Chữ ký không hợp lệ.');
    const text = String(body.message?.text || body.text || ''), uid = String(body.sender?.id || ''), id = body.message?.msg_id || body.event_id;
    const pairing = /^#link\s+([a-f0-9]{32})$/i.exec(text.trim());
    if (pairing && body.event_name === 'user_send_text' && id && uid && !demoEnabled()) {
      const code = repo.db.prepare('SELECT * FROM zalo_pairing_codes WHERE code_hash = ? AND expires_at > ?').get(sha(pairing[1].toLowerCase()), Date.now());
      if (!code || repo.db.prepare('SELECT 1 FROM caregivers WHERE zalo_user_id = ? AND id <> ?').get(uid, code.caregiver_id)) throw new AppError(400, 'Mã liên kết không hợp lệ hoặc tài khoản đã liên kết.');
      repo.db.prepare('DELETE FROM zalo_pairing_codes WHERE code_hash = ?').run(code.code_hash);
      repo.db.prepare('UPDATE caregivers SET zalo_user_id = ?, last_zalo_interaction_at = ? WHERE id = ?').run(uid, Date.now(), code.caregiver_id);
      changed(); return { linked: true };
    }
    if (!['user_send_text', 'user_click_chatbot'].includes(body.event_name) || !id || !text || !repo.db.prepare('SELECT 1 FROM caregivers WHERE zalo_user_id = ?').get(uid)) throw new AppError(400, 'Sự kiện hoặc người gửi không hợp lệ.');
    if (!repo.db.prepare('INSERT OR IGNORE INTO webhook_events (id, received_at) VALUES (?, ?)').run(String(id), Date.now()).changes) return { duplicate: true };
    repo.updateCaregiverInteraction(uid, Date.now());
    const result = chatbot.handleUserInput({ zaloUserId: uid, text, simulated: false });
    if (!result.ok) throw new AppError(400, result.error);
    const msg = result.message, message = { text: msg.text };
    if (msg.buttons?.length) message.attachment = { type: 'template', payload: { buttons: msg.buttons } };
    const mark = status => repo.db.prepare('UPDATE chat_messages SET channel_type = ? WHERE id = ?').run(status, msg.id);
    dispatcher.notifyAll({ channel: 'OA_CS', recipientId: uid, freeEligible: true, text: msg.text, zaloApiPayload: { endpoint: OA_URL, body: { recipient: { user_id: uid }, message } } })
      .then(([sent]) => mark(!sent?.ok ? 'OA_REPLY_FAILED' : sent.mode === 'SIMULATED' ? 'SIMULATED_OA_REPLY' : 'OA_REPLY_ACCEPTED')).catch(() => mark('OA_REPLY_FAILED'));
    return result;
  }

  return [
    { method: 'GET', path: '/api/zalo/status', role: 'ADMIN', about: 'Tình trạng kênh Zalo', handler: () => ({ ...dispatcher.getStatuses()[0], bot: bot?.status() || { enabled: false }, tokenFromEnv: Boolean(process.env.ZALO_BOT_TOKEN), botDemo: process.env.ZALO_BOT_DEMO === 'true', demo: demoEnabled(), radarLiveEnabled: family.liveAlerts, queue: repo.outboxSummary() }) },
    { method: 'POST', path: '/api/zalo-bot/token', role: 'ADMIN', about: 'Nhập token Zalo Bot, cất trên máy, không bao giờ gửi ngược ra', body: { token: [v.text(300, { min: 0 }), 'Token'] }, handler: async ({ body, me }) => {
      if (process.env.ZALO_BOT_TOKEN) throw new AppError(400, 'Token đang được đặt trong tệp .env. Hãy sửa ở đó, hoặc xóa dòng ZALO_BOT_TOKEN rồi mở lại BKnight.');
      if (body.token) { const { ZaloBot } = require('../channels/zalo_bot'), probe = new ZaloBot({ repo, token: body.token, apiBase: bot.api, fetchImpl: bot.fetch }); try { await probe.call('getMe'); } catch (err) { throw new AppError(400, err.message); } }
      setSecret('zaloBotToken', body.token); bot.setToken(body.token);
      record({ category: 'NOTIFIER', commandType: 'BOT_TOKEN', actor: me.name, summary: body.token ? 'Đã cài token Zalo Bot' : 'Đã gỡ token Zalo Bot' }); changed(); return { bot: bot.status() };
    } },
    { method: 'POST', path: '/api/zalo/live', role: 'ADMIN', about: 'Bật hoặc tắt gửi tin thật từ radar', body: { on: [v.bool(), 'Bật'] }, handler: ({ body, me }) => { repo.setSetting('live_alerts', String(body.on)); record({ category: 'NOTIFIER', commandType: 'LIVE_ALERTS', actor: me.name, summary: body.on ? 'Bật gửi tin thật' : 'Tắt gửi tin thật', status: 'WARN' }); changed(); return {}; } },
    { method: 'POST', path: '/api/zalo/test', role: 'ADMIN', about: 'Gửi tin kiểm tra', body: { ...who, confirm: [v.bool(), 'Xác nhận'] }, handler: async ({ body }) => {
      const c = caregiver(body.caregiver_id); if (!body.confirm) throw new AppError(400, 'Cần xác nhận trước khi gửi.');
      const r = await sendTest(c); record({ category: 'NOTIFIER', commandType: 'ZALO_TEST', summary: `Gửi thử tới ${c.full_name}: ${r.ok ? 'Zalo đã nhận' : r.error || 'lỗi'}`, status: r.ok ? 'SUCCESS' : 'ERROR' });
      if (!r.ok) throw new AppError(502, r.error || 'Gửi thử không thành công.'); return { mode: r.mode };
    } },
    { method: 'POST', path: '/api/zalo-bot/link', role: 'ADMIN', about: 'Tạo mã 6 số để nối Zalo', body: who, handler: ({ body }) => { const c = caregiver(body.caregiver_id); if (!bot?.enabled) throw new AppError(400, 'Chưa cài Zalo Bot. Hãy nhập token trước.'); return { ...bot.createLinkCode(c.id), bot_name: bot.name }; } },
    { method: 'POST', path: '/api/zalo-bot/unlink', role: 'ADMIN', about: 'Bỏ nối Zalo', body: who, handler: ({ body }) => { bot.unlink(caregiver(body.caregiver_id).id); changed(); return {}; } },
    { method: 'POST', path: '/api/zalo/pair', role: 'ADMIN', about: 'Mã liên kết Zalo OA (nâng cao)', body: who, handler: ({ body }) => {
      if (demoEnabled()) throw new AppError(400, 'Chế độ mô phỏng không liên kết Zalo thật.');
      const c = caregiver(body.caregiver_id), code = crypto.randomBytes(16).toString('hex'), expires = Date.now() + 900000;
      repo.db.prepare('DELETE FROM zalo_pairing_codes WHERE caregiver_id = ? OR expires_at < ?').run(c.id, Date.now()); repo.db.prepare('INSERT INTO zalo_pairing_codes VALUES (?, ?, ?)').run(sha(code), c.id, expires); return { code, expires };
    } },
    { method: 'POST', path: '/api/chatbot/webhook', role: 'PUBLIC', noCsrf: true, about: 'Zalo OA gọi vào, bắt buộc có chữ ký', handler: webhook },
    { method: 'POST', path: '/api/notifier/send', role: 'ADMIN', about: 'Gửi một câu tự soạn qua OA', body: { text: [optional(v.text(1000)), 'Nội dung'] }, handler: async ({ body }) => {
      const ctx = repo.getRoomContext(pipeline.activeRoomId), to = ctx?.caregivers[0]; if (!to) throw new AppError(400, 'Chưa có người thân nào.');
      const text = body.text || 'Tin kiểm tra từ BKnight', [r] = await dispatcher.notifyAll({ channel: 'OA_CS', recipientId: to.zalo_user_id, recipientPhone: to.phone_e164, text, freeEligible: isWithin48hWindow(to), zaloApiPayload: { endpoint: OA_URL, body: { recipient: { user_id: to.zalo_user_id }, message: { text } } } });
      broadcast('chat', repo.addChatMessage({ senderRole: 'OA_BOT', recipientId: to.zalo_user_id || to.id, text, channelType: r?.mode === 'SIMULATED' ? 'SIMULATED_MANUAL' : 'OA_MANUAL' }));
      if (!r?.ok) throw new AppError(502, r?.error || 'Không gửi được.'); return { result: { mode: r.mode } };
    } }
  ];
};
