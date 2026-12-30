const { FSM_STATES, ZONE_TYPES } = require('../config/constants');
const { classifyZone } = require('./zone_mapper');
const { T } = require('./tuning');
const { dist, median, center } = require('./geometry');
const { Tracker } = require('./tracker');
const { measureMotion, scoreMotion } = require('./evidence');

const LATCHED = [FSM_STATES.CONFIRMED_ALERT, FSM_STATES.ACKNOWLEDGED, FSM_STATES.ESCALATED];
const SEVERITY = { NORMAL: 0, SUSPECT: 1, PRE_ALERT: 2 };
/** Nhắc trên màn hình khi ở yên quá lâu, dùng khi phòng chưa cài gì: chỗ dễ té 5 phút, chỗ khác 15 phút, chỗ nghỉ không nhắc. */
const defaultIdleLimit = zone => zone.zone_type === 'REST_ZONE' ? null : (zone.zone_type === 'HIGH_RISK_ZONE' ? 5 : 15) * 60000;

/**
 * Bước 5, bước quyết định. Các bước trước: calibration.js (đổi tọa độ, loại bóng ma), tracker.js (nối thành từng người),
 * track.js và evidence.js (đặc trưng, điểm nghi ngờ).
 *
 * Dấu hiệu: di chuyển nhanh đột ngột và đủ điểm nghi ngờ, sau đó nằm yên (hoặc mất dấu) ngoài giường, ghế, cửa.
 * Radar 2D không đo độ cao nên đây chỉ là NGHI NGỜ, không phải kết luận.
 */
class FallStateMachine {
  constructor() { this.tracker = new Tracker(); this.reset(); }
  get tracks() { return this.tracker.tracks; }

  reset(nowMs = Date.now()) {
    this.state = FSM_STATES.NORMAL; this.stateEnteredAt = nowMs; this.reason = 'Sinh hoạt bình thường';
    this.tracker.reset(); this.activeEventId = null; this.attention = null; this.lastTick = null;
    this.lastActivePoint = null; this.lastActiveZone = null; this.focusId = null; this.peopleCount = 0; this.missing = null;
  }
  transitionTo(next, nowMs, reason) { if (this.state !== next) this.stateEnteredAt = nowMs; this.state = next; this.reason = reason; }
  get latched() { return LATCHED.includes(this.state); }
  markAlerting(id, nowMs = Date.now(), reason = 'Nghi ngờ té ngã') { this.activeEventId = id; this.transitionTo(FSM_STATES.CONFIRMED_ALERT, nowMs, reason); }
  markAcknowledged(id, nowMs = Date.now()) { this.activeEventId = id; this.transitionTo(FSM_STATES.ACKNOWLEDGED, nowMs, 'Người thân đã xác nhận đang tới hỗ trợ'); }
  markEscalated(id, nowMs = Date.now(), reason = 'Quá hạn phản hồi, đã báo người thân tiếp theo') { this.activeEventId = id; this.transitionTo(FSM_STATES.ESCALATED, nowMs, reason); }
  markResolved(nowMs = Date.now(), reason = 'Sự cố đã được xử lý an toàn') {
    this.activeEventId = null; this.attention = null; this.missing = null;
    this.tracks.forEach(t => t.forget());
    this.transitionTo(FSM_STATES.RESOLVED, nowMs, reason);
  }
  /** Người đang ở gần máy bấm "Không sao, đừng báo" trước khi hệ thống báo người thân. */
  cancelSuspicion(nowMs = Date.now()) {
    if (this.latched) return false;
    const had = this.state !== FSM_STATES.NORMAL || Boolean(this.attention);
    this.tracks.forEach(t => t.forget());
    this.attention = null; this.missing = null;
    this.transitionTo(FSM_STATES.NORMAL, nowMs, 'Người trong phòng xác nhận vẫn ổn');
    return had;
  }
  focus() { return this.tracks.find(t => t.id === this.focusId) || null; }
  /** Đang nghi ngờ ai không? Bộ canh kết nối hỏi câu này khi radar bỗng im lặng. */
  suspicion() {
    if (this.latched) return null;
    const t = this.tracks.filter(x => x.spikeAt != null).sort((a, b) => SEVERITY[b.state] - SEVERITY[a.state])[0];
    return t ? { state: t.state, spikeAt: t.spikeAt, point: t.anchor || t.point, trail: t.trail, evidence: t.evidence || scoreMotion(measureMotion(t.history, t.spikeAt)) } : null;
  }

