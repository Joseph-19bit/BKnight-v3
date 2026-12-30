const fs = require('node:fs');
const path = require('node:path');

/**
 * Nhật ký gọn, có mức độ, tự xoay vòng (3 tệp, mỗi tệp 1 MB) trong .local/logs. Tự che token và khóa trước khi ghi.
 * Đặt LOG_LEVEL=debug trong .env để xem nhiều hơn.
 */
const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };
const MAX_BYTES = 1024 * 1024;
let file = null;

const mask = text => String(text)
  .replace(/\/bot[^/\s]+\//g, '/bot***/').replace(/(Bearer|access_token["':= ]+)\s*[\w.~+/-]+/gi, '$1 ***')
  .replace(/\b[0-9a-f]{40,}\b/gi, '***').replace(/\b\d{6,}:[\w-]{20,}\b/g, '***');

function write(level, args) {
  if (LEVELS[level] > (LEVELS[process.env.LOG_LEVEL] ?? LEVELS.info)) return;
  const line = mask(args.map(a => (a instanceof Error ? a.message : typeof a === 'object' ? JSON.stringify(a) : a)).join(' '));
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(line);
  if (!file) return;
  try {
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_BYTES) { for (const n of [2, 1]) if (fs.existsSync(`${file}.${n}`)) fs.renameSync(`${file}.${n}`, `${file}.${n + 1}`); fs.renameSync(file, file + '.1'); }
    fs.appendFileSync(file, `${new Date().toISOString()} ${level.toUpperCase()} ${line}\n`);
  } catch { /* đĩa đầy: không để việc ghi nhật ký làm hỏng việc khác */ }
}

module.exports = {
  toFile(target) { file = target; try { fs.mkdirSync(path.dirname(target), { recursive: true }); } catch { file = null; } },
  error: (...a) => write('error', a), warn: (...a) => write('warn', a), info: (...a) => write('info', a), debug: (...a) => write('debug', a), mask
};
