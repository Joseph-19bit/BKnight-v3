const crypto = require('node:crypto');

const KEY = 'opc:radar:live:v1';
const STATUSES = new Set(['scored', 'waiting', 'unavailable', 'error']);
const bounded = (n, min, max) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;

function authorized(header, token) {
  if (typeof token !== 'string' || token.length < 32 || typeof header !== 'string') return false;
  const digest = value => crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(digest(header), digest('Bearer ' + token));
}

function sanitize(body, now) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !STATUSES.has(body.status) ||
      !Number.isSafeInteger(body.tsMs) || Math.abs(now - body.tsMs) > 300000) return null;
  const live = { tsMs: body.tsMs, receivedAt: now, status: body.status };
  if (body.score != null) {
    if (!bounded(body.score, 0, 1)) return null;
    if (body.status === 'scored') live.score = body.score;
  }
  if (body.threshold != null) {
    if (!bounded(body.threshold, 0, 1)) return null;
    live.threshold = body.threshold;
  }
  if (body.suspected != null) {
    if (typeof body.suspected !== 'boolean') return null;
    if (body.status === 'scored') live.suspected = body.suspected;
  }
  if (body.status === 'scored' && (live.score == null || live.suspected == null)) return null;
  if (body.xMm != null || body.yMm != null) {
    if (!bounded(body.xMm, -16000, 16000) || !bounded(body.yMm, -16000, 16000)) return null;
    live.xMm = body.xMm;
    live.yMm = body.yMm;
  }
  if (body.speedCms != null) {
    if (!bounded(body.speedCms, -1000, 1000)) return null;
    live.speedCms = body.speedCms;
  }
  if (body.lastWarning != null) {
    const { tsMs, score } = body.lastWarning;
    if (!Number.isSafeInteger(tsMs) || tsMs <= 0 || tsMs > now + 30000 || !bounded(score, 0, 1)) return null;
    live.lastWarning = { tsMs, score };
  }
  return live;
}

function createLiveHandler(env = process.env, request = fetch, clock = Date.now) {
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
      if (!authorized(req.headers.authorization, env.CLOUD_INGEST_TOKEN)) return send(401, { ok: false });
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
        await redis(['SET', KEY, JSON.stringify(live), 'EX', '120']);
        return send(200, { ok: true });
      } catch { return send(503, { ok: false, error: 'Storage unavailable' }); }
    }
    try {
      const stored = await redis(['GET', KEY]);
      const live = stored ? JSON.parse(stored) : null;
      const stale = !live || !Number.isFinite(live.receivedAt) || clock() - live.receivedAt > 10000;
      res.setHeader('Cache-Control', 'public, s-maxage=2, stale-while-revalidate=3');
      return send(200, { ok: true, live, stale });
    } catch { return send(503, { ok: false, error: 'Storage unavailable' }); }
  };
}

module.exports = { createLiveHandler, sanitize };
