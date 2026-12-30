const { SECURITY_HEADERS } = require('../routes/http');

const SLOW_BYTES = 256 * 1024, STUCK_BYTES = 2 * 1024 * 1024;

/**
 * Các trang web đang mở, nhận cập nhật qua SSE. Có nhịp giữ kết nối, và không để một trình duyệt chậm làm phình bộ nhớ:
 * chậm thì bỏ bớt vị trí trung gian, kẹt hẳn thì ngắt (trình duyệt tự nối lại và lấy trạng thái mới).
 */
class LiveHub {
  constructor({ snapshot, stillAllowed }) { Object.assign(this, { snapshot, stillAllowed }); this.clients = new Map(); this.sequence = 0; }
  get size() { return this.clients.size; }

  open(req, res, me) {
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n' + this.frame('state', this.snapshot(me)));
    this.clients.set(res, me);
    const gone = () => this.clients.delete(res);
    req.on('close', gone); res.on?.('error', gone);
  }
  frame(event, payload) { return `id: ${++this.sequence}\nevent: ${event}\ndata: ${JSON.stringify(payload)}\n\n`; }

  send(event, payload) {
    if (!this.clients.size) return;
    const text = this.frame(event, payload);
    for (const [res, me] of this.clients) {
      if ((event === 'log' || event === 'chat') && me.role !== 'ADMIN') continue;
      const waiting = res.writableLength || 0;
      if (waiting > STUCK_BYTES) { this.clients.delete(res); res.destroy?.(); continue; }
      if (waiting > SLOW_BYTES && event === 'live') continue;
      try { res.write(text); } catch { this.clients.delete(res); }
    }
  }
  start() { this.timer = setInterval(() => this.beat(), 15000); this.timer.unref(); }
  beat() {
    for (const [res, me] of this.clients) {
      if (!this.stillAllowed(me)) { this.clients.delete(res); res.end(); continue; } // phiên đã bị thu hồi
      try { res.write(': con song\n\n'); } catch { this.clients.delete(res); }
    }
  }
  stop() { clearInterval(this.timer); for (const res of this.clients.keys()) res.end(); this.clients.clear(); }
}
module.exports = { LiveHub };
