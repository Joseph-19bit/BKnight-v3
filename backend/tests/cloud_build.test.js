const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
test('thư mục public/ khớp với mã nguồn giao diện hiện tại', t => {
  const { build } = require('../../scripts/build-cloud-portal'), out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pub-')), 'p'); t.after(() => fs.rmSync(path.dirname(out), { recursive: true, force: true })); build(out);
  const list = dir => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.relative(dir, path.join(e.parentPath, e.name))).sort(), real = path.join(__dirname, '../../public');
  // Giải nén đè lên bản 2.1 thì public/ còn vài tệp cũ vô hại, nên chỉ xét những tệp phải có.
  for (const f of list(out)) assert.ok(fs.existsSync(path.join(real, f)) && fs.readFileSync(path.join(real, f)).equals(fs.readFileSync(path.join(out, f))), f + ' đã cũ, chạy lại: node scripts/build-cloud-portal.js');
});
test('mọi tệp giao diện đúng cú pháp, và chỉ nạp những tệp có thật', () => {
  const root = path.join(__dirname, '../../frontend'), files = new Set(['app/main.js', 'services/api_client.cloud.js', 'services/stream_worker.js']);
  for (const f of files) {
    const text = fs.readFileSync(path.join(root, f), 'utf8'), r = require('node:child_process').spawnSync(process.execPath, ['--input-type=module', '--check'], { input: text, encoding: 'utf8' }); assert.equal(r.status, 0, f + '\n' + r.stderr);
    for (const [, target] of text.matchAll(/(?:from |import\()'(\.[^']+)'/g)) { const next = path.join(path.dirname(f), target); assert.ok(fs.existsSync(path.join(root, next)), `${f} nạp ${target} không có thật`); files.add(next); }
    assert.doesNotMatch(text, /innerHTML|outerHTML|insertAdjacentHTML|\beval\(|https?:\/\/(?!www\.w3\.org)/, f + ': không chèn HTML, không gọi ra ngoài');
  }
  assert.ok(files.size > 20);
});
