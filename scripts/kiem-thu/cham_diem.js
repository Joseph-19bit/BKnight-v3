/** Chấm bộ phát hiện trên dữ liệu radar giả lập. Dùng: node scripts/kiem-thu/cham_diem.js [số lượt] [hạt giống đầu] [thư mục mã nguồn] [nhịp ms] */
process.env.DEMO_MODE = 'true'; process.env.NODE_ENV = 'development'; process.env.RADAR_LIVE_ALERTS = 'false';
const path = require('node:path');
const { SCENARIOS, build, STEP } = require('./radar_gia_lap');
const runs = Number(process.argv[2] || 20), first = Number(process.argv[3] || 1000);
const root = path.resolve(process.argv[4] || path.join(__dirname, '..', '..')), everyMs = Number(process.argv[5] || 100);
console.warn = () => {};
const { createAppServer } = require(path.join(root, 'backend/app/server.js'));
function once(name, seed) {
  const { frames, fallAt } = build(name, seed), app = createAppServer({ dbPath: ':memory:', hardwareMode: true });
  app.pipeline.buildLiveState = () => ({}); // chỉ chấm thuật toán, bỏ phần dựng dữ liệu cho web
  app.escalationService.scheduleEscalation = () => {};
  // Phòng không đổi trong lúc chấm nên đọc cơ sở dữ liệu một lần, cho nhanh.
  const ctx = app.repo.getRoomContext('room-01');
  app.repo.getRoomContext = () => ctx; app.repo.updateDeviceHeartbeat = () => {}; app.repo.logTelemetry = () => {};
  let alertAt = null; const original = app.pipeline.handleConfirmedAlert.bind(app.pipeline);
  const base = Date.now(); let now = base;
  app.pipeline.handleConfirmedAlert = a => { alertAt ??= (now - base) / 1000; return original(a); };
  let attention = false;
  for (let k = 0, next = 0; k < frames.length; k++) {
    now = base + k * STEP * 1000;
    if (k * STEP * 1000 < next) continue;
    next += everyMs;
    if (frames[k] === null) continue; // mạng khựng: máy tính không nhận được gì
    app.pipeline.ingestFrame({ targets: frames[k], hasTarget: frames[k].length > 0, tsMs: now });
    attention ||= Boolean(app.fsm.attention);
  }
  app.db.close();
  return { alertAt, delay: alertAt != null && fallAt != null ? alertAt - fallAt : null, attention };
}
const rows = [], total = { cu: { tp: 0, pos: 0, fp: 0, neg: 0 }, moi: { tp: 0, pos: 0, fp: 0, neg: 0 } }, allDelays = [];
for (const [name, s] of Object.entries(SCENARIOS)) {
  if (process.env.CHI && !name.includes(process.env.CHI)) continue;
  if (process.env.BO && process.env.BO !== (s.set || 'cu')) continue;
  const sum = total[s.set || 'cu'];
  const res = Array.from({ length: runs }, (_, i) => once(name, first + i));
  const hit = res.filter(x => x.alertAt != null && (x.delay == null || x.delay > 0)), early = res.filter(x => x.delay != null && x.delay <= 0).length;
  const delays = hit.map(x => x.delay).filter(x => x != null);
  if (s.alert === true) { sum.tp += hit.length; sum.pos += runs; allDelays.push(...delays); } if (s.alert === false) { sum.fp += res.filter(x => x.alertAt != null).length; sum.neg += runs; }
  rows.push({ 'Tình huống': name, 'Cần': s.alert === true ? 'BÁO' : s.alert === false ? 'im lặng' : '(theo dõi)', 'Có báo': `${s.alert === false ? res.filter(x => x.alertAt != null).length : hit.length}/${runs}`,
    'Trễ TB (s)': delays.length ? (delays.reduce((a, b) => a + b) / delays.length).toFixed(1) : '', 'Nhắc xem lại': res.filter(x => x.attention).length || '', 'Báo sớm': early || '' });
}
console.table(rows);
for (const [key, label] of [['cu', 'Bộ tình huống của bản 2.1'], ['moi', 'Bộ mở rộng của bản 3.0']]) { const x = total[key]; if (x.pos + x.neg) console.log(`${label}. Té có báo: ${x.tp}/${x.pos}   |   Báo nhầm: ${x.fp}/${x.neg}`); }
allDelays.sort((a, b) => a - b); const q = p => allDelays[Math.min(allDelays.length - 1, Math.floor(p * allDelays.length))]?.toFixed(1);
if (allDelays.length) console.log(`Từ lúc té tới lúc báo: trung vị ${q(0.5)} giây, 95% số lượt dưới ${q(0.95)} giây, lâu nhất ${q(1)} giây.`);
console.log('Đây là radar GIẢ LẬP, không phải độ chính xác thực tế.');
