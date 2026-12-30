const log = require('./logger');

const DELAYS = [1000, 3000, 8000, 20000, 60000]; // sau đó cứ mỗi phút một lần
const GIVE_UP_MS = { ALERT: 6 * 3600000, INFO: 30 * 60000 };

/**
 * Gửi tin từ hàng đợi trong cơ sở dữ liệu. Rớt mạng thì thử lại, tắt máy mở lại vẫn gửi tiếp.
 * Mỗi người nhận có một hàng riêng: một người bị lỗi không làm chậm người khác.
 */
class OutboxWorker {
  constructor({ repo, bot, dispatcher, onResult = () => {} }) { Object.assign(this, { repo, bot, dispatcher, onResult }); this.waiters = new Map(); this.busy = new Set(); this.stopped = false; }

  /** Đưa vào hàng rồi gửi ngay. Trả về lời hứa có kết quả của LẦN GỬI ĐẦU. */
  add(message) {
    const id = this.repo.enqueue(message);
    if (!id) return Promise.resolve({ ok: false, duplicate: true });
    const first = new Promise(resolve => this.waiters.set(id, resolve));
    this.kick();
    return first;
  }
  start() { this.repo.recoverMessages(); this.kick(); }
  stop() { this.stopped = true; clearTimeout(this.timer); for (const done of this.waiters.values()) done({ ok: false, error: 'Đang tắt' }); this.waiters.clear(); }

  kick() {
    if (this.stopped || this.kicked) return;
    this.kicked = true;
    queueMicrotask(() => { this.kicked = false; if (!this.stopped) this.run(); });
  }
  run(nowMs = Date.now()) {
    clearTimeout(this.timer);
    let rows = [];
    try { rows = this.repo.dueMessages(nowMs); } catch (err) { log.error('Hàng đợi tin:', err.message); }
    for (const row of rows) {
      const lane = row.channel + ':' + (row.payload.chatId || row.caregiver_id);
      if (this.busy.has(lane) || !this.repo.claimMessage(row.id)) continue;
      this.busy.add(lane);
      void this.deliver({ ...row, attempts: row.attempts + 1 }).finally(() => { this.busy.delete(lane); this.kick(); });
    }
    this.timer = setTimeout(() => this.run(), 1000); this.timer.unref();
  }

  async deliver(row) {
    let result;
    try { result = row.channel === 'BOT' ? await this.bot.sendOnce(row.payload.chatId, this.textOf(row)) : (await this.dispatcher.notifyAll(row.payload.notification))[0]; }
    catch (err) { result = { ok: false, error: err.message, retry: true }; }
    result ||= { ok: false, error: 'Không có kênh gửi' };
    if (this.stopped) return; // để nguyên SENDING, lần mở sau sẽ xử lý
    try {
      const age = Date.now() - row.created_at, retry = !result.ok && result.retry !== false && age < (GIVE_UP_MS[row.kind] || GIVE_UP_MS.INFO);
      if (result.ok) this.repo.finishMessage(row.id, 'SENT', { sentAt: Date.now() });
      else if (retry) this.repo.finishMessage(row.id, 'QUEUED', { nextAt: Date.now() + (this.bot?.retryMs ?? result.retryAfterMs ?? DELAYS[Math.min(row.attempts, DELAYS.length) - 1]), error: result.error });
      else this.repo.finishMessage(row.id, 'FAILED', { error: result.error });
      this.onResult(row, result, retry);
    } catch (err) { log.error('Không ghi được kết quả gửi tin:', err.message); }
    this.waiters.get(row.id)?.(result); this.waiters.delete(row.id);
  }
  /** Tin cảnh báo nằm chờ lâu vì mất mạng thì nói rõ là tới trễ. */
  textOf(row) {
    const late = Date.now() - row.created_at;
    return row.kind === 'ALERT' && late > 180000 ? row.payload.text.replace(/\n\n/, `\n\nTin này tới trễ ${Math.round(late / 60000)} phút vì mất mạng.\n`) : row.payload.text;
  }
}
module.exports = { OutboxWorker };
