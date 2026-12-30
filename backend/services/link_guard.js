const { monoNow, toWall } = require('../config/clock');
const { FALL_TUNING: T } = require('../engine/fall_fsm');

/**
 * Canh trường hợp nguy hiểm nhất: đang nghi té thì radar im bặt (rút điện, rớt Wi-Fi) hoặc máy chủ sập.
 * Khi đó không thể biết người đó đã đứng dậy chưa, nên phải báo, và nói rõ là vì mất tín hiệu.
 */
class LinkGuard {
  constructor({ pipeline, repo }) { this.pipeline = pipeline; this.repo = repo; }

  check(now = monoNow()) {
    for (const m of this.pipeline.monitors.values()) {
      if (!m.lastFrameAt || now - m.lastFrameAt < T.GAP_KEEP_MS) continue;
      const s = m.fsm.suspicion();
      if (!s || s.evidence.score < T.SCORE_MIN) continue;
      const ctx = m.context();
      if (ctx?.device?.maintenance_until > Date.now()) continue;
      const suspicion = { point: s.point, trail: s.trail, evidence: s.evidence, fellAt: toWall(s.spikeAt + m.engineOffset), simulated: m.simulated };
      m.fsm.cancelSuspicion(m.fsm.lastTick); m.saveSuspicion();
      this.pipeline.alertAfterBlackout(m.roomId, suspicion, 'LINK_LOST_SUSPECT');
    }
  }

  /** Lúc khởi động: nếu lần chạy trước tắt giữa lúc đếm ngược và chưa quá lâu thì báo ngay. */
  recover(nowMs = Date.now()) {
    for (const s of this.repo.takeSuspicions()) {
      if (nowMs - s.updatedAt > 6 * 3600000 || this.repo.getActiveEvent(s.roomId)) continue;
      this.pipeline.alertAfterBlackout(s.roomId, s, 'RESTART_SUSPECT', nowMs);
    }
  }
}
module.exports = { LinkGuard };
