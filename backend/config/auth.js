const crypto = require('node:crypto');
require('./env').loadEnv();

const WEAK = /^(.)\1+$|^(0123456789|1234567890|123456789|12345678|1234567|123456|654321|admin123|password|matkhau|bknight)$/i;
const SESSION_MS = 30 * 24 * 3600 * 1000;

function validateAuthConfig() {
  if (process.env.NODE_ENV === 'production' && (!process.env.ADMIN_PIN || process.env.ADMIN_PIN.length < 8 || process.env.ADMIN_PIN === 'admin123')) {
    throw new Error('Production requires ADMIN_PIN with at least 8 characters.');
  }
}
const demoEnabled = () => process.env.NODE_ENV !== 'production' && process.env.DEMO_MODE === 'true';

/* ---- Mã PIN ---- */
/** Trả về câu giải thích nếu PIN không dùng được, null nếu được. */
function pinProblem(pin) {
  if (typeof pin !== 'string' || pin.length < 6) return 'Mã PIN cần ít nhất 6 ký tự.';
  if (pin.length > 64) return 'Mã PIN dài quá 64 ký tự.';
  if (WEAK.test(pin)) return 'Mã PIN này quá dễ đoán. Hãy chọn mã khác.';
  return null;
}
function hashPin(pin) {
  const salt = crypto.randomBytes(16);
  return 'scrypt$' + salt.toString('base64url') + '$' + crypto.scryptSync(pin.normalize('NFC'), salt, 32).toString('base64url');
}
function checkPin(pin, stored) {
  const [kind, salt, hash] = String(stored).split('$');
  if (kind !== 'scrypt' || !hash) return false;
  return crypto.timingSafeEqual(crypto.scryptSync(String(pin).normalize('NFC'), Buffer.from(salt, 'base64url'), 32), Buffer.from(hash, 'base64url'));
}

/* ---- Phiên đăng nhập bằng cookie ---- */
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
/** Cookie dùng chung cho mọi cổng trên cùng máy, nên tên phải kèm số cổng để bản trình diễn và bản thật không đá nhau. */
const cookieName = req => 'bk_session_' + (String(req.headers?.host || '').match(/:(\d+)$/)?.[1] || '80');
function readCookie(req) {
  const name = cookieName(req) + '=';
  return String(req.headers?.cookie || '').split(';').map(c => c.trim()).find(c => c.startsWith(name))?.slice(name.length) || '';
}
function openSession(repo, req, userId, nowMs = Date.now()) {
  const token = crypto.randomBytes(32).toString('base64url'), csrf = crypto.randomBytes(24).toString('base64url');
  const agent = String(req.headers?.['user-agent'] || '');
  const label = (/iPhone|iPad/.test(agent) ? 'iPhone hoặc iPad' : /Android/.test(agent) ? 'Điện thoại Android' : /Windows/.test(agent) ? 'Máy tính Windows' : /Mac OS/.test(agent) ? 'Máy Mac' : 'Thiết bị khác');
  repo.saveSession({ idHash: sha(token), userId, csrf, label, nowMs, expiresAt: nowMs + SESSION_MS });
  return { csrf, cookie: `${cookieName(req)}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MS / 1000}` };
}
const clearCookie = req => `${cookieName(req)}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;

/* ---- Token nội bộ: chỉ tiến trình này tự cấp cho chính nó (cầu nối đám mây, bài thử). Khởi động lại là hết hiệu lực. ---- */
const INTERNAL_KEY = crypto.randomBytes(32);
const sign = body => crypto.createHmac('sha256', INTERNAL_KEY).update(body).digest('base64url');
function createAdminToken(username = 'Admin', role = 'ADMIN') {
  const body = Buffer.from(JSON.stringify({ role, username, exp: Date.now() + 3600 * 1000 })).toString('base64url');
  return body + '.' + sign(body);
}
function verifyAdminToken(token) {
  const [body, signature] = String(token || '').split('.');
  if (!body || !signature) return null;
  const a = Buffer.from(signature), b = Buffer.from(sign(body));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); return p.exp > Date.now() ? p : null; } catch { return null; }
}

/** Ai đang gọi? Trả về {role, name, csrf?, via} hoặc null. */
function identify(repo, req, nowMs = Date.now()) {
  const bearer = String(req.headers?.authorization || '');
  if (bearer.startsWith('Bearer ')) { const t = verifyAdminToken(bearer.slice(7).trim()); return t ? { role: t.role, name: t.username, via: 'internal' } : null; }
  const token = readCookie(req);
  if (!token) return null;
  const s = repo.findSession(sha(token), nowMs);
  if (!s) return null;
  if (nowMs - s.last_seen_at > 60000) repo.touchSession(s.id_hash, nowMs);
  return { role: s.role, name: s.name, userId: s.user_id, caregiverId: s.caregiver_id, csrf: s.csrf, sessionHash: s.id_hash, via: 'cookie' };
}

module.exports = { validateAuthConfig, demoEnabled, pinProblem, hashPin, checkPin, openSession, clearCookie, createAdminToken, verifyAdminToken, identify };
