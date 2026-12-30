const crypto = require('node:crypto');

const LIMIT = 2 * 1024 * 1024;
const TTL = 120;
const QUEUE_MS = 20000;
const PREFIX = 'opc:portal:{v1}:';
const COOKIE = '__Host-opc-portal';
const ID = /^[a-f0-9]{64}$/;
const randomId = () => crypto.randomBytes(32).toString('hex');
const derive = (token, label) => crypto.createHmac('sha256', token).update(label).digest();
const portalPassword = token => derive(token, 'portal-admin-password-v1').toString('hex');
const equal = (a, b) => typeof a === 'string' && typeof b === 'string' &&
  crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());
const jsonSize = value => Buffer.byteLength(JSON.stringify(value) || '');

function allowedPortalRequest(method, path) {
  if (typeof path === 'string' && path.startsWith('/api/demo-console/')) {
    const local = '/api/' + path.slice('/api/demo-console/'.length);
    if (local === '/api/demo/telemetry') return method === 'POST';
    return !local.startsWith('/api/demo-console/') && !local.startsWith('/api/prototype/') && allowedPortalRequest(method, local);
  }
  if (typeof method !== 'string' || typeof path !== 'string' || path.length > 300 ||
      !/^\/api\/[a-z0-9_/-]+(?:\?[a-zA-Z0-9_=&%-]+)?$/i.test(path)) return false;
  const [route, query = ''] = path.split('?');
  const id = '[a-zA-Z0-9_-]{1,100}';
  const matches = pattern => new RegExp('^' + pattern + '$').test(route);
  if (query) {
    if (method === 'GET' && matches('/api/rooms/' + id + '/background')) return /^part=[0-3]$/.test(query);
    if (method !== 'GET' || !['/api/state', '/api/logs', '/api/events'].includes(route)) return false;
    const params = new URLSearchParams(query);
    const entries = [...params.entries()];
    if (new Set(entries.map(([key]) => key)).size !== entries.length) return false;
    if (!entries.every(([key, value]) =>
      route === '/api/state' ? key === 'roomId' && new RegExp('^' + id + '$').test(value) :
        route === '/api/events' ? (key === 'roomId' && new RegExp('^' + id + '$').test(value)) || (key === 'before' && /^\d{1,15}$/.test(value)) || (key === 'result' && /^(open|safe|false)$/.test(value)) :
        (key === 'category' && /^[A-Z_]{1,40}$/.test(value)) ||
        (key === 'limit' && /^\d{1,3}$/.test(value) && Number(value) > 0 && Number(value) <= 100))) return false;
  }
  // Không bao giờ cho đi qua đám mây: người dùng, phiên, PIN, token, khóa thiết bị, xuất, nhập và xóa dữ liệu.
  if (method === 'GET') return ['/api/state', '/api/houses', '/api/logs', '/api/events', '/api/zalo/status', '/api/devices', '/api/self-test',
    '/api/prototype/recording'].includes(route) || matches('/api/(houses/' + id + '/settings|rooms/' + id + '/background|events/' + id + ')');
  if (method === 'PUT') return matches('/api/(houses/' + id + '/(settings|household)|rooms/' + id +
    '/(settings|layout)|caregivers/' + id + ')');
  if (method === 'DELETE') return matches('/api/(rooms/' + id + '/background|caregivers/' + id + ')');
  if (method !== 'POST') return false;
  return ['/api/rooms/select', '/api/houses', '/api/rooms', '/api/caregivers',
    '/api/caregivers/reorder', '/api/zalo/test', '/api/family/action', '/api/family/cancel',
    '/api/zalo-bot/link', '/api/zalo-bot/unlink', '/api/maintenance',
    '/api/prototype/recording', '/api/simulator/scenario', '/api/config/sla',
    '/api/demo/chat-command'].includes(route) || matches('/api/(rooms/' + id + '/background|devices/' + id + '/threshold|events/' + id + '/seat)');
}

