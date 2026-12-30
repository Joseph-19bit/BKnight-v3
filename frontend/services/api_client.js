/**
 * Nói chuyện với máy chủ BKnight trên máy tính trong nhà. Phiên đăng nhập nằm trong cookie HttpOnly nên trang web không đọc được.
 * Bản đám mây có tệp cùng giao diện: api_client.cloud.js. scripts/build-cloud-portal.js chép tệp đó vào chỗ này.
 */
let csrf = '';

export class ApiError extends Error { constructor(message, status, code) { super(message); this.status = status; this.code = code; } }

async function request(method, url, body) {
  let res;
  try {
    res = await fetch(url, { method, cache: 'no-store', headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(csrf ? { 'X-CSRF': csrf } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new ApiError('Không liên lạc được với máy chủ BKnight. Kiểm tra cửa sổ BKnight trên máy tính còn mở không.', 0, 'OFFLINE'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { if (data.code === 'LOGIN_REQUIRED') apiClient.onLoginNeeded(); throw new ApiError(data.error || 'Máy chủ báo lỗi ' + res.status + '.', res.status, data.code); }
  return data;
}
const remember = data => { csrf = data.csrf || ''; return data; };

/**
 * Luồng cập nhật trực tiếp. Trình duyệt chỉ cho khoảng 6 kết nối tới một máy chủ, nên nhiều thẻ dùng chung MỘT kết nối
 * qua SharedWorker. Trình duyệt không có SharedWorker (điện thoại Android) thì mở thẳng, và đóng lại khi thẻ bị ẩn lâu.
 */
function stream(handlers) {
  const onEvent = ({ type, data }) => {
    if (type === 'open') handlers.link('live'); else if (type === 'lost') handlers.link('lost'); else handlers[type]?.(data);
  };
  if (window.SharedWorker) {
    const worker = new SharedWorker('/frontend/services/stream_worker.js', { name: 'bknight-stream' });
    worker.port.onmessage = e => onEvent(e.data); worker.port.start();
    const beat = setInterval(() => worker.port.postMessage('here'), 5000); worker.port.postMessage('here');
    const bye = () => worker.port.postMessage('bye'); addEventListener('pagehide', bye); addEventListener('pageshow', e => { if (e.persisted) worker.port.postMessage('here'); });
    return { restart: () => worker.port.postMessage('restart'), stop: () => { clearInterval(beat); bye(); } };
  }
  let source, retry, hideTimer;
  const close = () => { clearTimeout(retry); source?.close(); source = null; };
  const open = () => {
    close(); source = new EventSource('/api/stream'); source.onopen = () => onEvent({ type: 'open' });
    for (const type of ['state', 'live', 'chat', 'log', 'storage-alert']) source.addEventListener(type, e => onEvent({ type, data: JSON.parse(e.data) }));
    source.onerror = () => { onEvent({ type: 'lost' }); if (source?.readyState === EventSource.CLOSED) { clearTimeout(retry); retry = setTimeout(open, 3000); } };
  };
  document.addEventListener('visibilitychange', () => { clearTimeout(hideTimer); if (document.hidden) hideTimer = setTimeout(close, 300000); else if (!source) open(); });
  open();
  return { restart: open, stop: close };
}

export const apiClient = {
  kind: 'local', onLoginNeeded() {},
  get: url => request('GET', url), post: (url, body = {}) => request('POST', url, body), put: (url, body) => request('PUT', url, body), del: (url, body) => request('DELETE', url, body),
  session: () => request('GET', '/api/auth/session').then(remember),
  setup: (pin, name) => request('POST', '/api/auth/setup', { pin, ...(name ? { name } : {}) }).then(remember),
  login: pin => request('POST', '/api/auth/login', { pin }).then(remember),
  changePin: (current, pin) => request('POST', '/api/auth/pin', { current, pin }).then(remember),
  logout: () => request('POST', '/api/auth/logout').finally(() => { csrf = ''; }),
  getState: roomId => request('GET', roomId ? '/api/state?roomId=' + encodeURIComponent(roomId) : '/api/state'),
  stream
};
