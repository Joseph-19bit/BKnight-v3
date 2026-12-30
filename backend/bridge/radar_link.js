const http = require('node:http');
const crypto = require('node:crypto');
const { radarAuth, framesAuth, decryptTelemetry, validTelemetry, parseFrames } = require('./ingest');
const { monoNow } = require('../config/clock');

const TIMEOUT_MS = 1500, MAX_BYTES = 8192;
const REASONS = { ECONNREFUSED: 'Thiết bị từ chối kết nối. Có thể đây không phải ESP32 của BKnight.', EHOSTUNREACH: 'Không tìm thấy địa chỉ này trong mạng.', ENETUNREACH: 'Máy tính chưa vào mạng Wi-Fi.', ENOTFOUND: 'Không tìm thấy tên thiết bị trong mạng.', EAI_AGAIN: 'Không tìm thấy tên thiết bị trong mạng.', ECONNRESET: 'Thiết bị ngắt kết nối giữa chừng.', ETIMEDOUT: 'Thiết bị không trả lời kịp.' };
class LinkError extends Error { constructor(message, status = 0) { super(message); this.status = status; } }

function get(device, path, auth, agent, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = http.get({ hostname: device.host, port: device.port || 3443, path, agent, headers: { 'X-Radar-Auth': auth }, timeout: timeoutMs }, res => {
      const chunks = []; let size = 0;
      res.on('data', c => { size += c.length; if (size > MAX_BYTES) res.destroy(new LinkError('Thiết bị trả lời quá dài.')); else chunks.push(c); });
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    // timeout của http chỉ tính lúc im lặng; đặt thêm giới hạn cho cả lượt hỏi.
    const timer = setTimeout(() => req.destroy(new LinkError('Thiết bị không trả lời kịp.')), timeoutMs);
    req.on('timeout', () => req.destroy(new LinkError('Thiết bị không trả lời kịp.')));
    req.on('close', () => clearTimeout(timer));
    req.on('error', err => reject(err instanceof LinkError ? err : new LinkError(REASONS[err.code] || 'Không kết nối được thiết bị.')));
  });
}
function open(reply, device, challenge, version) {
  if (reply.status === 401) throw new LinkError('Sai khóa thiết bị.', 401);
  if (reply.status === 503) throw new LinkError('ESP32 chạy nhưng không nhận được dữ liệu từ radar. Kiểm tra dây nối LD2450.', 503);
  if (reply.status !== 200) throw new LinkError('Thiết bị trả lỗi ' + reply.status + '.', reply.status);
  try { return decryptTelemetry(JSON.parse(reply.text), device.token, challenge, version); } catch { throw new LinkError('Không giải mã được dữ liệu. Khóa thiết bị có thể không khớp.', 401); }
}
async function askV1(device, { agent, timeoutMs = TIMEOUT_MS } = {}) {
  const challenge = crypto.randomBytes(16).toString('hex'), body = open(await get(device, '/api/telemetry', radarAuth(device.token, challenge), agent, timeoutMs), device, challenge, 1);
  if (!validTelemetry(body)) throw new LinkError('Dữ liệu radar không hợp lệ.');
  return body;
}
async function askV2(device, after, { agent, timeoutMs = TIMEOUT_MS } = {}) {
  const challenge = crypto.randomBytes(16).toString('hex'), body = parseFrames(open(await get(device, '/api/v2/frames?after=' + after, framesAuth(device.token, challenge, after), agent, timeoutMs), device, challenge, 2));
  if (!body) throw new LinkError('Dữ liệu radar không hợp lệ.');
  return body;
}
/** Thử một lần xem địa chỉ và khóa có đúng không, và thiết bị nói giao thức nào. */
async function probe(device, options) {
  try { const r = await askV2(device, 0, options); return { protocol: 2, ...r.health, people: r.frames.at(-1)?.targets.length ?? 0 }; }
  catch (err) { if (![404, 405].includes(err.status)) throw err; const r = await askV1(device, options); return { protocol: 1, fw: null, people: r.targets.length }; }
}

/**
 * Giữ kết nối với một ESP32: tự chọn giao thức, đổi giờ của thiết bị sang giờ máy tính, tự nối lại.
 * onFrame({tsMs, targets}), onHealth(health), onStatus({ok, error}). locate() được gọi khi mất liên lạc lâu, trả về địa chỉ mới.
 */
