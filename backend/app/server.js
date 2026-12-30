const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { initializeDatabase, DB_DIR, DB_PATH } = require('../../database/migrations/migrator');
const { backupDatabase, listBackups } = require('../../database/migrations/backup');
const { CareRepository } = require('../../database/repositories/care_repository');
const { THRESHOLDS } = require('../config/constants');
const { validateAuthConfig, demoEnabled, pinProblem, hashPin } = require('../config/auth');
const { LOCAL_DIR } = require('../config/secrets');
const { ZaloBot } = require('../channels/zalo_bot');
const { NotificationDispatcher } = require('../channels/notifier');
const { ZaloNotifier } = require('../channels/zalo_notifier');
const { ChatbotRouter } = require('../channels/chatbot_router');
const { messages } = require('../channels/family_messages');
const { FamilyNotifier } = require('../services/family_notifier');
const { EscalationService } = require('../services/escalation_service');
const { RadarPipelineService } = require('../services/radar_pipeline_service');
const { SimulatorService } = require('../services/simulator_service');
const { RoutineService } = require('../services/routine_service');
const { LinkGuard } = require('../services/link_guard');
const { SetupWalk } = require('../services/setup_walk');
const { runSelfTest } = require('../services/self_test');
const { createApiRouter } = require('../routes/api_router');
const { sendJson } = require('../routes/http');
const { LiveHub } = require('./live_hub');
const { serveStatic } = require('./static_files');
const log = require('../services/logger');

/** PIN riêng đặt trong .env của bản cũ vẫn dùng được: nhận vào một lần rồi lưu dạng băm. PIN mặc định admin123 thì không. */
function adoptOldPin(repo) {
  const pin = process.env.ADMIN_PIN;
  if (repo.countAdmins() || !pin || pinProblem(pin)) return;
  repo.createUser({ name: 'Người quản lý', role: 'ADMIN', pinHash: hashPin(pin) });
}

function createAppServer({ dbPath, customNotifier, botOptions = null, hardwareMode = false, recording = null, modelShadow = null, seedDemo } = {}) {
  validateAuthConfig();
  const file = dbPath || DB_PATH, db = initializeDatabase(dbPath, { seedDemo }), repo = new CareRepository(db);
  adoptOldPin(repo);
  const uploadsDir = dbPath && dbPath !== ':memory:' ? path.join(path.dirname(dbPath), 'uploads') : path.join(DB_DIR, 'uploads');
  const backup = kind => (file === ':memory:' ? null : path.basename(backupDatabase(db, file, kind)));
  repo.lastBackup = () => (file === ':memory:' ? null : listBackups(file)[0]);

  let pipeline;
  const live = new LiveHub({ snapshot: () => pipeline.buildLiveState(), stillAllowed: me => me.via !== 'cookie' || Boolean(repo.findSession(me.sessionHash, Date.now())) });
  const broadcast = (event, payload) => live.send(event, payload);
  const record = entry => { const saved = repo.addCommandLog({ actor: 'BKnight', ...entry }); broadcast('log', saved); return saved; };

  const dispatcher = new NotificationDispatcher([customNotifier || new ZaloNotifier()]);
  const bot = new ZaloBot({ repo, ...(process.env.NODE_ENV === 'test' || botOptions === false ? { token: '' } : {}), ...(botOptions || {}) });
  const family = new FamilyNotifier({ repo, dispatcher, bot, broadcast });
  const shared = { repo, dispatcher, family, broadcast, fsmFor: id => pipeline.fsmFor(id), getLiveState: (now, roomId) => pipeline.buildLiveState(now, roomId) };
  const escalationService = new EscalationService({ ...shared, getSla: () => pipeline.sla, getMonitor: id => pipeline.monitors.get(id) });
  escalationService.hardwareMode = hardwareMode;
  pipeline = new RadarPipelineService({ repo, family, escalationService, dispatcher, broadcast, hardwareMode, modelShadow, recordingEnabled: Boolean(recording) });
  const simulator = new SimulatorService({ pipeline }), chatbot = new ChatbotRouter({ ...shared, escalationService }), setupWalk = new SetupWalk(), linkGuard = new LinkGuard({ pipeline, repo });
  const routines = new RoutineService({ repo, family, pipeline, hardwareMode, backup: () => backup('hang-ngay') });

  /** Gọi sau mọi thay đổi cài đặt: các phòng đọc lại sơ đồ ngay, mọi trang đang mở được cập nhật. */
  const changed = () => { pipeline.refresh(); broadcast('state', pipeline.buildLiveState()); };
  bot.onMessage = message => chatbot.handleBotMessage(message);
  bot.onLinked = changed; chatbot.onRoomChanged = () => pipeline.refresh(); family.onChange = () => { clearTimeout(family.changeTimer); family.changeTimer = setTimeout(() => { if (!closed) broadcast('state', pipeline.buildLiveState()); }, 100); family.changeTimer.unref(); };
  escalationService.onHostSlept = (fromMs, toMs) => {
    record({ category: 'SYSTEM', commandType: 'HOST_SLEPT', summary: 'Máy tính vừa ngủ, trong lúc đó không theo dõi được', status: 'WARN' });
    const rooms = repo.listAllDevices().filter(d => d.provisioned).map(d => repo.getRoomContext(d.room_id)), told = new Set();
    for (const ctx of rooms) if (ctx.caregivers[0] && !told.has(ctx.elderly.id)) { told.add(ctx.elderly.id); void family.sendInfo({ caregivers: [family.callOrder(ctx.caregivers)[0]], kind: 'HOST_SLEPT', text: messages.hostSlept({ fromMs, toMs }) }); }
  };

  const app = { db, repo, pipeline, simulator, chatbot, escalationService, dispatcher, bot, family, live, setupWalk, linkGuard, routines, pool: null, get fsm() { return pipeline.fsm; } };
  const handleApi = createApiRouter({ ...app, uploadsDir, broadcast, record, changed, recording, hardwareMode, getPool: () => app.pool, backup, listBackups: () => (file === ':memory:' ? [] : listBackups(file)),
    selfTest: () => runSelfTest({ repo, pipeline, pool: app.pool, bot, family, hardwareMode }) });

  const server = http.createServer({ requestTimeout: 30000, headersTimeout: 10000, maxHeaderSize: 16384 }, (req, res) => {
    if (req.url.startsWith('/api/')) return void handleApi(req, res);
    try { serveStatic(req, res); } catch (err) { log.error('Tệp tĩnh:', err.message); if (!res.headersSent) sendJson(res, 500, { ok: false }); }
  });
  server.on('clientError', (_err, socket) => { if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); });

  let guardTimer, demoTimer, closed = false;
  const start = (port = THRESHOLDS.SERVER_PORT) => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1'), () => {
      server.removeListener('error', reject);
      family.outbox.start(); escalationService.recover(); linkGuard.recover();
      escalationService.startHeartbeatMonitor(); routines.start(); live.start(); bot.start();
      guardTimer = setInterval(() => { try { linkGuard.check(); } catch (err) { log.error('Canh kết nối:', err.message); } }, 1000); guardTimer.unref();
      if (demoEnabled() && !hardwareMode) {
        // Bản trình diễn: coi mọi radar ảo là đang bật, trừ cái vừa bị "rút nguồn".
        const beat = () => { for (const d of repo.listAllDevices().filter(x => x.status === 'ONLINE')) repo.updateDeviceHeartbeat(d.device_id, Date.now(), d.rssi_dbm); };
        db.prepare("UPDATE devices SET status = 'ONLINE', last_heartbeat_at = ?").run(Date.now()); demoTimer = setInterval(beat, 5000); demoTimer.unref();
      }
      resolve(server);
    });
  });

  const close = () => new Promise(resolve => {
    if (closed) return resolve(); closed = true;
    simulator.stop(); clearInterval(demoTimer); clearInterval(guardTimer); clearTimeout(family.changeTimer);
    app.pool?.stop(); bot.stop(); escalationService.stop(); routines.stop(); family.outbox.stop(); live.stop();
    const finish = () => { try { db.close(); } catch { /* đã đóng */ } resolve(); };
    if (!server.listening) return finish();
    server.close(finish); server.closeAllConnections();
  });
  return Object.assign(app, { server, start, close, routes: handleApi.routes });
}