function seal(value, token) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', derive(token, 'portal-encryption-v1'), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url');
}

function unseal(value, token) {
  const bytes = Buffer.from(value, 'base64url');
  const cipher = crypto.createDecipheriv('aes-256-gcm', derive(token, 'portal-encryption-v1'), bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8'));
}

function sign(value, token) {
  return crypto.createHmac('sha256', derive(token, 'portal-session-v1')).update(value).digest('base64url');
}

function session(req, token, now) {
  const cookies = String(req.headers?.cookie || '').split(';').map(v => v.trim());
  const cookie = cookies.find(v => v.startsWith(COOKIE + '='));
  if (!cookie) return null;
  const [value, signature, extra] = cookie.slice(COOKIE.length + 1).split('.');
  if (!value || !signature || extra || !equal(signature, sign(value, token))) return null;
  try {
    const data = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    return ID.test(data.sid) && Number.isSafeInteger(data.exp) && data.exp > now ? data.sid : null;
  } catch { return null; }
}

function sameOrigin(req) {
  const origin = req.headers?.origin;
  const host = req.headers?.host;
  return typeof host === 'string' && origin === 'https://' + host &&
    (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin');
}

function createPortalHandler(env = process.env, request = fetch, clock = Date.now) {
  const token = env.CLOUD_INGEST_TOKEN;
  async function redis(command) {
    const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
    const key = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
    if (!url || !/^https:\/\/[a-z0-9.-]+(?::\d+)?\/?$/i.test(url) || !key) throw new Error('Storage unavailable');
    const response = await request(url.replace(/\/$/, ''), {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(command), signal: AbortSignal.timeout(4000), redirect: 'error'
    });
    if (!response.ok) throw new Error('Storage unavailable');
    const result = await response.json();
    if (result.error || !Object.hasOwn(result, 'result')) throw new Error('Storage unavailable');
    return result.result;
  }
  const script = {
    increment: "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",
    enqueue: "redis.call('SET',KEYS[1],ARGV[1],'EX',120); redis.call('LPUSH',KEYS[2],ARGV[2]); redis.call('LTRIM',KEYS[2],0,99); redis.call('EXPIRE',KEYS[2],120); return 1",
    reply: "if redis.call('EXISTS',KEYS[1])==0 then return 0 end; redis.call('SET',KEYS[2],ARGV[1],'EX',120); redis.call('DEL',KEYS[1]); return 1"
  };
  const count = key => redis(['EVAL', script.increment, '1', PREFIX + key]);
  const pending = id => PREFIX + 'pending:' + id;
  const result = id => PREFIX + 'result:' + id;
  const queue = PREFIX + 'queue';

  return async function portalHandler(req, res) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const send = (status, body) => res.status(status).json(body);
    if (typeof token !== 'string' || token.length < 32) return send(503, { ok: false });
    if (!['GET', 'POST'].includes(req.method)) return send(405, { ok: false });
    let url;
    try { url = new URL(req.url, 'https://portal.invalid'); } catch { return send(400, { ok: false }); }
    const action = url.searchParams.get('action');
    const sid = session(req, token, clock());
    if (req.method === 'GET' && action === 'session') return send(200, { ok: true, authenticated: Boolean(sid) });
    if (req.method === 'GET' && action !== 'result') return send(404, { ok: false });
    if (req.method === 'POST') {
      if (!/^application\/json(?:;|$)/i.test(req.headers?.['content-type'] || '') ||
          Number(req.headers?.['content-length'] || 0) > LIMIT) return send(400, { ok: false });
    }
    let body;
    try {
      body = req.body;
      if (typeof body === 'string') {
        if (Buffer.byteLength(body) > LIMIT) return send(413, { ok: false });
        body = JSON.parse(body);
      }
      if (req.method === 'POST' && (!body || typeof body !== 'object' || Array.isArray(body) || jsonSize(body) > LIMIT)) {
        return send(400, { ok: false });
      }
    } catch { return send(400, { ok: false }); }
    const device = equal(req.headers?.authorization || '', 'Bearer ' + token);
    if (req.method === 'POST' && !['pull', 'reply'].includes(body.action) && !sameOrigin(req)) {
      return send(403, { ok: false });
    }
    try {
      if (req.method === 'POST' && body.action === 'login') {
        const ip = String(req.headers?.['x-vercel-forwarded-for'] || req.headers?.['x-forwarded-for'] || 'unknown').split(',')[0].trim();
        const ipKey = derive(token, 'portal-ip:' + ip).toString('hex');
        if (await count('login:' + ipKey) > 10 || await count('login-global') > 100) return send(429, { ok: false });
        if (!equal(body.password, portalPassword(token))) return send(401, { ok: false });
        const value = Buffer.from(JSON.stringify({ sid: randomId(), exp: clock() + 900000 })).toString('base64url');
        res.setHeader('Set-Cookie', COOKIE + '=' + value + '.' + sign(value, token) +
          '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=900');
        return send(200, { ok: true });
      }
      if (req.method === 'POST' && body.action === 'logout') {
        res.setHeader('Set-Cookie', COOKIE + '=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0');
        return send(200, { ok: true });
      }
      if (req.method === 'POST' && ['pull', 'reply'].includes(body.action)) {
        if (!device) return send(401, { ok: false });
        if (body.action === 'pull') {
          for (let i = 0; i < 5; i++) {
            const item = await redis(['RPOP', queue]);
            if (!item) break;
            const job = unseal(item, token);
            if (ID.test(job.id) && job.expiresAt > clock() && allowedPortalRequest(job.method, job.path)) {
              return send(200, { ok: true, request: { id: job.id, method: job.method, path: job.path, body: job.body } });
            }
          }
          return send(200, { ok: true, request: null });
        }
        if (!ID.test(body.id) || !Number.isInteger(body.status) || body.status < 100 || body.status > 599 ||
            !body.body || typeof body.body !== 'object') return send(400, { ok: false });
        const item = await redis(['GET', pending(body.id)]);
        if (!item) return send(404, { ok: false });
        const job = unseal(item, token);
        const value = seal({ owner: job.owner, status: body.status, body: body.body }, token);
        const saved = await redis(['EVAL', script.reply, '2', pending(body.id), result(body.id), value]);
        return send(saved ? 200 : 404, { ok: Boolean(saved) });
      }
      if (!sid) return send(401, { ok: false });
      if (req.method === 'GET' && action === 'result') {
        const id = url.searchParams.get('id');
        if (!ID.test(id || '')) return send(400, { ok: false });
        const stored = await redis(['GET', result(id)]);
        if (stored) {
          const value = unseal(stored, token);
          if (!equal(value.owner, sid)) return send(404, { ok: false });
          return send(200, { ok: true, done: true, status: value.status, body: value.body });
        }
        const item = await redis(['GET', pending(id)]);
        if (!item || !equal(unseal(item, token).owner, sid)) return send(404, { ok: false });
        return send(200, { ok: true, done: false });
      }
      if (req.method === 'POST' && body.action === 'request') {
        if (!allowedPortalRequest(body.method, body.path) ||
            (body.body != null && (typeof body.body !== 'object' || Array.isArray(body.body))) ||
            (body.method === 'GET' && body.body != null)) return send(400, { ok: false });
        if (await count('requests:' + sid) > 120) return send(429, { ok: false });
        // Never execute a mutation after the browser has timed out waiting for it.
        const id = randomId(), expiresAt = clock() + QUEUE_MS;
        const job = { id, owner: sid, method: body.method, path: body.path, body: body.body, expiresAt };
        await redis(['EVAL', script.enqueue, '2', pending(id), queue, seal(job, token), seal(job, token)]);
        return send(200, { ok: true, id });
      }
      return send(400, { ok: false });
    } catch { return send(503, { ok: false, error: 'Portal unavailable' }); }
  };
}

module.exports = { createPortalHandler, allowedPortalRequest, portalPassword };
