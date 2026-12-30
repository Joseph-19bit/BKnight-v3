const crypto = require('node:crypto');
const { identify, demoEnabled } = require('../config/auth');
const { readBody, sendJson, hostAllowed, sameOrigin, RateLimiter } = require('./http');
const { AppError, check } = require('./validate');
const log = require('../services/logger');

const RANK = { PUBLIC: 0, FAMILY: 1, ADMIN: 2 };
const NEED = { FAMILY: 'Hãy đăng nhập để tiếp tục.', ADMIN: 'Việc này chỉ người quản lý làm được. Hãy đăng nhập bằng mã PIN của người quản lý.' };

/**
 * Bảng mọi đường API. Mỗi dòng: method, path (:id là tham số), role, handler, và tùy chọn body (khuôn kiểm tra), limit (byte), demoOnly.
 * role: PUBLIC ai cũng gọi được, FAMILY đã đăng nhập, ADMIN người quản lý, DEVICE thiết bị có khóa (hoặc người quản lý).
 */
function collectRoutes(app) {
  return ['auth', 'state', 'events', 'rooms', 'caregivers', 'devices', 'zalo', 'demo', 'data'].flatMap(name => require('./' + name + '_routes')(app));
}
function compile(path) {
  const names = [], source = path.replace(/:(\w+)/g, (_, n) => { names.push(n); return '([\\w%.-]{1,120})'; });
  const pattern = new RegExp('^' + source + '$');
  return pathname => { const m = pathname.match(pattern); return m && Object.fromEntries(names.map((n, i) => { try { return [n, decodeURIComponent(m[i + 1])]; } catch { return [n, '']; } })); };
}
const sameText = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function createApiRouter(app) {
  const routes = collectRoutes(app).map(r => ({ limit: 64 * 1024, ...r, match: compile(r.path) }));
  const writes = new RateLimiter(1200, 60000);

  async function handleApi(req, res) {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { throw new AppError(400, 'Địa chỉ không hợp lệ.'); }
    if (!hostAllowed(req)) throw new AppError(403, 'Tên máy này chưa được phép. Hãy mở bằng địa chỉ IP, hoặc thêm vào ALLOWED_HOSTS trong tệp .env.');
    const found = routes.map(r => ({ route: r, params: r.match(url.pathname) })).filter(x => x.params), hit = found.find(x => x.route.method === req.method);
    if (hit?.route.demoOnly && (app.hardwareMode || !demoEnabled())) throw new AppError(404, 'Chế độ mô phỏng chưa bật.');

    const me = identify(app.repo, req);
    if (!hit) { if (!me) throw new AppError(403, NEED.FAMILY, 'LOGIN_REQUIRED'); throw new AppError(found.length ? 405 : 404, 'Không có chức năng này.'); }
    const { route, params } = hit;
    if (route.role === 'DEVICE') {
      const token = process.env.RADAR_DEVICE_TOKEN, given = req.headers.authorization || '';
      if (!(token && sameText(given, 'Bearer ' + token)) && me?.role !== 'ADMIN') throw new AppError(403, 'Thiết bị chưa được phép.');
    } else if (RANK[me?.role || 'PUBLIC'] < RANK[route.role]) throw new AppError(403, NEED[route.role], me ? 'ADMIN_REQUIRED' : 'LOGIN_REQUIRED');

    if (req.method !== 'GET') {
      if (!sameOrigin(req)) throw new AppError(403, 'Yêu cầu tới từ một trang web khác nên bị chặn.');
      if (me?.via === 'cookie' && !route.noCsrf && !sameText(req.headers['x-csrf'] || '', me.csrf)) throw new AppError(403, 'Phiên làm việc đã cũ. Hãy tải lại trang.', 'CSRF');
      if (writes.add(req.socket?.remoteAddress || 'local') > writes.limit && !route.fast) throw new AppError(429, 'Bạn thao tác quá nhanh. Hãy đợi một phút.');
    }
    const { body, raw } = req.method === 'GET' ? { body: {}, raw: '' } : await readBody(req, route.limit);
    const input = route.body ? check(body, typeof route.body === 'function' ? route.body(params) : route.body) : body;
    const result = await route.handler({ req, res, url, params, query: url.searchParams, body: input, raw, me });
    if (result !== undefined && !res.headersSent) sendJson(res, 200, { ok: true, ...result });
  }

  const handler = (req, res) => handleApi(req, res).catch(err => {
    // Lỗi do repo ném ra là câu tiếng Việt dành cho người dùng; lỗi lập trình thì không cho lộ ra ngoài.
    const known = err instanceof AppError || err.constructor === Error, full = /database or disk is full|SQLITE_FULL/i.test(err.message), status = full ? 507 : err.status || (known && !err.code?.startsWith?.('ERR_') ? 400 : 500);
    if (status >= 500) log.error('API', req.method, String(req.url).split('?')[0], err.stack || err.message);
    if (res.headersSent) return res.end?.();
    if (status === 413 && res.once) res.once('finish', () => req.destroy());
    sendJson(res, status, { ok: false, error: full ? 'Ổ đĩa đã đầy nên không lưu được. Hãy xóa bớt tệp trên máy tính rồi thử lại.' : status === 500 ? 'Máy chủ gặp lỗi. Hãy thử lại; nếu vẫn lỗi, tắt và mở lại BKnight.' : err.message, ...(typeof err.code === 'string' && err instanceof AppError ? { code: err.code } : {}) });
  });
  handler.routes = routes;
  return handler;
}

module.exports = { createApiRouter, collectRoutes, RANK };
