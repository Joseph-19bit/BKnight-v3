const test = require('node:test');
const assert = require('node:assert/strict');
const { cloudSnapshot, createCloudPublisher } = require('../bridge/cloud_publisher');

test('only fresh single-target scores are published', () => {
  const target = { x_mm: 1, y_mm: 2, speed_cms: 3 };
  const model = { status: 'scored', tsMs: 1000, score: 0.8, threshold: 0.7, suspected: true, xMm: 1, yMm: 2, speedCms: 3 };
  // THAY ĐỔI CÓ CHỦ ĐÍCH ở bản 3.0: bản đám mây không công khai vị trí, trừ khi gia đình bật riêng.
  assert.deepEqual(cloudSnapshot(model, [target], 1200), { tsMs: 1000, status: 'scored', threshold: 0.7, score: 0.8, suspected: true });
  assert.deepEqual(cloudSnapshot(model, [target], 1200, { position: true }), {
    tsMs: 1000, status: 'scored', threshold: 0.7, score: 0.8, suspected: true, xMm: 1, yMm: 2, speedCms: 3
  });
  assert.equal(cloudSnapshot(model, [target], 5000).status, 'waiting');
  assert.equal(cloudSnapshot(model, [target, target], 1200).score, undefined);
  assert.equal(cloudSnapshot(null, [], 1200).status, 'unavailable');
  assert.deepEqual(cloudSnapshot({ ...model, warnings: [{ tsMs: 1050, score: 0.9 }] }, [], 1200).lastWarning,
    { tsMs: 1050, score: 0.9 });
});

test('publishing is opt-in, HTTPS-only and rate limited', async () => {
  assert.equal(createCloudPublisher(), null);
  assert.throws(() => createCloudPublisher('http://example.com/api/live', 'a'.repeat(32)));
  assert.throws(() => createCloudPublisher('https://example.com/api/live', 'short'));
  const calls = [];
  const publish = createCloudPublisher('https://example.com/api/live', 'a'.repeat(32), async (url, options) => {
    calls.push({ url, options });
    return { ok: true };
  });
  await publish({ status: 'waiting' });
  await publish({ status: 'waiting' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.redirect, 'error');
});
