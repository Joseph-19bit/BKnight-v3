const test = require('node:test');
const assert = require('node:assert/strict');
const { ModelShadow } = require('../bridge/model_shadow');

test('trial records one warning per crossing and rejects stale results', () => {
  const model = Object.assign(Object.create(ModelShadow.prototype), {
    state: { threshold: 0.9 }, active: true, resetAt: 100, scores: [], warnings: [], wasSuspected: false
  });
  const score = (tsMs, suspected) => model.receive({ status: 'scored', tsMs, suspected, score: suspected ? 0.95 : 0.1 });
  score(90, true);
  score(100, true);
  score(200, true);
  score(300, false);
  score(400, true);
  assert.deepEqual(model.warnings.map(w => w.tsMs), [400, 100]);
  assert.equal(model.scores.length, 4);
});