  getSnapshot(nowMs = Date.now()) {
    const f = this.focus();
    return {
      state: this.state, stateEnteredAt: this.stateEnteredAt, elapsedMs: Math.max(0, nowMs - this.stateEnteredAt),
      immobileMs: f?.stillSince ? Math.max(0, nowMs - f.stillSince) : 0, anchorPoint: f?.anchor || null,
      lastActivePoint: this.lastActivePoint, lastActiveZone: this.lastActiveZone, activeEventId: this.activeEventId,
      reason: this.reason, attention: this.attention, peopleCount: this.peopleCount,
      evidence: f?.evidence ? { score: f.evidence.score, parts: f.evidence.parts } : null,
      people: this.tracks.filter(t => t.present || t.state !== FSM_STATES.NORMAL).map(t => ({
        id: t.id, x: t.point.x, y: t.point.y, state: t.state, lost: t.lost(this.lastTick ?? nowMs), still: Boolean(t.stillSince),
        focus: t.id === this.focusId, trail: t.trail.slice(-60).map(({ x, y }) => [x, y]) }))
    };
  }

  nearType(point, zones, type, margin) {
    if (!point) return false;
    for (const [dx, dy] of [[0, 0], [margin, 0], [-margin, 0], [0, margin], [0, -margin]]) {
      if (classifyZone({ x: point.x + dx, y: point.y + dy }, zones).zone_type === type) return true;
    }
    return false;
  }

  /** Xử lý khoảng thời gian không nhận được khung nào (mạng khựng) và đồng hồ bị chỉnh lùi. */
  adjustClock(nowMs) {
    if (this.lastTick == null) return;
    const gap = nowMs - this.lastTick;
    if (gap < 0) {
      const back = gap - 100;
      this.tracks.forEach(t => t.shift(back)); this.stateEnteredAt += back;
      if (this.attention) this.attention.atMs += back;
      if (this.missing) this.missing.since += back;
    } else if (gap > T.GAP_KEEP_MS) {
      // Mất tín hiệu lâu: không được suy diễn tiếp từ vị trí cũ. Nghi ngờ dở dang do link_guard.js báo riêng.
      this.tracker.reset(); this.attention = null; this.missing = null;
      if (!this.latched) this.transitionTo(FSM_STATES.NORMAL, nowMs, 'Đang lấy lại tín hiệu radar');
    } else if (gap > 400) {
      // Máy tính bị "mù" một lúc: không được coi khoảng đó là "radar nhìn mà không thấy người".
      this.tracks.forEach(t => { t.lastSeen += gap - 100; if (t.spikeAt != null) t.blindMs += gap; });
    }
  }

