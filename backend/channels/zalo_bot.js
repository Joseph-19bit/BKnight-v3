const crypto = require('node:crypto');
const { messages } = require('./family_messages');
const { getSecret } = require('../config/secrets');
const log = require('../services/logger');

const API = 'https://bot-api.zaloplatforms.com';
const LINK_MS = 15 * 60 * 1000;
const hashCode = code => crypto.createHash('sha256').update('bot:' + code).digest('hex');

/**
 * Kênh Zalo Bot (tài khoản cá nhân, không cần OA hay webhook).
 * Máy tính tự hỏi Zalo xem có tin mới không (long polling) nên chạy được sau Wi-Fi gia đình.
 */
class ZaloBot {
  constructor({ repo, token = process.env.ZALO_BOT_TOKEN || getSecret('zaloBotToken'), fetchImpl = globalThis.fetch, apiBase = process.env.ZALO_BOT_API_BASE || API, onMessage } = {}) {
    this.repo = repo; this.token = String(token || '').trim(); this.fetch = fetchImpl; this.api = apiBase; this.onMessage = onMessage;
    this.stopped = true; this.name = null; this.lastError = null; this.lastPollAt = 0; this.attempts = new Map(); this.seen = new Set();
  }
  get enabled() { return Boolean(this.token); }
  status() { return { enabled: this.enabled, connected: this.enabled && !this.lastError && Date.now() - this.lastPollAt < 90000, name: this.name, error: this.lastError }; }

