const os = require('node:os');
const { AppError } = require('./validate');

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let bytes = 0;
    if (Number(req.headers['content-length'] || 0) > limit) { req.resume?.(); return reject(new AppError(413, 'Dữ liệu gửi lên quá lớn.')); }
    req.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > limit) { req.pause(); reject(new AppError(413, 'Dữ liệu gửi lên quá lớn.')); return; }
      chunks.push(Buffer.from(chunk));
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({ body: {}, raw: '' });
      try { const body = JSON.parse(raw); if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error(); resolve({ body, raw }); }
      catch { reject(new AppError(400, 'Dữ liệu gửi lên bị hỏng. Hãy tải lại trang rồi thử lại.')); }
    });
    req.on('error', reject);
  });
}
function sendJson(res, status, data, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Cross-Origin-Opener-Policy': 'same-origin'
};

const PRIVATE_IP = /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|::1$|::ffff:127\.)/;
const isLoopback = req => { const ip = req.socket?.remoteAddress; return ip === undefined || /^(127\.|::1$|::ffff:127\.)/.test(ip); };
/** Chỉ nhận tên máy quen thuộc, để một trang web lạ không mượn trình duyệt gọi vào máy chủ trong nhà (DNS rebinding). */
function hostAllowed(req) {
  const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || PRIVATE_IP.test(host) || host === '::1' || host.endsWith('.local') || host === os.hostname().toLowerCase()) return true;
  return String(process.env.ALLOWED_HOSTS || '').toLowerCase().split(',').map(h => h.trim()).filter(Boolean).includes(host);
}
/** Trình duyệt gửi Origin thì phải trùng với địa chỉ đang mở. */
function sameOrigin(req) {
  const site = req.headers['sec-fetch-site'], origin = req.headers.origin;
  if (site && !['same-origin', 'none'].includes(site)) return false;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

/** Đếm số lần trong một khoảng thời gian, tự quên các mục cũ. */
class RateLimiter {
  constructor(limit, windowMs) { this.limit = limit; this.windowMs = windowMs; this.hits = new Map(); }
  count(key, nowMs = Date.now()) { return (this.hits.get(key) || []).filter(t => nowMs - t < this.windowMs).length; }
  add(key, nowMs = Date.now()) {
    if (this.hits.size > 5000) this.hits.clear();
    const list = (this.hits.get(key) || []).filter(t => nowMs - t < this.windowMs); list.push(nowMs); this.hits.set(key, list); return list.length;
  }
  over(key) { return this.count(key) >= this.limit; }
  clear(key) { this.hits.delete(key); }
}

module.exports = { readBody, sendJson, SECURITY_HEADERS, isLoopback, hostAllowed, sameOrigin, RateLimiter };
