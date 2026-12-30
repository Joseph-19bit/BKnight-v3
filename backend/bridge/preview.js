const { FallStateMachine } = require('../engine/fall_fsm');
const { SLA_PRESETS } = require('../config/constants');

/** Chạy một cú ngã mẫu qua đúng thuật toán đang dùng, không đụng tới dữ liệu thật và không gửi tin. */
function previewAlert({ lostAfterFall = false, others = 0 } = {}) {
  const fsm = new FallStateMachine();
  for (let ms = 0; ms <= 20000; ms += 100) {
    const t = ms / 1000, y = t < 3.5 ? 1 + 0.3 * t : t < 4.1 ? 2.05 + 1.2 * (1 - Math.cos(Math.PI * (t - 3.5) / 0.6)) / 2 : 3.25;
    const detections = lostAfterFall && t > 4.6 ? [] : [{ x: 2.5, y, speedMps: 0 }];
    for (let i = 0; i < others; i++) detections.push({ x: 0.8 + i * 3.4, y: 0.9 + 0.05 * Math.sin(t), speedMps: 0 });
    const r = fsm.evaluate({ nowMs: 1e6 + ms, detections, sla: SLA_PRESETS.live });
    if (r.triggerAlert) return { simulated: true, alert: true, elapsedMs: ms - 3500, eventType: r.eventType };
  }
  return { simulated: true, alert: false };
}
module.exports = { previewAlert };
