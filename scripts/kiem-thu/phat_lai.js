/** Phát lại tệp ghi radar thật qua thuật toán hiện tại. Dùng: node scripts/kiem-thu/phat_lai.js [thư mục, mặc định .local/recordings] */
process.env.DEMO_MODE = 'true'; process.env.RADAR_LIVE_ALERTS = 'false';
const fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..', '..'), dir = path.resolve(process.argv[2] || path.join(root, '.local/recordings'));
const { createAppServer } = require('../../backend/app/server');
// Dùng đúng sơ đồ phòng đã khai báo (bản sao, không đụng dữ liệu thật).
const source = path.join(root, '.local/radar-live-prototype.db'), copy = path.join(require('node:os').tmpdir(), 'bk-phat-lai-' + process.pid + '.db');
if (fs.existsSync(source)) { const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(source); db.exec("VACUUM INTO '" + copy.replaceAll("'", "''") + "'"); db.close(); }
const rows = [];
if (!fs.existsSync(dir)) { console.log('Chưa có tệp ghi nào trong ' + dir); process.exit(0); }
for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.jsonl'))) {
  const lines = fs.readFileSync(path.join(dir, file), 'utf8').trim().split('\n').map(JSON.parse), head = lines[0], old = lines.find(l => l.type === 'result');
  const app = createAppServer({ dbPath: fs.existsSync(copy) ? copy : ':memory:', hardwareMode: true, botOptions: false });
  app.pipeline.buildLiveState = () => ({}); let fired = false; app.pipeline.handleConfirmedAlert = () => { fired = true; };
  const base = Date.now(), samples = lines.filter(l => l.type === 'sample'); let alert = null, ask = null, same = 0, freeze = 0, prev = '';
  const roomId = app.repo.getRoomContext(head.room_id || '') ? head.room_id : app.pipeline.activeRoomId, fsm = () => app.pipeline.fsmFor(roomId);
  const step = (ms, targets) => {
    app.pipeline.ingestFrame({ roomId, tsMs: base + ms, targets, hasTarget: targets.length > 0 });
    if (fsm().state === 'PRE_ALERT') ask ??= ms; if (alert == null && fired) alert = ms;
  };
  for (const s of samples) { step(s.elapsed_ms, s.targets); const now = JSON.stringify(s.targets.map(t => [t.x_mm, t.y_mm])); same = s.targets.length && now === prev ? same + 1 : 0; freeze = Math.max(freeze, same); prev = now; }
  // Tệp chỉ dài 20 giây: chạy thêm 12 giây trống để xem có báo sau khi ghi xong không.
  const end = samples.at(-1)?.elapsed_ms || 0, last = samples.at(-1)?.targets || []; for (let ms = 100; ms <= 12000; ms += 100) step(end + ms, last.length ? last : []);
  const sec = v => v == null ? '' : (v / 1000).toFixed(1);
  rows.push({ 'Hoạt động': head.label, 'Lúc': new Date(head.started_ms).toLocaleTimeString('vi-VN'), 'Khung': samples.length, 'Khung bị ẩn tọa độ': samples.filter(x => x.ambiguous).length, 'Hỏi ở giây': sec(ask), 'Báo ở giây': sec(alert), 'Khi ghi, báo ở giây': sec(old?.alert_after_ms), 'Khung giống hệt liên tiếp': freeze });
  app.db.close();
}
console.table(rows); for (const f of [copy, copy + '-wal', copy + '-shm']) fs.rmSync(f, { force: true });