  /** Một nhịp dữ liệu. detections: [{x, y, speedMps}] tính bằng mét trong tọa độ phòng. */
  evaluate({ nowMs, detections = [], zones = [], atEdge = () => false, atWall = () => false, radar = null, idleLimit = defaultIdleLimit, maintenanceActive = false, sla }) {
    const none = { state: this.state, triggerAlert: false };
    this.adjustClock(nowMs); this.lastTick = nowMs;
    this.noteMissing(this.tracker.update(nowMs, detections, zones), nowMs, zones, atEdge);
    const seen = this.tracks.filter(t => t.confirmed && !t.lost(nowMs));
    this.peopleCount = this.tracks.filter(t => t.present).length;

    if (maintenanceActive) {
      this.tracks.forEach(t => { t.clear(); t.slowFallAt = null; t.stillSince = null; }); this.attention = null; this.missing = null;
      if (!this.latched) this.transitionTo(FSM_STATES.NORMAL, nowMs, 'Đang tạm dừng cảnh báo');
      return { ...none, state: this.state };
    }
    if (this.state === FSM_STATES.RESOLVED) this.transitionTo(FSM_STATES.NORMAL, nowMs, 'Trở lại theo dõi');

    let fired = null;
    for (const t of this.tracks) {
      const hit = this.evaluateTrack(t, { nowMs, zones, atEdge, atWall, radar, sla });
      if (hit && !fired) fired = hit;
    }
    if (this.latched) {
      const second = Boolean(fired && fired.track.id !== this.focusId);
      if (second) this.attention = { kind: 'SECOND_PERSON', text: 'Có thêm một người nghi té trong cùng phòng', atMs: nowMs };
      return { ...none, state: this.state, secondPerson: second };
    }
    this.updateAttention(nowMs, zones, seen, idleLimit);

    const worst = this.tracks.reduce((a, t) => (SEVERITY[t.state] > (a ? SEVERITY[a.state] : 0) ? t : a), null);
    this.focusId = (fired?.track || worst || seen[0] || this.tracks[0])?.id ?? null;
    if (fired) {
      const { track, zone, lost } = fired, others = this.tracks.filter(t => t !== track && t.present && !t.lost(nowMs)).length;
      const point = track.anchor || track.point;
      this.lastActivePoint = point; this.lastActiveZone = zone;
      this.transitionTo(FSM_STATES.CONFIRMED_ALERT, nowMs, `${track.evidence?.text || 'Có di chuyển nhanh đột ngột'}. Sau đó ${lost ? 'không còn thấy người đó nữa' : 'nằm yên'}`);
      return { state: this.state, triggerAlert: true, eventType: lost ? 'TARGET_LOST_FALL' : 'FALL_OR_IMMOBILITY', alertPoint: point, alertZone: zone, othersPresent: others, trail: track.trail, evidence: track.evidence, fellAt: track.spikeAt };
    }
    const f = this.focus();
    if (f) { this.lastActivePoint = f.point; this.lastActiveZone = classifyZone(f.point, zones); }
    if (worst) this.transitionTo(worst.state, nowMs, worst.note);
    else this.transitionTo(FSM_STATES.NORMAL, nowMs, this.peopleCount > 1 ? `Đang theo dõi ${this.peopleCount} người` : seen.length ? 'Sinh hoạt bình thường' : 'Chưa thấy chuyển động');
    return { state: this.state, triggerAlert: false };
  }

  /** Người biến mất giữa phòng, không qua cửa và không có người khác: ghi nhớ để nhắc trên màn hình. */
  noteMissing(dropped, nowMs, zones, atEdge) {
    for (const t of dropped) {
      const zone = classifyZone(t.point, zones);
      if (t.confirmed && zone.zone_type !== ZONE_TYPES.REST_ZONE && !this.nearType(t.point, zones, ZONE_TYPES.EXIT_ZONE, T.EXIT_MARGIN_M) && !atEdge(t.point)) this.missing = { point: t.point, zone, since: t.lastSeen };
    }
    if (this.tracks.some(t => t.confirmed && !t.lost(nowMs))) this.missing = null;
  }

  evaluateTrack(t, { nowMs, zones, atEdge, atWall, radar, sla }) {
    const lost = t.lost(nowMs), still = !lost && t.isStill(nowMs), zone = classifyZone(t.anchor || t.point, zones);
    if (still) t.stillSince ??= nowMs; else if (!lost) t.stillSince = null;
    if (!t.confirmed || (this.latched && t.id === this.focusId)) return null;
    if (t.state === FSM_STATES.NORMAL) { this.watchForSpike(t, nowMs); return null; }

    const since = nowMs - t.spikeAt;
    if (since >= 1200) {
      const settled = t.samples.filter(s => s.tsMs >= t.spikeAt + 500);
      if (!t.anchor || since < 2200) t.anchor = settled.length ? center(settled) : { ...t.point };
    }
    const anchorZone = t.anchor ? classifyZone(t.anchor, zones) : zone;
    const drop = reason => { t.clear(); t.note = reason; return null; };
    const why = this.reasonToDrop(t, { nowMs, since, lost, still, anchorZone, zones, atEdge, atWall, sla });
    if (why) return drop(why);

    if (t.preAt == null) {
      if (since >= sla.preAlertMs && t.anchor && (still || lost)) {
        t.evidence = scoreMotion(measureMotion(t.history, t.spikeAt, radar));
        if (t.evidence.score < T.SCORE_MIN) { const at = t.spikeAt; drop('Giống đi nhanh rồi dừng lại'); t.slowFallAt = at; return null; }
        if (still) t.anchor = center(t.samples.filter(s => nowMs - s.tsMs <= T.STILL_WINDOW_MS));
        t.preAt = nowMs; t.state = FSM_STATES.PRE_ALERT;
        t.note = lost ? `Mất dấu sau khi di chuyển nhanh tại ${anchorZone.name}` : `Nằm yên sau khi di chuyển nhanh tại ${anchorZone.name}`;
      } else if (since > T.GIVE_UP_MS && !still && !lost) return drop('Tiếp tục di chuyển');
      return null;
    }
    // Đang đếm ngược: tín hiệu chập chờn vẫn đếm tiếp, chỉ dừng khi thấy người đi khỏi chỗ đó.
    if (nowMs - t.preAt < sla.confirmMs) return null;
    const hit = { track: t, zone: anchorZone, lost };
    if (this.latched) t.clear(); else t.state = FSM_STATES.NORMAL;
    return hit;
  }

