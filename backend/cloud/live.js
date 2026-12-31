const crypto = require('node:crypto');


const STATUSES = new Set(['scored', 'waiting', 'unavailable', 'error']);
const bounded = (n, min, max) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;

function authorized(header, token) {
  if (typeof token !== 'string' || token.length < 32 || typeof header !== 'string') return false;
  const digest = value => crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(digest(header), digest('Bearer ' + token));
}

// Keep a short tombstone so delayed frames cannot reopen a stopped session.
const save = `local previous = redis.call('GET',KEYS[1])
if previous and cjson.decode(previous).tsMs >= tonumber(ARGV[1]) then return 0 end
redis.call('SET',KEYS[1],ARGV[2],'EX',10)
return 1`;

function sanitize(body, now) {
  if (!body || body.version !== 2 || !Number.isSafeInteger(body.tsMs) ||
      body.tsMs > now + 1000 || now - body.tsMs >= 5000) return null;
  const live = { version: 2, tsMs: body.tsMs, receivedAt: now, sharing: body.sharing };
  if (body.sharing === false) return live;
  if (body.sharing !== true || !Array.isArray(body.targets) || body.targets.length > 3 ||
      !['monitoring','suspect','alert','unknown'].includes(body.state) || !STATUSES.has(body.status)) return null;
  live.targets = [];
  for (const p of body.targets) {
    if (!p || !bounded(p.x,-10,10) || !bounded(p.y,-10,10) || !bounded(p.speed,-20,20)) return null;
    live.targets.push({ x:p.x, y:p.y, speed:p.speed });
  }
  live.state = body.state;
  live.status = body.status;
  if (live.status === 'scored') {
    if (live.targets.length !== 1 || !bounded(body.score,0,1)) return null;
    live.score = body.score;
  }
  return live;
}

function createLiveHandler(env = process.env, request = fetch, clock = Date.now) {
  const KEY = 'opc:radar:live:v2:' + (env.VERCEL_ENV || 'local');
  // shortcut: per-instance burst limit, use the Vercel firewall for distributed traffic.
  let second = -1, reads = 0;
  async function redis(command) {
    const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
    const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
    if (!url || !/^https:\/\/[a-z0-9.-]+(?::\d+)?\/?$/i.test(url) || !token) {
      throw new Error('Storage unavailable');
    }
    const response = await request(url.replace(/\/$/, ''), {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(command), signal: AbortSignal.timeout(4000)
    });
    if (!response.ok) throw new Error('Storage unavailable');
    const result = await response.json();
    if (result.error || !Object.hasOwn(result, 'result')) throw new Error('Storage unavailable');
    return result.result;
  }

  return async function liveHandler(req, res) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const send = (status, data) => res.status(status).json(data);
    if (!['GET', 'POST'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST');
      return send(405, { ok: false });
    }
    if (req.method === 'POST') {
      if (!authorized(req.headers.authorization, env.EXHIBITION_TOKEN)) return send(401, { ok: false });
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '') ||
          Number(req.headers['content-length'] || 0) > 2048) return send(400, { ok: false });
      let body;
      try {
        body = req.body;
        if (typeof body === 'string') {
          if (Buffer.byteLength(body) > 2048) return send(400, { ok: false });
          body = JSON.parse(body);
        }
        if (Buffer.byteLength(JSON.stringify(body) || '') > 2048) return send(400, { ok: false });
      } catch { return send(400, { ok: false }); }
      const live = sanitize(body, clock());
      if (!live) return send(400, { ok: false });
      try {
        await redis(['EVAL', save, '1', KEY, String(live.tsMs), JSON.stringify(live)]);
        return send(200, { ok: true });
      } catch { return send(503, { ok: false, error: 'Storage unavailable' }); }
    }
    const bucket = Math.floor(clock()/1000);
    if (bucket !== second) { second = bucket; reads = 0; }
    if (++reads > 250) {
      res.setHeader('Retry-After','2');
      return send(429,{ok:false});
    }
    try {
      const stored = await redis(['GET', KEY]);
      const now = clock(), saved = stored && JSON.parse(stored);
      // Kiểm tra giờ của máy gửi lúc nhận. Đếm tuổi dữ liệu bằng đồng hồ máy chủ.
      const clean = Number.isSafeInteger(saved?.receivedAt) && saved.receivedAt <= now
        ? sanitize(saved, saved.receivedAt) : null;
      const age = clean ? now - saved.receivedAt : Infinity;
      const visible = clean?.sharing && age < 3000;
      return send(200, { ok:true, live:visible ? { ...clean, receivedAt:saved.receivedAt } : null,
        stale:!!saved?.sharing && !visible, ageMs:visible ? age : null });
    } catch { return send(503, { ok:false, error:'Storage unavailable' }); }
  };
}

module.exports = { createLiveHandler, sanitize };