  async call(method, body = {}, timeoutMs = 10000) {
    const signal = this.abort ? AbortSignal.any([this.abort.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
    let res, json;
    try {
      res = await this.fetch(`${this.api}/bot${this.token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
      json = await res.json();
    } catch (err) {
      // Không để địa chỉ có token lọt vào nhật ký.
      const e = new Error(err.name === 'TimeoutError' ? 'Zalo không trả lời kịp' : 'Không kết nối được máy chủ Zalo'); e.network = true; e.timeout = err.name === 'TimeoutError'; throw e;
    }
    if (!json?.ok) {
      const code = json?.error_code || res.status;
      const e = new Error(code === 401 || code === 403 || code === 404 ? 'Zalo từ chối token của bot. Kiểm tra lại ZALO_BOT_TOKEN.' : `Zalo báo lỗi ${code}: ${String(json?.description || 'không rõ').slice(0, 120)}`);
      e.code = code; throw e;
    }
    return json.result;
  }

  /**
   * Gửi đúng một lần. retry cho hàng đợi biết có nên thử lại không: lỗi mạng, quá tải, giới hạn tốc độ và token sai
   * (có thể được sửa sau) thì nên; bị từ chối vì nội dung hay người nhận thì không.
   */
  async sendOnce(chatId, text) {
    if (!this.enabled) return { ok: false, mode: 'UNCONFIGURED', error: 'Chưa có token Zalo Bot', retry: true, retryAfterMs: 60000 };
    try { const r = await this.call('sendMessage', { chat_id: chatId, text: text.slice(0, 2000) }); return { ok: true, mode: 'LIVE', notifier: 'ZaloBot', messageId: r?.message_id }; }
    catch (err) {
      const tokenBad = [401, 403, 404].includes(err.code), retry = tokenBad || Boolean(err.network) || err.code >= 500 || err.code === 429;
      return { ok: false, mode: 'LIVE', notifier: 'ZaloBot', error: err.message, retry, ...(tokenBad ? { retryAfterMs: 60000 } : err.code === 429 ? { retryAfterMs: 15000 } : {}) };
    }
  }
  /** Gửi và chờ, thử lại tối đa 2 lần. Dùng cho tin trả lời và tin kiểm tra; cảnh báo thì đi qua hàng đợi. */
  async send(chatId, text) {
    for (let i = 0; ; i++) {
      const r = await this.sendOnce(chatId, text);
      if (r.ok || !r.retry || r.mode === 'UNCONFIGURED' || i >= 2) return r;
      await new Promise(done => setTimeout(done, this.retryMs ?? 1500 * (i + 1)));
    }
  }
  /** Đổi token khi đang chạy (nhập trên web). */
  setToken(token) { this.stop(); this.token = String(token || '').trim(); this.name = null; this.lastError = null; this.lastPollAt = 0; this.start(); }

  createLinkCode(caregiverId, nowMs = Date.now()) {
    const db = this.repo.db;
    db.prepare('DELETE FROM zalo_pairing_codes WHERE caregiver_id = ? OR expires_at < ?').run(caregiverId, nowMs);
    let code; do code = String(crypto.randomInt(0, 1e6)).padStart(6, '0'); while (db.prepare('SELECT 1 FROM zalo_pairing_codes WHERE code_hash = ?').get(hashCode(code)));
    db.prepare('INSERT INTO zalo_pairing_codes VALUES (?, ?, ?)').run(hashCode(code), caregiverId, nowMs + LINK_MS);
    return { code, expires: nowMs + LINK_MS };
  }
  unlink(caregiverId) { this.repo.db.prepare('UPDATE caregivers SET zalo_bot_chat_id = NULL WHERE id = ?').run(caregiverId); }
  caregiversOf(chatId) { return this.repo.db.prepare('SELECT * FROM caregivers WHERE zalo_bot_chat_id = ?').all(String(chatId)); }

  tryLink(chatId, text, nowMs) {
    const code = text.match(/^\D{0,20}(\d{6})\D{0,5}$/)?.[1];
    if (!code) return null;
    // Mã chỉ có 6 số nên giới hạn 5 lần thử sai mỗi 15 phút cho một tài khoản.
    const tries = (this.attempts.get(chatId) || []).filter(t => nowMs - t < LINK_MS);
    if (tries.length >= 5) return 'Bạn đã nhập sai nhiều lần. Hãy đợi 15 phút rồi thử lại.';
    const row = this.repo.db.prepare('SELECT * FROM zalo_pairing_codes WHERE code_hash = ? AND expires_at > ?').get(hashCode(code), nowMs);
    if (!row) { this.attempts.set(chatId, [...tries, nowMs]); return 'Mã không đúng hoặc đã hết hạn. Hãy xin người quản lý mã mới.'; }
    this.attempts.delete(chatId);
    this.repo.db.prepare('DELETE FROM zalo_pairing_codes WHERE code_hash = ?').run(row.code_hash);
    this.repo.db.prepare('UPDATE caregivers SET zalo_bot_chat_id = ? WHERE id = ?').run(chatId, row.caregiver_id);
    const caregiver = this.repo.db.prepare('SELECT * FROM caregivers WHERE id = ?').get(row.caregiver_id);
    const elderly = this.repo.db.prepare('SELECT * FROM elderly_profiles WHERE id = ?').get(caregiver.elderly_id);
    this.onLinked?.(caregiver);
    return messages.linked({ caregiver, elderly });
  }

  async handleUpdate(update, nowMs = Date.now()) {
    const m = update?.message;
    if (update?.event_name !== 'message.text.received' || !m?.chat?.id || m.from?.is_bot || m.chat.chat_type === 'GROUP') return;
    if (m.message_id && this.seen.has(m.message_id)) return;
    if (m.message_id) { this.seen.add(m.message_id); if (this.seen.size > 500) this.seen.delete(this.seen.values().next().value); }
    const chatId = String(m.chat.id), text = String(m.text || '').trim().slice(0, 500), linked = this.caregiversOf(chatId);
    const sentAt = Number(m.date) || nowMs;
    let reply = this.tryLink(chatId, text, nowMs);
    if (!reply) reply = linked.length ? await this.onMessage?.({ caregivers: linked, text, sentAt: sentAt < 1e12 ? sentAt * 1000 : sentAt, nowMs }) : messages.notLinked();
    if (reply) await this.send(chatId, reply);
  }

  start() {
    if (!this.enabled || !this.stopped) return;
    this.stopped = false; this.abort = new AbortController(); void this.loop(this.abort);
  }
  async loop(run) {
    let wait = 0;
    while (!this.stopped && this.abort === run) { // đổi token thì vòng cũ tự dừng
      if (wait) await new Promise(r => { this.sleep = setTimeout(r, wait); this.sleep.unref?.(); });
      if (this.stopped || this.abort !== run) return;
      try {
        if (!this.name) { const me = await this.call('getMe'); this.name = me?.account_name || me?.display_name || 'Zalo Bot'; log.info('Zalo Bot đã kết nối:', this.name); }
        const update = await this.call('getUpdates', { timeout: '25' }, 40000);
        this.lastPollAt = Date.now(); this.lastError = null; wait = 200;
        for (const u of Array.isArray(update) ? update : update ? [update] : []) await this.handleUpdate(u).catch(err => log.warn('Zalo Bot:', err.message));
      } catch (err) {
        if (this.stopped || this.abort !== run) return;
        // Hết giờ chờ mà không có tin mới là bình thường (Zalo có thể trả 408).
        if (this.name && (err.timeout || err.code === 408)) { this.lastPollAt = Date.now(); this.lastError = null; wait = 200; continue; }
        if (this.lastError !== err.message) log.warn('Zalo Bot:', err.message);
        this.lastError = err.message; wait = Math.min(30000, Math.max(2000, wait * 2));
      }
    }
  }
  stop() { this.stopped = true; clearTimeout(this.sleep); this.abort?.abort(); }
}
module.exports = { ZaloBot };
