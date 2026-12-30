const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { validTelemetry, radarAuth, decryptTelemetry, hmac } = require('../bridge/ingest');

test('radar bridge accepts bounded target frames and rejects malformed data', () => {
  const target = { x_mm: -350, y_mm: 1800, speed_cms: 25 };
  assert.equal(validTelemetry({ targets: [] }), true);
  assert.equal(validTelemetry({ targets: [target] }), true);
  assert.equal(Boolean(validTelemetry({ targets: [target, target, target, target] })), false);
  assert.equal(Boolean(validTelemetry({ targets: [{ ...target, x_mm: '350' }] })), false);
  assert.equal(Boolean(validTelemetry({ targets: [{ ...target, y_mm: Infinity }] })), false);
  assert.equal(Boolean(validTelemetry({ targets: null })), false);
});

test('radar response is authenticated and bound to the request', () => {
  const token = 'test-key', challenge = '0123456789abcdef0123456789abcdef';
  const frame = { targets: [{ x_mm: 10, y_mm: 20, speed_cms: -3 }] };
  const nonce = Buffer.alloc(12, 1);
  const cipher = crypto.createCipheriv('aes-256-gcm', hmac(token, 'radar-response-v1'), nonce);
  cipher.setAAD(Buffer.from(challenge));
  const data = Buffer.concat([cipher.update(JSON.stringify(frame)), cipher.final()]);
  const envelope = { nonce: nonce.toString('hex'), tag: cipher.getAuthTag().toString('hex'), data: data.toString('hex') };
  assert.equal(radarAuth(token, challenge).length, 97);
  assert.deepEqual(decryptTelemetry(envelope, token, challenge), frame);
  assert.throws(() => decryptTelemetry(envelope, token, 'different'));
  assert.throws(() => decryptTelemetry({ ...envelope, tag: '0'.repeat(32) }, token, challenge));
});

test('hardware dashboard hides and rejects simulation', async () => {
  process.env.NODE_ENV = 'development';
  process.env.DEMO_MODE = 'true';
  const { createAppServer } = require('../app/server');
  const app = createAppServer({ dbPath: ':memory:', hardwareMode: true });
  await app.start(0);
  const url = 'http://127.0.0.1:' + app.server.address().port;
  try {
    // THAY ĐỔI CÓ CHỦ ĐÍCH ở bản 3.0: chưa đăng nhập thì không xem được gì (bản 2.1 lộ số điện thoại và địa chỉ).
    assert.equal((await fetch(url + '/api/state')).status, 403);
    const state = await (await fetch(url + '/api/state', { headers: { Authorization: 'Bearer ' + require('../config/auth').createAdminToken() } })).json();
    assert.equal(state.demoEnabled, false);
    assert.equal(state.hardwareMode, true);
    assert.equal((await fetch(url + '/api/demo/telemetry', { method: 'POST' })).status, 404);
  } finally { await app.close(); }
});