/** Địa chỉ để mở từ điện thoại trong nhà, chỉ có nghĩa khi HOST=0.0.0.0. */
const lanAddresses = () => Object.values(os.networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal).map(a => a.address);

function explainStartError(err, port, name = 'PORT') {
  if (err.code === 'EADDRINUSE') return `Cổng ${port} đang bị chương trình khác dùng. Có thể một cửa sổ BKnight khác đang mở: hãy đóng nó. Nếu không phải, sửa dòng ${name} trong tệp .env thành số khác, ví dụ ${port + 10}.`;
  if (err.code === 'EACCES') return `Windows không cho dùng cổng ${port}. Sửa dòng ${name} trong tệp .env thành số khác, ví dụ ${port + 10}.`;
  return err.message;
}
/** Mở trình duyệt khi máy chủ đã thật sự chạy. Chỉ làm khi mở từ tệp .bat, và chỉ ở lần mở đầu, không làm khi tự chạy lại. */
function openBrowser(port) { if (process.platform === 'win32' && process.env.BKNIGHT_OPEN === '1') require('node:child_process').spawn('cmd', ['/c', 'start', '', `http://localhost:${port}`], { windowsHide: true, stdio: 'ignore' }).unref(); }
/** Lỗi bất ngờ: ghi lại rồi thoát, để tệp .bat tự mở lại. Trạng thái dở dang nằm trong cơ sở dữ liệu nên không mất. */
function installCrashHandlers() {
  process.on('unhandledRejection', err => log.error('Lỗi chưa xử lý:', err?.stack || err));
  process.on('uncaughtException', err => { log.error('Lỗi nặng, đang khởi động lại:', err?.stack || err); process.exit(70); });
}

if (require.main === module) {
  installCrashHandlers(); log.toFile(path.join(LOCAL_DIR, 'logs', 'trinh-dien.log'));
  const port = THRESHOLDS.SERVER_PORT;
  Promise.resolve().then(() => createAppServer()).then(async app => {
    await app.start(port);
    log.info(`BKnight đang chạy: http://localhost:${port}`); openBrowser(port);
    const stop = () => app.close().then(() => process.exit(0)); process.once('SIGINT', stop); process.once('SIGTERM', stop);
  }).catch(err => { log.error(explainStartError(err, port)); process.exit(err.code === 'EADDRINUSE' ? 98 : 1); });
}

module.exports = { createAppServer, explainStartError, installCrashHandlers, lanAddresses, openBrowser };