  /** Nảy sinh nghi ngờ khi có tăng tốc đột ngột. Cố ý nhạy: điểm nghi ngờ sẽ lọc lại sau. */
  watchForSpike(t, nowMs) {
    if (t.lastSeen !== nowMs) return;
    // Hai người sát nhau có thể bị radar nhập hay tráo; bước nhảy lúc đó không phải là cú té.
    if (this.tracks.some(o => o !== t && o.confirmed && nowMs - o.lastSeen < 1500 && dist(o.point, t.point) < T.MERGE_M)) t.mixedAt = nowMs;
    const clean = !t.mixedAt || nowMs - t.mixedAt > 600;
    if (clean && (t.leapt(nowMs) || (t.sudden(T.SPIKE_MPS, nowMs) && t.fastRunMs(nowMs) <= T.WALK_RUN_MS))) {
      t.clear(); t.ageAtSpike = nowMs - t.bornAt;
      t.state = FSM_STATES.SUSPECT; t.spikeAt = nowMs; t.slowFallAt = null;
      t.note = `Có di chuyển nhanh đột ngột (${t.peak.toFixed(1).replace('.', ',')} m/s), đang xem có nằm yên không`;
    } else if (t.fastFrames(T.SLOW_FALL_MPS, nowMs) >= 2) t.slowFallAt = nowMs;
  }

