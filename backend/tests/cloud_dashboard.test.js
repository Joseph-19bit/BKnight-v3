const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('dashboard distinguishes live suspicion, history and stale data', () => {
  const nodes = new Map();
  const document = { getElementById(id) {
    if (!nodes.has(id)) nodes.set(id, { classList: { toggle() {} }, setAttribute(k, v) { this[k] = v; } });
    return nodes.get(id);
  } };
  const context = vm.createContext({ document, Date, AbortSignal, fetch: () => new Promise(() => {}), setTimeout() {} });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../public/dashboard.js'), 'utf8'), context);
  vm.runInContext(`render({status:'scored',score:0.95,suspected:true,xMm:100,yMm:200,
    lastWarning:{tsMs:123,score:0.95}}, false)`, context);
  assert.match(nodes.get('assessment').textContent, /nghi ngờ/);
  assert.equal(nodes.get('target').visibility, 'visible');
  assert.equal(nodes.get('last-warning').hidden, false);
  vm.runInContext(`render({status:'scored',score:0,suspected:false,lastWarning:{tsMs:123,score:0.95}}, false)`, context);
  assert.equal(nodes.get('score').textContent, '0.000');
  assert.doesNotMatch(nodes.get('assessment').textContent, /Cảnh báo thử nghiệm/);
  assert.equal(nodes.get('last-warning').hidden, false);
  vm.runInContext(`render({status:'scored',score:0.95,suspected:true,xMm:100,yMm:200}, true)`, context);
  assert.equal(nodes.get('score').textContent, '—');
  assert.equal(nodes.get('target').visibility, 'hidden');
  assert.equal(nodes.get('last-warning').hidden, true);
});
