/**
 * Chạy liền 24 giờ dữ liệu radar (giả lập, tua nhanh) qua đúng máy chủ thật, để xem bộ nhớ có tăng dần không.
 * Dùng: node --expose-gc scripts/kiem-thu/chay_dai.js [số giờ]
 */
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.DEMO_MODE = 'false'; process.env.LOG_LEVEL = 'error';
const { createAppServer } = require('../../backend/app/server'), { monoNow } = require('../../backend/config/clock');
const hours = Number(process.argv[2] || 24), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-dai-'));
(async () => {
  const app = createAppServer({ dbPath: path.join(dir, 'a.db'), hardwareMode: true, botOptions: false, seedDemo: true }), rooms = ['room-01', 'room-02']; await app.start(0);
  app.db.exec("UPDATE devices SET provisioned = 1 WHERE room_id IN ('room-01', 'room-02')"); app.pipeline.refresh();
  let clock = monoNow(), events = 0; const heap = [], began = Date.now();
  for (let hour = 0; hour < hours; hour++) {
    for (let i = 0; i < 36000; i++, clock += 100) {
      const s = i / 10;
      rooms.forEach((roomId, k) => {
        const t = s % 1800, falling = k === hour % 2 && t > 985 && t < 1040, p = falling ? (t < 1000 ? [2, 1.2 - 0.03 * (1000 - t)] : t < 1000.6 ? [2, 1.2 + 2.1 * (t - 1000)] : [2 + 0.004 * Math.sin(s * 7), 2.46]) : t > 1040 ? null : [2 + 1.2 * Math.sin(s * 0.25 + k), 2 + 1 * Math.cos(s * 0.25 + k)];
        app.pipeline.ingestFrame({ roomId, tsMs: clock, targets: p ? [{ x_mm: Math.round((p[0] - 2.5) * 1000), y_mm: Math.round(p[1] * 1000), speed_cms: 0 }] : [] });
      });
      if (i % 6000 === 5999) { for (const r of rooms) { const e = app.repo.getActiveEvent(r); if (e) { events++; app.repo.updateEventStatus(e.id, 'RESOLVED', { resolvedAt: Date.now() }); app.pipeline.fsmFor(r).resolve?.(); app.pipeline.fsmFor(r).reset?.(); } } await new Promise(r => setImmediate(r)); }
    }
    app.routines.tick?.(); globalThis.gc?.(); heap.push(process.memoryUsage().heapUsed / 1e6); console.log(`giờ ${hour + 1}: bộ nhớ ${heap.at(-1).toFixed(1)} MB, tổng tiến trình ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB, ${events} cảnh báo`);
  }
  const first = heap[1] ?? heap[0], last = heap.at(-1); console.log(`Xong ${hours} giờ dữ liệu trong ${((Date.now() - began) / 1000).toFixed(0)} giây. Bộ nhớ sau giờ thứ hai ${first.toFixed(1)} MB, cuối cùng ${last.toFixed(1)} MB. Tệp dữ liệu ${(fs.statSync(path.join(dir, 'a.db')).size / 1e6).toFixed(1)} MB.`);
  await app.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exitCode = last > first + 8 ? 1 : 0; if (process.exitCode) console.log('CẢNH BÁO: bộ nhớ tăng dần.');
})();
