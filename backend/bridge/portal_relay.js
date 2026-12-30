const { allowedPortalRequest } = require('../cloud/portal');
const { createAdminToken } = require('../config/auth');

const LIMIT = 2 * 1024 * 1024 - 1024;

async function forwardPortalRequest(job, { webPort, demoPort, adminToken, send = fetch, signal }) {
  if (!job || !allowedPortalRequest(job.method, job.path) ||
      (job.body != null && (typeof job.body !== 'object' || Array.isArray(job.body))) ||
      (job.method === 'GET' && job.body != null) || Buffer.byteLength(JSON.stringify(job.body) || '') > LIMIT) {
    return { status: 400, body: { ok: false, error: 'Invalid portal request' } };
  }
  try {
    const demo = job.path.startsWith('/api/demo-console/');
    if (demo && !demoPort) return { status: 503, body: { ok: false, error: 'Demo unavailable' } };
    const localPath = demo ? '/api/' + job.path.slice('/api/demo-console/'.length) : job.path;
    const origin = 'http://127.0.0.1:' + (demo ? demoPort : webPort);
    const response = await send(origin + localPath, {
      method: job.method, redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminToken,
        ...(job.path === '/api/prototype/recording' ? { Origin: origin } : {}) },
      ...(job.method !== 'GET' ? { body: JSON.stringify(job.body || {}) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000)
    });
    const reader = response.body?.getReader();
    const chunks = [];
    let size = 0;
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > LIMIT) {
          await reader.cancel();
          throw new Error('Response too large');
        }
        chunks.push(Buffer.from(value));
      }
    }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid response');
    return { status: response.status, body };
  } catch { return { status: 503, body: { ok: false, error: 'Local portal unavailable or response too large' } }; }
}

function startPortalRelay({ url, token, webPort, demoPort, send = fetch }) {
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.pathname !== '/api/portal' || endpoint.search || endpoint.hash ||
      typeof token !== 'string' || token.length < 32 ||
      !Number.isInteger(Number(webPort)) || Number(webPort) < 1 || Number(webPort) > 65535) {
    throw new Error('Invalid portal relay configuration');
  }
  const controller = new AbortController();
  let timer, activeUntil = 0, pending;
  async function cloud(body) {
    const response = await send(endpoint, {
      method: 'POST', redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(7000)])
    });
    if (body.action === 'reply' && response.status === 404) {
      await response.body?.cancel();
      return { ok: false, expired: true };
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('Portal unavailable');
    }
    return response.json();
  }
  async function tick() {
    try {
      if (pending && pending.until <= Date.now()) pending = null;
      if (!pending) {
        const { request } = await cloud({ action: 'pull' });
        if (request) {
          activeUntil = Date.now() + 45000;
          const result = await forwardPortalRequest(request, {
            webPort, demoPort, adminToken: createAdminToken('Cloud portal relay'), send, signal: controller.signal
          });
          pending = { message: { action: 'reply', id: request.id, ...result }, until: Date.now() + 90000 };
        }
      }
      if (pending) {
        await cloud(pending.message);
        pending = null;
      }
    } catch { /* Retry delivery without repeating the local operation. */ }
    if (!controller.signal.aborted) {
      timer = setTimeout(tick, pending || Date.now() < activeUntil ? 1000 : 10000);
      timer.unref?.();
    }
  }
  void tick();
  return () => { controller.abort(); clearTimeout(timer); };
}

module.exports = { startPortalRelay, forwardPortalRequest };
