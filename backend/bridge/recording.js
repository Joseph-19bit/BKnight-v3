const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { monoNow } = require('../config/clock');

const LABELS = ['walking', 'sitting', 'lying_rest', 'empty_room', 'fast_lower_mattress', 'walk_out', 'two_people', 'helper'];
const LENGTH_MS = 20000;

/**
 * Ghi 20 giây dữ liệu radar để kiểm tra lại sau bằng scripts/kiem-thu/phat_lai.js.
 * Có từ hai người trở lên thì chỉ lưu tọa độ khi MỌI người trong phòng đã đồng ý (everyone).
 */
class RadarRecording {
  constructor(directory) {
    this.directory = directory; this.session = null; this.last = null;
    this.results = []; // kết quả từng lượt trong lần chạy này, để điền phiếu đo
  }
  status() { return this.session ? { active: true, ...this.session.info, results: this.results } : { active: false, last: this.last, results: this.results }; }

  start(label, consent, { everyone = false, roomId = null } = {}) {
    if (!LABELS.includes(label) || consent !== true) throw new Error('Cần chọn hoạt động và xác nhận đồng ý.');
    if (this.session) throw new Error('Đang ghi một phiên khác.');
    fs.mkdirSync(this.directory, { recursive: true });
    const id = randomUUID() + '.jsonl', fd = fs.openSync(path.join(this.directory, id), 'wx', 0o600), started = monoNow();
    try { fs.writeSync(fd, JSON.stringify({ type: 'session', version: 2, label, started_ms: Date.now(), duration_ms: LENGTH_MS, everyone_consented: everyone, room_id: roomId }) + '\n'); } catch (error) { fs.closeSync(fd); throw error; }
    const timer = setTimeout(() => this.stop(), LENGTH_MS + 500); timer.unref();
    this.session = { fd, timer, started, everyone, roomId, info: { id, label, trial: this.results.filter(r => r.label === label).length + 1, alertAfterMs: null, samples: 0, ends_ms: Date.now() + LENGTH_MS } };
    return this.status();
  }

  /** tsMs theo đồng hồ đếm. roomId để không lẫn dữ liệu của phòng khác vào tệp. */
  add(roomId, targets, now = monoNow(), state = null) {
    if (!this.session || (this.session.roomId && roomId && roomId !== this.session.roomId)) return;
    const { fd, started, everyone, info } = this.session;
    if (now - started >= LENGTH_MS) return this.stop();
    if (now < started) return; // khung cũ còn trong bộ đệm của ESP32
    try {
      const hide = targets.length > 1 && !everyone;
      fs.writeSync(fd, JSON.stringify({ type: 'sample', elapsed_ms: now - started, ...(state ? { state } : {}), ambiguous: hide, count: targets.length, targets: hide ? [] : targets }) + '\n');
      info.samples++;
      if (state === 'CONFIRMED_ALERT' && info.alertAfterMs == null) info.alertAfterMs = now - started;
    } catch (error) { require('../services/logger').error('Ghi dữ liệu radar lỗi:', error.code || error.message); this.stop(); }
  }

  stop() {
    if (this.session) {
      const { fd, timer, info } = this.session;
      clearTimeout(timer); this.session = null;
      try { fs.writeSync(fd, JSON.stringify({ type: 'result', trial: info.trial, alert: info.alertAfterMs != null, alert_after_ms: info.alertAfterMs }) + '\n'); } catch { /* đĩa đầy: vẫn đóng tệp */ }
      fs.closeSync(fd);
      this.results.push({ label: info.label, trial: info.trial, samples: info.samples, alertAfterMs: info.alertAfterMs }); this.last = { ...info };
    }
    return this.status();
  }
}
module.exports = { RadarRecording, LABELS };
