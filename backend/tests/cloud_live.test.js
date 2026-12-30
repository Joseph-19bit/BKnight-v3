const test = require('node:test');
const assert = require('node:assert/strict');
const { createLiveHandler } = require('../cloud/live');

test('Vercel KV environment names work with the Redis integration', async () => {
  let authorization, status;
  const handler = createLiveHandler({ KV_REST_API_URL: 'https://example.com', KV_REST_API_TOKEN: 'test-token' },
    async (_url, options) => {
      authorization = options.headers.Authorization;
      return { ok: true, json: async () => ({ result: null }) };
    });
  const res = { setHeader() {}, status(n) { status = n; return this; }, json() {} };
  await handler({ method: 'GET', headers: {} }, res);
  assert.equal(status, 200);
  assert.equal(authorization, 'Bearer test-token');
});

test('cloud endpoint authenticates writes, sanitizes data, and expires stale state', async () => {
  let now = 1700000000000, stored = null, calls = 0;
  const token = 'a'.repeat(32);
  const handler = createLiveHandler({ CLOUD_INGEST_TOKEN: token, UPSTASH_REDIS_REST_URL: 'https://example.com',
    UPSTASH_REDIS_REST_TOKEN: 'storage-test' }, async (_url, options) => {
    calls++;
    const [command, key, value, expiry, seconds] = JSON.parse(options.body);
    assert.equal(key, 'opc:radar:live:v1');
    if (command === 'SET') {
      assert.equal(expiry, 'EX');
      assert.equal(seconds, '120');
      stored = value;
    }
    return { ok: true, json: async () => ({ result: command === 'SET' ? 'OK' : stored }) };
  }, () => now);
  async function invoke(method, body, authorization) {
    let status, data;
    const res = { setHeader() {}, status(n) { status = n; return this; }, json(value) { data = value; } };
    await handler({ method, body, headers: { 'content-type': 'application/json', authorization } }, res);
    return { status, data };
  }
  const frame = { tsMs: now, status: 'scored', score: 0.9, suspected: true, xMm: 100, yMm: 200,
    lastWarning: { tsMs: now - 1000, score: 0.95, secret: 'omit' }, secret: 'omit' };
  assert.equal((await invoke('POST', frame, 'Bearer wrong')).status, 401);
  assert.equal((await invoke('POST', { ...frame, score: 2 }, 'Bearer ' + token)).status, 400);
  assert.equal((await invoke('POST', { ...frame, lastWarning: { tsMs: now, score: 2 } }, 'Bearer ' + token)).status, 400);
  assert.equal(calls, 0);
  assert.equal((await invoke('POST', frame, 'Bearer ' + token)).status, 200);
  const fresh = await invoke('GET');
  assert.equal(fresh.data.stale, false);
  assert.equal(fresh.data.live.secret, undefined);
  assert.deepEqual(fresh.data.live.lastWarning, { tsMs: now - 1000, score: 0.95 });
  assert.equal(fresh.data.live.receivedAt, now);
  now += 10001;
  assert.equal((await invoke('GET')).data.stale, true);
});
