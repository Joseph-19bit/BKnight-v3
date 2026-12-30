const crypto = require('node:crypto');

/**
 * Giao thức giữa máy tính và ESP32.
 *  Bản 1 (firmware 2.1 trở về trước): GET /api/telemetry, chỉ có khung mới nhất.
 *  Bản 2 (firmware 3.0): GET /api/v2/frames?after=N, có các khung sau số N trong khoảng 2 giây gần nhất.
 * Cả hai đều ký yêu cầu bằng HMAC-SHA256 với một số ngẫu nhiên dùng một lần, và trả lời được mã hóa AES-256-GCM gắn với số đó.
 */
const MAX_PLAIN = { 1: 256, 2: 2048 };
const hmac = (token, message) => crypto.createHmac('sha256', token).update(message).digest();

function radarAuth(token, challenge) { return challenge + '.' + hmac(token, 'request:' + challenge).toString('hex'); }
/** Chữ ký bản 2 gồm cả số khung cần hỏi, để không ai sửa được tham số trên đường đi. */
function framesAuth(token, challenge, after) { return challenge + '.' + hmac(token, 'frames:' + challenge + ':' + after).toString('hex'); }

function decryptTelemetry(envelope, token, challenge, version = 1) {
  if (!envelope || !/^[0-9a-f]{24}$/.test(envelope.nonce) || !/^[0-9a-f]{32}$/.test(envelope.tag) ||
      typeof envelope.data !== 'string' || envelope.data.length > MAX_PLAIN[version] * 2 || !/^(?:[0-9a-f]{2})+$/.test(envelope.data)) throw new Error('Invalid encrypted response');
  const decipher = crypto.createDecipheriv('aes-256-gcm', hmac(token, version === 2 ? 'radar-response-v2' : 'radar-response-v1'), Buffer.from(envelope.nonce, 'hex'));
  decipher.setAAD(Buffer.from(challenge));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.data, 'hex')), decipher.final()]).toString('utf8'));
}

const validTarget = t => t && Number.isInteger(t.x_mm) && Math.abs(t.x_mm) <= 10000 && Number.isInteger(t.y_mm) && Math.abs(t.y_mm) <= 10000 && Number.isInteger(t.speed_cms) && Math.abs(t.speed_cms) <= 2000;
function validTelemetry(body) { return Boolean(body && Array.isArray(body.targets) && body.targets.length <= 3 && body.targets.every(validTarget)); }

/** Giải nghĩa phản hồi bản 2: f là danh sách [số thứ tự, số mili giây trước lúc trả lời, x, y, tốc độ, ...]. Trả về null nếu sai. */
function parseFrames(body) {
  const int = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
  if (!body || body.v !== 2 || !int(body.boot, 0xffffffff) || !int(body.last, 0xffffffff) || !int(body.now, 0xffffffff) || !Array.isArray(body.f) || body.f.length > 40) return null;
  const frames = [];
  for (const row of body.f) {
    if (!Array.isArray(row) || row.length < 2 || row.length > 11 || (row.length - 2) % 3 || !int(row[0], 0xffffffff) || !int(row[1], 60000)) return null;
    const targets = []; for (let i = 2; i < row.length; i += 3) targets.push({ x_mm: row[i], y_mm: row[i + 1], speed_cms: row[i + 2] });
    if (!targets.every(t => [t.x_mm, t.y_mm, t.speed_cms].every(Number.isInteger))) return null;
    frames.push({ seq: row[0], ageMs: row[1], targets: targets.filter(validTarget) }); // một chấm vô lý thì bỏ riêng chấm đó
  }
  const text = s => (typeof s === 'string' ? s.replace(/[^\w.+-]/g, '').slice(0, 24) : null), num = n => (Number.isFinite(n) ? n : null);
  return { boot: body.boot, now: body.now, last: body.last, frames, health: { protocol: 2, fw: text(body.fw), uptime_s: num(body.up), rssi: num(body.rssi), fps: num(body.fps), bad: num(body.bad) } };
}

module.exports = { validTelemetry, radarAuth, framesAuth, decryptTelemetry, parseFrames, hmac };
