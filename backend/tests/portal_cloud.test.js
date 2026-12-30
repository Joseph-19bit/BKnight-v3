const test = require('node:test');
const assert = require('node:assert/strict');
const { createPortalHandler, allowedPortalRequest, portalPassword } = require('../cloud/portal');
const { forwardPortalRequest, startPortalRelay } = require('../bridge/portal_relay');

test('portal only permits explicit local routes', () => {
  for (const [method, path] of [
    ['GET', '/api/state?roomId=room-01'], ['GET', '/api/logs?category=ALERT&limit=50'],
    ['PUT', '/api/rooms/room-01/layout'], ['POST', '/api/prototype/recording'],
    ['GET', '/api/rooms/room-01/background?part=3'], ['POST', '/api/demo-console/demo/telemetry']
  ]) assert.equal(allowedPortalRequest(method, path), true, path);
  for (const [method, path] of [
    ['GET', 'https://example.com/api/state'], ['GET', '/api/state?roomId=../secret'],
    ['GET', '/api/state?roomId=room-01&roomId=room-02'], ['POST', '/api/telemetry'],
    ['GET', '/api/stream'], ['POST', '/api/auth/login'], ['PUT', '/api/rooms/%2e%2e/layout'],
    ['POST', '/api/rooms/../../anything'], ['POST', '/api/state'],
    ['POST', '/api/demo/telemetry'], ['POST', '/api/demo-console/prototype/recording'],
    ['GET', '/api/demo-console/demo-console/state'], ['GET', '/api/rooms/room-01/background?part=4']
  ]) assert.equal(allowedPortalRequest(method, path), false, path);
});

test('authenticated encrypted request round trip binds results to the session', async () => {
  const data = new Map(), queue = [], commands = [];
  const token = 'a'.repeat(64);
  let now = 1700000000000;
  const handler = createPortalHandler({
    CLOUD_INGEST_TOKEN: token, KV_REST_API_URL: 'https://example.com', KV_REST_API_TOKEN: 'test'
  }, async (_url, options) => {
    const command = JSON.parse(options.body);
    commands.push(command);
    let result;
    if (command[0] === 'GET') result = data.get(command[1]) || null;
    else if (command[0] === 'RPOP') result = queue.pop() || null;
    else if (command[0] === 'EVAL' && command[1].includes("'INCR'")) {
      const key = command[3]; result = (data.get(key) || 0) + 1; data.set(key, result);
    } else if (command[0] === 'EVAL' && command[1].includes("'LPUSH'")) {
      data.set(command[3], command[5]); queue.unshift(command[6]); result = 1;
    } else if (command[0] === 'EVAL' && command[1].includes("'EXISTS'")) {
      result = data.has(command[3]) ? 1 : 0;
      if (result) { data.delete(command[3]); data.set(command[4], command[5]); }
    } else throw new Error('Unexpected Redis command');
    return { ok: true, json: async () => ({ result }) };
  }, () => now);
  async function call(method, body, headers = {}, url = '/api/portal') {
    let status, value;
    const responseHeaders = {};
    const res = { setHeader(k, v) { responseHeaders[k] = v; }, status(n) { status = n; return this; },
      json(v) { value = v; } };
    await handler({ method, body, url, headers: { host: 'opc.example', origin: 'https://opc.example',
      'content-type': 'application/json', ...headers } }, res);
    return { status, value, headers: responseHeaders };
  }
  assert.equal((await call('POST', { action: 'login', password: 'wrong' })).status, 401);
  assert.equal((await call('POST', { action: 'login', password: portalPassword(token) },
    { origin: 'https://evil.example' })).status, 403);
  const login = await call('POST', { action: 'login', password: portalPassword(token) });
  assert.equal(login.status, 200);
  assert.match(login.headers['Set-Cookie'], /Secure; HttpOnly; SameSite=Strict/);
  const cookie = login.headers['Set-Cookie'].split(';')[0];
  const auth = { cookie };
  assert.equal((await call('GET', null, auth, '/api/portal?action=session')).value.authenticated, true);
  assert.equal((await call('POST', { action: 'request', method: 'GET', path: '/api/state' })).status, 401);
  const queued = await call('POST', { action: 'request', method: 'PUT', path: '/api/rooms/room-01/layout',
    body: { privateNote: 'sensitive example' } }, auth);
  assert.equal(queued.status, 200);
  const id = queued.value.id;
  assert.equal(JSON.stringify(commands).includes('sensitive example'), false);
  const resultUrl = '/api/portal?action=result&id=' + id;
  assert.equal((await call('GET', null, auth, resultUrl)).value.done, false);
  assert.equal((await call('POST', { action: 'pull' })).status, 401);
  const device = { authorization: 'Bearer ' + token };
  const pulled = await call('POST', { action: 'pull' }, device);
  assert.equal(pulled.value.request.body.privateNote, 'sensitive example');
  assert.equal((await call('POST', { action: 'reply', id, status: 200, body: { ok: true } }, device)).status, 200);
  assert.deepEqual((await call('GET', null, auth, resultUrl)).value,
    { ok: true, done: true, status: 200, body: { ok: true } });
  const other = await call('POST', { action: 'login', password: portalPassword(token) });
  assert.equal((await call('GET', null, { cookie: other.headers['Set-Cookie'].split(';')[0] }, resultUrl)).status, 404);
  await call('POST', { action: 'request', method: 'DELETE', path: '/api/caregivers/person-01' }, auth);
  now += 20001;
  assert.equal((await call('POST', { action: 'pull' }, device)).value.request, null);
});

test('relay forwards only allowed requests to loopback and sets recording origin', async () => {
  let url, options;
  const send = async (u, o) => { url = u; options = o; return new Response('{"ok":true}'); };
  const result = await forwardPortalRequest({ method: 'POST', path: '/api/prototype/recording',
    body: { action: 'stop' } }, { webPort: 3002, adminToken: 'local-token', send });
  assert.equal(result.status, 200);
  assert.equal(url, 'http://127.0.0.1:3002/api/prototype/recording');
  assert.equal(options.headers.Origin, 'http://127.0.0.1:3002');
  assert.equal(options.headers.Authorization, 'Bearer local-token');
  await forwardPortalRequest({ method: 'POST', path: '/api/demo-console/demo/telemetry', body: {} },
    { webPort: 3002, demoPort: 3003, adminToken: 'local-token', send });
  assert.equal(url, 'http://127.0.0.1:3003/api/demo/telemetry');
  assert.equal((await forwardPortalRequest({ method: 'GET', path: '/api/demo-console/state' },
    { webPort: 3002, adminToken: 'local-token', send })).status, 503);
  assert.equal((await forwardPortalRequest({ method: 'GET', path: '//evil.example' },
    { webPort: 3002, adminToken: 'local-token', send })).status, 400);
  assert.throws(() => startPortalRelay({ url: 'http://example.com/api/portal', token: 'a'.repeat(64), webPort: 3002 }));
});
