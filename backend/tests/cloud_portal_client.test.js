const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('cloud portal client authenticates and relays requests without browser tokens', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../../public/frontend/services/api_client.js'));
  const client = await import('data:text/javascript;base64,' + source.toString('base64'));
  const original = global.fetch, calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ url, body: options.body && JSON.parse(options.body) });
    const data = url.includes('action=result') ? { done: true, status: 200, body: { room: { id: 'room-01' } } }
      : options.body && JSON.parse(options.body).action === 'request' ? { id: 'test' } : { ok: true };
    return { ok: true, json: async () => data };
  };
  try {
    await client.apiClient.loginAdmin('test-password');
    assert.equal(client.apiClient.getAdminToken(), '');
    assert.equal((await client.apiClient.getState('room-01')).room.id, 'room-01');
    assert.equal(calls[0].body.action, 'login');
    assert.equal(calls[1].body.path, '/api/state?roomId=room-01');
    assert.equal(calls[1].body.method, 'GET');
  } finally { global.fetch = original; }
});