  /** Mọi lý do để thôi nghi ngờ, theo thứ tự ưu tiên. Trả về null nếu vẫn phải nghi. */
  reasonToDrop(t, { nowMs, since, lost, still, anchorZone, zones, atEdge, atWall, sla }) {
    const others = this.tracks.filter(o => o !== t && o.confirmed);
    if (since < 1500 && !lost && t.fastRunMs(nowMs) > T.WALK_RUN_MS) return 'Đi nhanh bình thường';
    if (lost && t.ageAtSpike < T.LOST_NEEDS_AGE_MS) return 'Tín hiệu quá ngắn, có thể là nhiễu';
    if (lost && since < 3000 && others.some(o => !o.lost(nowMs) && dist(o.point, t.point) < T.MERGE_M + 0.6)) t.mergedLoss = true;
    if (!lost) t.mergedLoss = false;
    if (t.mergedLoss && others.some(o => !o.lost(nowMs) && !o.stillSince)) return 'Đi sát người khác';
    if (t.anchor && [ZONE_TYPES.REST_ZONE, ZONE_TYPES.IGNORE_ZONE].includes(anchorZone.zone_type)) return 'Đang nghỉ tại ' + anchorZone.name;
    if (t.anchor && lost && (this.nearType(t.point, zones, ZONE_TYPES.EXIT_ZONE, T.EXIT_MARGIN_M) || atEdge(t.point))) return 'Đã rời vùng radar';

    // Người khác đứng sát có thể bị radar nhập làm một với người nằm: khi đó không vội kết luận là đã đứng dậy.
    if (t.anchor && others.some(o => nowMs - o.lastSeen < 4000 && dist(o.point, t.anchor) < 0.9)) t.companionNear = nowMs;
    const tail = t.samples.slice(-4).map(s => s.v);
    if (lost && t.lastSeen - t.spikeAt > 900 && tail.length && median(tail) > 0.5) return 'Vẫn đang đi lúc rời tầm radar';
    const recent = t.samples.filter(s => nowMs - s.tsMs <= 800);
    const away = t.anchor && recent.length >= 3 && dist(center(recent), t.anchor) > T.MOVED_AWAY_M;
    if (away && !still) t.movingSince ??= nowMs; else t.movingSince = null;
    const left = t.movingSince != null && nowMs - t.movingSince >= T.MOVING_MS;
    // Đi lại thật sự, dù chỉ quanh chỗ đó. Người nằm cựa quậy hay bò chậm không đi được quãng này.
    const walking = t.anchor && !lost && since > 3000 && recent.length >= 3 && t.strideM(nowMs) >= T.WALKING_STRIDE_M;
    if (left || walking) {
      const helped = t.companionNear && nowMs - t.companionNear < 3000, visible = others.filter(o => !o.lost(nowMs) && dist(o.point, t.point) > 0.45);
      const someoneDown = visible.some(o => dist(o.point, t.anchor) < 0.7 && o.strideM(nowMs) < 0.6);
      // Có người tới đỡ mà chỉ còn thấy một chấm: có thể chấm đó là người đỡ, còn người té vẫn nằm. Giữ nghi ngờ.
      if (!someoneDown && (!helped || visible.length)) return 'Đã di chuyển trở lại';
    }
    // Quyết định lúc sắp đếm ngược: rớt vài khung trước đó thì vẫn chờ, chưa vội bỏ.
    if (lost && since >= sla.preAlertMs && t.settledMs() < (atWall(t.point) ? T.SETTLED_EDGE_MS : T.SETTLED_MS)) {
      if (t.blindMs > 0) this.missing = { point: t.point, zone: anchorZone, since: nowMs - T.NOT_SEEN_MS, blind: true };
      return 'Đã đi ra khỏi tầm radar';
    }
    return null;
  }

  /** Mức nhẹ, chỉ hiện trên màn hình (hoặc nhắn hỏi thăm nếu gia đình bật), vì radar 2D không đủ chắc chắn. */
  updateAttention(nowMs, zones, seen, idleLimit) {
    let next = null;
    for (const t of seen) {
      const zone = classifyZone(t.point, zones);
      if ([ZONE_TYPES.EXIT_ZONE, ZONE_TYPES.IGNORE_ZONE].includes(zone.zone_type)) { t.slowFallAt = null; continue; }
      const stillMs = t.stillSince ? nowMs - t.stillSince : 0, resting = zone.zone_type === ZONE_TYPES.REST_ZONE;
      if (resting || (!t.stillSince && t.slowFallAt && nowMs - t.slowFallAt > 5000)) t.slowFallAt = null;
      const limit = idleLimit(zone);
      if (limit != null && stillMs >= limit) next = { kind: 'LONG_STILL', text: `Ở yên tại ${zone.name} đã ${stillMs >= 5400000 ? Math.floor(stillMs / 3600000) + ' giờ' : Math.floor(stillMs / 60000) + ' phút'}`, atMs: nowMs };
      else if (!next && t.slowFallAt && stillMs >= T.ATTENTION_MS) next = { kind: 'SOFT_STOP', text: `Dừng khá đột ngột rồi ở yên tại ${zone.name}`, atMs: nowMs };
    }
    if (!next && this.missing && nowMs - this.missing.since >= T.NOT_SEEN_MS) {
      next = { kind: 'NOT_SEEN', text: this.missing.blind ? `Vừa có di chuyển nhanh đột ngột ở ${this.missing.zone.name} thì mạng khựng, giờ không thấy ai` : `Không còn thấy chuyển động, lần cuối ở ${this.missing.zone.name}`, atMs: this.missing.since };
    }
    this.attention = next && this.attention?.kind === next.kind ? { ...next, atMs: this.attention.atMs } : next;
  }
}

module.exports = { FallStateMachine, FALL_TUNING: T, LATCHED, defaultIdleLimit };
