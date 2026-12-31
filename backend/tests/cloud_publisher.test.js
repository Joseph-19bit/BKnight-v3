const test = require('node:test');
const assert = require('node:assert/strict');
const { cloudSnapshot, createCloudPublisher, exhibition } = require('../bridge/cloud_publisher');

test('public radar works without AI, only during the selected session', () => {
  const target={x_mm:1000,y_mm:2200,speed_cms:-25}, frame={targets:[target,target],tsMs:Date.now()};
  const reports=[], show=exhibition(data=>reports.push(data));
  show.update('one',frame);
  show.start('one');
  frame.tsMs=Date.now()+2;
  show.update('other',frame);
  assert.equal(reports.length,0);
  show.update('one',frame,{state:'PRE_ALERT'});
  assert.equal(reports[0].state,'suspect');
  assert.equal(reports[0].targets.length,2);
  assert.equal(reports[0].status,'unavailable');
  show.stop();
  show.update('one',frame);
  assert.equal(reports.length,2);
  assert.equal(reports[1].sharing,false);
  const model={status:'scored',tsMs:1000,score:0.5};
  assert.equal(cloudSnapshot(model,frame,null,1010).score,undefined);
  frame.targets.pop();
  assert.equal(cloudSnapshot(model,frame,null,1010).score,0.5);
  assert.equal(cloudSnapshot(model,frame,null,5000).score,undefined);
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
