const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { ROOT } = require('../config/secrets');
const { SECURITY_HEADERS } = require('../routes/http');

const FRONTEND = path.join(ROOT, 'frontend'), UIUX = path.join(ROOT, 'ui-ux');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };

/** Chỉ phục vụ tệp trong frontend/ và ui-ux/. Ảnh nền phòng cần đăng nhập nên đi qua API, không nằm ở đây. */
function locate(urlPath) {
  let clean; try { clean = decodeURIComponent(urlPath.split('?')[0]); } catch { return null; }
  if (clean === '/' || clean === '/index.html') return path.join(FRONTEND, 'pages', 'index.html');
  if (clean === '/manifest.webmanifest') return path.join(UIUX, 'assets', 'manifest.webmanifest');
  if (!/^\/(frontend|ui-ux)\//.test(clean) || clean.includes('\0')) return null;
  const file = path.resolve(ROOT, '.' + clean);
  return [FRONTEND, UIUX].some(dir => file.startsWith(dir + path.sep)) && TYPES[path.extname(file).toLowerCase()] ? file : null;
}

const cache = new Map(); // đường dẫn → { mtime, etag, raw, gz }
function serveStatic(req, res) {
  const plain = (status, text) => { res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' }); res.end(text); };
  if (!['GET', 'HEAD'].includes(req.method)) return plain(405, 'Không hỗ trợ.');
  const file = locate(req.url);
  fs.stat(file || '', (err, stat) => {
    if (!file || err || !stat.isFile()) return plain(404, 'Không có trang này.');
    let item = cache.get(file);
    if (!item || item.mtime !== stat.mtimeMs) {
      try { item = { mtime: stat.mtimeMs, etag: `"${stat.size.toString(36)}-${Math.round(stat.mtimeMs).toString(36)}"`, raw: fs.readFileSync(file) }; } catch { return plain(500, 'Không đọc được tệp.'); }
      if (/\.(html|js|css|svg|webmanifest)$/.test(file)) item.gz = zlib.gzipSync(item.raw);
      cache.set(file, item);
    }
    const headers = { ...SECURITY_HEADERS, 'Content-Type': TYPES[path.extname(file).toLowerCase()], ETag: item.etag, 'Cache-Control': file.endsWith('.woff2') ? 'public, max-age=604800' : 'no-cache', Vary: 'Accept-Encoding' };
    if (req.headers['if-none-match'] === item.etag) { res.writeHead(304, headers); return res.end(); }
    const zipped = item.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || ''), body = zipped ? item.gz : item.raw;
    res.writeHead(200, { ...headers, ...(zipped ? { 'Content-Encoding': 'gzip' } : {}), 'Content-Length': body.length }); res.end(req.method === 'HEAD' ? undefined : body);
  });
}
module.exports = { serveStatic, locate };
