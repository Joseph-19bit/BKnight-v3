/** Đồ nghề dùng chung cho các bài thử: ESP32 giả, máy chủ Zalo giả, người ảo. */
const http = require('node:http');
const crypto = require('node:crypto');
const { hmac } = require('../../bridge/ingest');

const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, label = 'điều kiện', ms = 6000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await wait(15); } throw new Error('Quá giờ chờ: ' + label); }
/** Người ảo: đi 3 giây, té trong 0,6 giây tại (2, 3), rồi nằm yên. Trả về [x, y] theo mét. */
const faller = t => (t < 3 ? [2, 1 + 0.25 * t] : t < 3.6 ? [2, 1.75 + 2.1 * (t - 3)] : [2 + 0.004 * Math.sin(t * 7), 3]);
/** Đổi điểm trong phòng sang số đo LD2450, radar ở (2,5; 0) quay vào phòng. */
const asTarget = ([x, y], mountX = 2.5) => ({ x_mm: Math.round((x - mountX) * 1000), y_mm: Math.round(y * 1000), speed_cms: 0 });

/** ESP32 giả, nói được cả hai giao thức. outage(ms): không trả lời ai trong khoảng đó, nhưng vẫn đo và giữ bộ đệm như thật. */
async function fakeEsp({ token = 'ab'.repeat(32), protocol = 2, port = 0, host = '127.0.0.1', path = faller } = {}) {
  const born = Date.now(), ring = []; let seq = 0, silentUntil = 0, boot = crypto.randomInt(1, 1e9), asked = 0, frozen = false;
  const timer = setInterval(() => { if (frozen) return; const p = path((Date.now() - born) / 1000); ring.push({ seq: ++seq, at: Date.now(), t: (p ? (Array.isArray(p[0]) ? p : [p]) : []).map(q => asTarget(q)) }); if (ring.length > 24) ring.shift(); }, 100);
  const server = http.createServer((req, res) => {
    asked++;
    if (Date.now() < silentUntil) return req.socket.destroy();
    const url = new URL(req.url, 'http://x'), after = url.searchParams.get('after'), v2 = url.pathname === '/api/v2/frames' && protocol === 2;
    if (!v2 && url.pathname !== '/api/telemetry') { res.writeHead(404); return res.end(); }
    const [challenge, mac] = String(req.headers['x-radar-auth'] || '').split('.');
    if (mac !== hmac(token, v2 ? `frames:${challenge}:${after}` : 'request:' + challenge).toString('hex')) { res.writeHead(401); return res.end(); }
    if (!ring.length || Date.now() - ring.at(-1).at > 2000) { res.writeHead(503); return res.end(); }
    const now = Date.now(), n = Number(after) > seq ? 0 : Number(after);
    const body = v2 ? { v: 2, boot, now: now - born, last: seq, fw: '3.0.0', up: 1, rssi: -55, fps: 10, bad: 0, f: ring.filter(f => f.seq > n).map(f => [f.seq, now - f.at, ...f.t.flatMap(t => [t.x_mm, t.y_mm, t.speed_cms])]) } : { targets: ring.at(-1).t };
    const nonce = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', hmac(token, v2 ? 'radar-response-v2' : 'radar-response-v1'), nonce); c.setAAD(Buffer.from(challenge));
    const data = Buffer.concat([c.update(JSON.stringify(body)), c.final()]);
    res.writeHead(200); res.end(JSON.stringify({ nonce: nonce.toString('hex'), tag: c.getAuthTag().toString('hex'), data: data.toString('hex') }));
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(port, host, ok); });
  return { token, host, port: server.address().port, born, get asked() { return asked; }, outage: ms => { silentUntil = Date.now() + ms; server.closeAllConnections(); }, freeze: v => { frozen = v; }, reboot: () => { seq = 0; ring.length = 0; boot++; }, close: () => { clearInterval(timer); server.closeAllConnections(); server.close(); } };
}

/** Máy chủ giả đóng vai Zalo Bot Platform, theo tài liệu docs.zaloplatforms.com. mode: ok | down | badToken | busy (429) | error (500) */
async function fakeZalo() {
  const sent = [], state = { mode: 'ok', attempts: 0, hold: null }; let waiting = [], n = 0;
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', c => { raw += c; }); req.on('end', async () => {
      const method = req.url.split('/').pop(), body = JSON.parse(raw || '{}'), reply = (code, obj) => { if (!res.writableEnded) { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); } };
      if (state.mode === 'down') return req.socket.destroy();
      if (state.mode === 'badToken') return reply(401, { ok: false, error_code: 401, description: 'Unauthorized' });
      if (method === 'getMe') return reply(200, { ok: true, result: { account_name: 'bot.thu' } });
      if (method === 'getUpdates') { waiting.push(u => reply(200, { ok: true, result: u })); return; }
      state.attempts++;
      if (state.mode === 'busy') return reply(429, { ok: false, error_code: 429, description: 'Too many requests' });
      if (state.mode === 'error') return reply(500, { ok: false, error_code: 500, description: 'busy' });
      if (state.mode === 'reject') return reply(400, { ok: false, error_code: 400, description: 'Bad chat' });
      if (state.hold) await state.hold;
      sent.push({ ...body, at: Date.now() }); reply(200, { ok: true, result: { message_id: 'm' + sent.length } });
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { sent, state, url: 'http://127.0.0.1:' + server.address().port, to: chat => sent.filter(m => m.chat_id === chat),
    async say(chat, text, date = Date.now()) { const w = await until(() => waiting.shift(), 'bot hỏi tin mới'); w({ event_name: 'message.text.received', message: { message_id: 'u' + ++n, date, text, from: { id: chat, is_bot: false }, chat: { id: chat, chat_type: 'PRIVATE' } } }); },
    close: () => { server.closeAllConnections(); server.close(); } };
}

module.exports = { wait, until, faller, asTarget, fakeEsp, fakeZalo };
