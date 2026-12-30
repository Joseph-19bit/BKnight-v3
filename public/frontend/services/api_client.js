/**
 * Bản đám mây của api_client.js: cùng tên hàm, nhưng mọi yêu cầu đi qua /api/portal rồi máy tính ở nhà tự lấy về xử lý.
 * Không có luồng trực tiếp nên hỏi lại mỗi 5 giây. Mã phiên nằm trong cookie HttpOnly.
 */
const demo = new URLSearchParams(globalThis.location?.search || '').get('mode') === 'demo';
export class ApiError extends Error { constructor(message, status, code) { super(message); this.status = status; this.code = code; } }

async function portal(payload) {
  const res = await fetch('/api/portal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }).catch(() => { throw new ApiError('Không có Internet. Hãy kiểm tra mạng của điện thoại.', 0, 'OFFLINE'); });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { if (payload.action !== 'login') apiClient.onLoginNeeded(); throw new ApiError(payload.action === 'login' ? 'Khóa quản trị chưa đúng.' : 'Phiên đã hết hạn. Hãy đăng nhập lại.', 401, 'LOGIN_REQUIRED'); }
  if (!res.ok) throw new ApiError(res.status === 429 ? 'Thao tác quá nhanh. Hãy đợi một phút.' : data.error || 'Bản đám mây đang gặp sự cố. Hãy thử lại sau.', res.status);
  return data;
}
async function relay(method, path, body) {
  if (demo) path = path.replace(/^\/api\//, '/api/demo-console/');
  const { id } = await portal({ action: 'request', method, path, ...(method === 'GET' || body === undefined ? {} : { body }) });
  for (const until = Date.now() + 25000; Date.now() < until;) {
    const res = await fetch('/api/portal?action=result&id=' + id, { cache: 'no-store' }), data = await res.json().catch(() => ({}));
    if (res.ok && data.done) { if (data.status >= 400) throw new ApiError(data.body?.error || 'Máy tính ở nhà báo lỗi.', data.status, data.body?.code); return data.body; }
    if (!res.ok && res.status !== 503) break;
    await new Promise(done => setTimeout(done, 500));
  }
  throw new ApiError('Máy tính ở nhà không trả lời. Có thể máy đã tắt hoặc mất Internet.', 504, 'HOME_OFFLINE');
}
function stream(handlers) {
  let timer, stopped = false;
  const tick = async () => {
    if (stopped) return;
    if (!document.hidden) { try { const state = await apiClient.getState(); handlers.link('live'); handlers.state(state); } catch (err) { if (err.code !== 'LOGIN_REQUIRED') handlers.link('lost'); } }
    timer = setTimeout(tick, 5000);
  };
  timer = setTimeout(tick, 5000);
  return { restart() {}, stop() { stopped = true; clearTimeout(timer); } };
}
export const apiClient = {
  kind: demo ? 'cloud-demo' : 'cloud', onLoginNeeded() {},
  get: url => relay('GET', url), post: (url, body = {}) => relay('POST', url, body), put: (url, body) => relay('PUT', url, body), del: (url, body) => relay('DELETE', url, body),
  session: async () => { const s = await fetch('/api/portal?action=session', { cache: 'no-store' }).then(r => r.json()); return { authenticated: s.authenticated, role: s.authenticated ? 'ADMIN' : 'GUEST', needSetup: false }; },
  login: async password => { await portal({ action: 'login', password }); return { role: 'ADMIN' }; },
  logout: () => portal({ action: 'logout' }),
  // Hỏi lại mỗi 5 giây, nên dữ liệu cũ tới 20 giây vẫn coi là mới.
  getState: async roomId => ({ ...await relay('GET', roomId ? '/api/state?roomId=' + encodeURIComponent(roomId) : '/api/state'), staleMs: 20000 }),
  stream,
  loginAdmin: password => apiClient.login(password), getAdminToken: () => '' // trang web không bao giờ giữ token
};
