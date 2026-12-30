const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const LOCAL_DIR = path.join(ROOT, '.local');
const FILE = path.join(LOCAL_DIR, 'secrets.json');

/** Ghi tệp trọn vẹn: ghi ra tệp tạm rồi đổi tên, để mất điện giữa chừng không làm hỏng tệp cũ. */
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(temp, file);
}
function readJson(file, fallback = {}) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw new Error(`Không đọc được tệp ${path.basename(file)}. Tệp có thể bị sửa sai, hãy xóa nó rồi cấu hình lại.`);
  }
}

/** Token của Zalo Bot nhập trên web được cất ở đây, không bao giờ gửi ngược ra trình duyệt. */
const getSecret = name => readJson(FILE)[name] || '';
function setSecret(name, value) {
  const all = readJson(FILE);
  if (value) all[name] = value; else delete all[name];
  writeJson(FILE, all);
}

module.exports = { ROOT, LOCAL_DIR, writeJson, readJson, getSecret, setSecret };
