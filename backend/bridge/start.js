/** Chạy BKnight với radar thật. Dùng: node backend/bridge/start.js (hoặc bấm đúp CHAY-RADAR-THAT.bat) */
const path = require('node:path');
const { ROOT, LOCAL_DIR, readJson } = require('../config/secrets');
require('../config/env').loadEnv();

const legacy = readJson(path.join(LOCAL_DIR, 'radar-link.json'), {});
const port = Number(process.env.RADAR_WEB_PORT || legacy.webPort || 3002);
// Radar thật không bao giờ được chạy ở chế độ trình diễn: bản 2.1 ép DEMO_MODE=true ở đây nên ai cũng xem được dữ liệu khi chưa đăng nhập.
Object.assign(process.env, { DEMO_MODE: 'false', PORT: String(port), ...(process.env.NODE_ENV === 'production' ? {} : { NODE_ENV: 'development' }) });

const { createAppServer, explainStartError, installCrashHandlers, lanAddresses, openBrowser } = require('../app/server');
const { DeviceRegistry } = require('./device_registry');
const { DevicePool } = require('./device_pool');
const { RadarRecording } = require('./recording');
const { ModelShadow } = require('./model_shadow');
const { cloudSnapshot, createCloudPublisher } = require('./cloud_publisher');
const log = require('../services/logger');

async function main() {
  installCrashHandlers(); log.toFile(path.join(LOCAL_DIR, 'logs', 'radar.log'));
  const cloud = readJson(path.join(LOCAL_DIR, 'cloud-link.json'), {}), model = readJson(path.join(LOCAL_DIR, 'model-test.json'), {});
  const publish = createCloudPublisher(process.env.CLOUD_INGEST_URL || cloud.url, process.env.CLOUD_INGEST_TOKEN || cloud.token);
  const recording = new RadarRecording(path.join(LOCAL_DIR, 'recordings'));
  const modelShadow = model.python ? new ModelShadow(model.python, path.join(ROOT, 'scripts', 'radar_model_worker.py')) : null;

  const app = createAppServer({ dbPath: path.join(LOCAL_DIR, 'radar-live-prototype.db'), hardwareMode: true, recording, modelShadow, seedDemo: false });
  app.db.exec("UPDATE devices SET status = 'OFFLINE', last_heartbeat_at = 0");
  let publishedAt = 0;
  app.pool = new DevicePool({ app, registry: new DeviceRegistry(), onFrame: (roomId, frame, snapshot) => {
    recording.add(roomId, frame.targets, frame.tsMs, snapshot?.state || null);
    app.setupWalk.add(roomId, frame.targets);
    if (publish && roomId === app.pipeline.activeRoomId && Date.now() - publishedAt > 2000) { publishedAt = Date.now(); void publish(cloudSnapshot(modelShadow?.snapshot(), frame.targets, Date.now(), { position: cloud.publishPosition === true })); }
  } });

  await app.start(port);
  app.pool.start();
  log.info(`BKnight đang chạy: http://localhost:${port}`); openBrowser(port);
  if (process.env.HOST === '0.0.0.0') log.info('Mở từ điện thoại cùng Wi-Fi: ' + lanAddresses().map(a => `http://${a}:${port}`).join(' hoặc '));
  if (!app.pool.registry.list().length) log.info('Chưa gắn radar nào. Mở trang web và làm theo các bước cài đặt.');

  let stopPortal, demo;
  if (cloud.portalEnabled && publish) {
    demo = createAppServer({ botOptions: false, dbPath: path.join(LOCAL_DIR, 'portal-demo.db'), seedDemo: true, customNotifier: { name: 'Demo', send: async () => ({ ok: true, mode: 'SIMULATED' }), getStatus: () => ({ name: 'Demo', configured: false, mode: 'SIMULATED', demo: true }) } });
    await demo.start(0);
    stopPortal = require('./portal_relay').startPortalRelay({ url: cloud.url.replace(/\/live$/, '/portal'), token: cloud.token, webPort: port, demoPort: demo.server.address().port });
  }
  const stop = async () => { stopPortal?.(); recording.stop(); modelShadow?.close(); await demo?.close(); await app.close(); process.exit(0); };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
}

main().catch(err => { log.error(explainStartError(err, port, 'RADAR_WEB_PORT')); process.exit(err.code === 'EADDRINUSE' ? 98 : 1); });
