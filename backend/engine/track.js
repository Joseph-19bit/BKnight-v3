const { FSM_STATES, ZONE_TYPES } = require('../config/constants');
const { T } = require('./tuning');
const { dist, median, center, quantile } = require('./geometry');

/** Một người đang được theo dõi: lịch sử vị trí, các đặc trưng chuyển động, và đồng hồ nghi té riêng. */
class Track {
  constructor(id, det, nowMs, bornZoneType) {
    this.id = id; this.bornAt = nowMs; this.bornInIgnore = bornZoneType === ZONE_TYPES.IGNORE_ZONE;
    this.samples = []; this.history = []; this.trail = []; this.point = { x: det.x, y: det.y }; this.origin = { x: det.x, y: det.y };
    this.range = 0; this.hits = 0; this.confirmed = false; this.stillSince = null; this.slowFallAt = null;
    this.peak = 0; this.speed = 0; this.clear();
    this.push(det, nowMs);
  }

  /** Xóa mọi nghi ngờ, vẫn giữ người đó trên bản đồ. */
  clear() {
    this.state = FSM_STATES.NORMAL; this.spikeAt = null; this.preAt = null; this.anchor = null; this.evidence = null;
    this.companionNear = false; this.movingSince = null; this.mergedLoss = false; this.blindMs = 0;
  }
  /** Bắt đầu lại từ đầu sau khi người thân đóng cảnh báo: vận tốc cũ không được tính tiếp. */
  forget() { this.clear(); this.slowFallAt = null; this.stillSince = null; this.samples = []; this.history = []; }

  push(det, nowMs) {
    const last = this.samples.at(-1);
    // Đứt quãng quá 0,6 giây thì bắt đầu đoạn mới: không tính vận tốc bắc cầu qua chỗ mất tín hiệu.
    const seg = last && nowMs - last.tsMs <= 600 ? last.seg : nowMs;
    const sample = { x: det.x, y: det.y, tsMs: nowMs, seg, doppler: Math.abs(det.speedMps || 0) };
    this.samples.push(sample); this.samples = this.samples.filter(s => nowMs - s.tsMs <= T.WINDOW_MS);
    this.history.push(sample); if (nowMs - this.history[0].tsMs > T.HISTORY_MS + 1000) this.history = this.history.filter(s => nowMs - s.tsMs <= T.HISTORY_MS);
    this.hits++; this.lastSeen = nowMs;
    const n = this.samples.length;
    // Trung vị 3 điểm: một khung nhảy tọa độ không làm tăng vận tốc.
    const same = this.samples.slice(-3).filter(s => s.seg === seg), smooth = center(same.length === 2 ? same.slice(-1) : same);
    sample.sx = smooth.x; sample.sy = smooth.y;
    const alpha = last && nowMs - last.tsMs < 1000 ? T.EMA_ALPHA : 1;
    this.point = { x: +(alpha * smooth.x + (1 - alpha) * this.point.x).toFixed(3), y: +(alpha * smooth.y + (1 - alpha) * this.point.y).toFixed(3) };
    this.range = Math.max(this.range, dist(smooth, this.origin));
    this.trail.push({ ...this.point, tsMs: nowMs }); this.trail = this.trail.filter(p => nowMs - p.tsMs <= T.TRAIL_MS);
    if (!this.confirmed && this.hits >= T.CONFIRM_HITS && nowMs - this.bornAt >= T.CONFIRM_AGE_MS && this.range >= T.CONFIRM_RANGE_M && !this.bornInIgnore) this.confirmed = true;

    // Vận tốc đo trên khoảng 0,3 giây (không phải giữa hai khung liền nhau) nên rung vài cm không bị nhân lên.
    let v = 0;
    for (let i = n - 2; i >= 0; i--) {
      const dt = nowMs - this.samples[i].tsMs;
      if (this.samples[i].seg !== seg) break;
      if (dt >= 190) { if (dt <= 600) v = Math.hypot(smooth.x - this.samples[i].sx, smooth.y - this.samples[i].sy) / Math.max(dt / 1000, 0.25); if (dt >= 280 || dt > 600) break; }
    }
    // LD2450 chỉ đo tốc độ lại gần hay ra xa radar; lấy trung vị 3 khung để bỏ số vọt đơn lẻ.
    const recent = this.samples.slice(-3).filter(s => nowMs - s.tsMs <= 700).map(s => s.doppler);
    const radial = recent.length === 3 ? median(recent) : 0;
    this.speed = +Math.max(v, radial).toFixed(3);
    sample.v = this.speed;
    this.peak = Math.max(...this.samples.map(s => s.v));
  }