class RadarLink {
  constructor({ device, onFrame, onHealth = () => {}, onStatus = () => {}, locate = null, everyMs = 100, clock = monoNow }) {
    Object.assign(this, { device, onFrame, onHealth, onStatus, locate, everyMs, clock });
    this.agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    this.protocol = 0; this.after = 0; this.boot = null; this.offsets = []; this.lastTs = 0; this.failedSince = null; this.fails = 0; this.recheckAt = 0; this.healthAt = 0; this.missed = 0;
  }
  start() { this.stopped = false; void this.loop(); }
  stop() { this.stopped = true; clearTimeout(this.timer); this.agent.destroy(); }

  async loop() {
    const started = this.clock(); let wait;
    try {
      await this.poll();
      if (this.failedSince !== null || this.error !== null) this.onStatus({ ok: true, protocol: this.protocol, address: this.device.host });
      this.failedSince = null; this.error = null; this.fails = 0; wait = Math.max(10, this.everyMs - (this.clock() - started));
    } catch (err) {
      if (this.stopped) return;
      this.failedSince ??= started; this.fails++;
      if (this.error !== err.message) this.onStatus({ ok: false, error: err.message, status: err.status });
      this.error = err.message;
      wait = this.fails < 5 ? 150 : Math.min(3000, 300 * (this.fails - 3)); // hụt vài lần thì hỏi lại ngay, vì cú té có thể đang diễn ra
      if (this.locate && this.clock() - this.failedSince > 12000 && this.clock() - (this.searchedAt || 0) > 45000) {
        this.searchedAt = this.clock();
        const host = await this.locate(this.device).catch(() => null);
        if (host && !this.stopped) { this.device = { ...this.device, host }; this.protocol = 0; wait = 10; }
      }
    }
    if (!this.stopped) this.timer = setTimeout(() => this.loop(), wait);
  }
  error = undefined;

  async poll() {
    const options = { agent: this.agent };
    if (this.protocol !== 1 || this.clock() > this.recheckAt) {
      try { const sent = this.clock(), reply = await askV2(this.device, this.after, options); this.protocol = 2; return this.takeV2(reply, sent, this.clock()); }
      catch (err) { if (![404, 405].includes(err.status)) throw err; this.protocol = 1; this.recheckAt = this.clock() + 60000; } // firmware cũ; mỗi phút hỏi lại phòng khi vừa nạp bản mới
    }
    const body = await askV1(this.device, options), now = this.clock();
    this.deliver(now, body.targets);
    if (now - this.healthAt > 10000) { this.healthAt = now; this.onHealth({ protocol: 1, fw: null }); }
  }

  takeV2(reply, sent, received) {
    if (this.boot !== null && this.boot !== reply.boot) { this.offsets = []; this.after = 0; }
    this.boot = reply.boot;
    // Đổi giờ thiết bị sang giờ máy tính. Lượt hỏi nhanh nhất gần đây cho mốc đúng nhất, nhờ vậy mạng khựng không kéo lệch giờ đo.
    const trip = received - sent;
    this.offsets = this.offsets.filter(o => received - o.at < 20000); this.offsets.push({ at: received, trip, offset: received - trip / 2 - reply.now });
    const answeredAt = reply.now + this.offsets.reduce((a, o) => (o.trip < a.trip ? o : a)).offset;
    for (const f of reply.frames) {
      if (f.seq <= this.after && this.after - f.seq < 1e6) continue;
      if (this.after && f.seq > this.after + 1) this.missed += f.seq - this.after - 1;
      this.after = f.seq; this.deliver(Math.min(received, Math.round(answeredAt - f.ageMs)), f.targets);
    }
    if (!reply.frames.length && reply.last < this.after) this.after = reply.last;
    if (received - this.healthAt > 10000) { this.healthAt = received; this.onHealth({ ...reply.health, missed: this.missed }); }
  }
  /** Thời điểm luôn tăng dần, dù mạng đảo thứ tự hay phép đổi giờ lệch vài mili giây. */
  deliver(ts, targets) { this.lastTs = Math.max(this.lastTs + 1, ts); this.onFrame({ tsMs: this.lastTs, targets }); }
}

module.exports = { RadarLink, probe, askV1, askV2, LinkError };