  /** Tăng tốc đột ngột: nhanh hơn hẳn chính người đó khoảng 1 giây trước. */
  sudden(limit, nowMs) {
    // Trung bình 3 khung nhanh nhất trong nửa giây (2 khung khi radar gửi thưa), không tin một số vọt đơn lẻ.
    const near = this.samples.filter(s => nowMs - s.tsMs <= 500).map(s => s.v).sort((a, b) => b - a), k = near.length >= 5 ? 3 : 2;
    if (near.length < k) return false;
    const gust = near.slice(0, k).reduce((a, b) => a + b) / k;
    // Radar gửi thưa (mạng chậm) thì đỉnh vận tốc bị san phẳng nên hạ ngưỡng một chút.
    if (gust < (k === 2 ? limit - 0.15 : limit)) return false;
    const before = this.samples.filter(s => nowMs - s.tsMs > 700 && nowMs - s.tsMs <= 1900).map(s => s.v);
    return gust >= (before.length >= (k === 2 ? 2 : 3) ? median(before) : 0) + T.SUDDEN_GAIN_MPS;
  }
  /** Số mili giây đi nhanh liên tục tính tới lúc này. */
  fastRunMs(nowMs) {
    let start = nowMs;
    for (let i = this.samples.length - 1; i >= 0 && this.samples[i].v >= T.WALK_RUN_MPS; i--) start = this.samples[i].tsMs;
    return nowMs - start;
  }
  fastFrames(limit, nowMs) { return this.samples.filter(s => nowMs - s.tsMs <= 500 && s.v >= limit).length; }
  /** Nằm yên: 80% điểm trong 2,5 giây gần nhất nằm quanh một tâm; vài điểm nhiễu không làm mất kết luận. */
  isStill(nowMs) {
    const w = this.samples.filter(s => nowMs - s.tsMs <= T.STILL_WINDOW_MS);
    if (w.length < 3 || nowMs - w[0].tsMs < T.STILL_WINDOW_MS * 0.5) return false;
    const c = center(w), half = w.length >> 1;
    return quantile(w.map(p => dist(p, c)), 0.8) <= T.STILL_RADIUS_M && dist(center(w.slice(0, half || 1)), center(w.slice(half))) <= 0.25;
  }
  /** Có mặt: đã thấy di chuyển, hoặc ở yên một chỗ đủ lâu (người ngồi sẵn từ đầu). */
  get present() { return this.confirmed || (!this.bornInIgnore && this.hits >= 20 && this.lastSeen - this.bornAt >= 2500); }
  /** Trước khi mất dấu, người này đã dừng lại tại chỗ bao lâu (mili giây), chỉ tính phần sau cú di chuyển nhanh. */
  settledMs() {
    const tail = this.history.filter(s => s.tsMs >= this.spikeAt);
    // Tọa độ lặp lại y hệt từng milimét rồi biến mất là radar đang giữ điểm cũ, không phải người đang nằm.
    while (tail.length > 1 && tail.at(-1).x === tail.at(-2).x && tail.at(-1).y === tail.at(-2).y) tail.pop();
    if (!tail.length) return 0;
    const last = center(tail.slice(-5)), end = tail.at(-1).tsMs, radius = T.SETTLED_RADIUS_M + 2 * this.shakeM();
    let start = end, bad = 0;
    for (let i = tail.length - 1; i >= 0; i--) {
      // Bỏ qua tối đa một điểm nhảy lẻ; hai điểm liền nhau ở xa nghĩa là lúc đó vẫn đang di chuyển.
      if (dist(tail[i], last) > radius) { if (++bad > 1) break; } else { bad = 0; start = tail[i].tsMs; }
    }
    return end - start;
  }
  /** Mức rung giữa hai khung liền nhau, phần vượt quá 9 cm. Bằng 0 khi tín hiệu tốt. */
  shakeM() {
    const tail = this.history.slice(-26);
    return tail.length > 5 ? Math.min(0.12, Math.max(0, median(tail.slice(1).map((p, i) => dist(p, tail[i]) / Math.max(1, (p.tsMs - tail[i].tsMs) / 100))) - 0.09)) : 0;
  }
  /** Quãng đường đã đi trong 2,5 giây gần nhất, đo bằng các bước nửa giây. Người nằm cựa quậy hay bò chậm cho số nhỏ. */
  strideM(nowMs) {
    let sum = 0, steps = 0, prev = null;
    const shake = this.shakeM(); // radar rung nhiều thì đòi quãng dài hơn, kẻo tưởng người nằm yên là đang đi
    for (let back = 2500; back > 0; back -= 500) {
      const w = this.history.filter(s => s.tsMs > nowMs - back && s.tsMs <= nowMs - back + 500);
      if (w.length < 2) { prev = null; continue; }
      const c = center(w); if (prev) { const d = dist(c, prev); sum += Math.max(0, d - shake * 2); if (d >= 0.15 + shake * 2) steps++; } prev = c;
    }
    return steps >= 3 ? sum : Math.min(sum, 0.5); // một khung nhảy tọa độ chỉ tạo ra hai bước dài
  }
  /** Khoảng trống giữa hai khung gần nhất mà vẫn đi được rất xa: cú té có thể nằm gọn trong lúc mạng khựng. */
  leapt(nowMs) {
    const n = this.history.length; if (n < 8) return false;
    const now = this.history[n - 1], last = this.history[n - 2], dt = (now.tsMs - last.tsMs) / 1000;
    if (dt < 0.25 || dt > 1.1) return false;
    const before = this.samples.filter(s => s.tsMs <= last.tsMs && last.tsMs - s.tsMs <= 1200).map(s => s.v);
    return dist(now, center(this.history.slice(-4, -1))) / dt >= Math.max(1.25, (before.length >= 3 ? median(before) : 9) + T.SUDDEN_GAIN_MPS);
  }
  lost(nowMs) { return nowMs - this.lastSeen > 1000; }

  /** Dời mọi mốc giờ khi đồng hồ máy tính bị chỉnh lùi, để các phép trừ thời gian vẫn đúng. */
  shift(ms) {
    for (const s of this.history) { s.tsMs += ms; s.seg += ms; } // samples dùng chung các phần tử này
    for (const p of this.trail) p.tsMs += ms;
    for (const key of ['bornAt', 'lastSeen', 'spikeAt', 'preAt', 'stillSince', 'slowFallAt', 'movingSince', 'mixedAt', 'companionNear']) if (this[key]) this[key] += ms;
  }
}

module.exports = { Track };
