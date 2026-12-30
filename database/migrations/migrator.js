const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
require('../../backend/config/env').loadEnv();
const { backupDatabase, restoreLatest, isHealthy } = require('./backup');

const DB_DIR = path.resolve(__dirname, '..', 'data');
const demoMode = () => process.env.DEMO_MODE === 'true' && process.env.NODE_ENV !== 'production';
const DB_PATH = path.join(DB_DIR, demoMode() ? 'radar_demo.db' : 'radar_care.db');
const read = (...parts) => fs.readFileSync(path.resolve(__dirname, '..', ...parts), 'utf8');

function ensureColumn(db, table, column, definition) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
}

/**
 * Các bước nâng cấp cấu trúc dữ liệu, đánh số bằng PRAGMA user_version.
 * Chỉ thêm, không xóa hay đổi nghĩa cột cũ, để bản 2.1 vẫn mở lại được. Muốn đổi thêm thì viết bước mới ở cuối.
 */
const MIGRATIONS = [
  function v1_legacy(db) { // gom các bản vá cột của những bản trước 2.1
    for (const [table, column, definition] of [
      ['rooms', 'house_id', 'TEXT'], ['room_objects', 'zone_role', 'TEXT'], ['rooms', 'floor_label', "TEXT NOT NULL DEFAULT 'Tầng 1'"],
      ['rooms', 'background_image', 'TEXT'], ['rooms', 'door_status', "TEXT NOT NULL DEFAULT 'Đóng (An toàn)'"],
      ['devices', 'battery_pct', 'INTEGER NOT NULL DEFAULT 100'], ['devices', 'offline_threshold_sec', 'INTEGER NOT NULL DEFAULT 20'],
      ['caregivers', 'channel', "TEXT NOT NULL DEFAULT 'ZALO'"], ['caregivers', 'wait_seconds', 'INTEGER NOT NULL DEFAULT 12'], ['caregivers', 'zalo_bot_chat_id', 'TEXT'],
      ['fall_events', 'responder_id', 'TEXT'], ['fall_events', 'arrival_deadline', 'INTEGER'], ['fall_events', 'reason_tag', 'TEXT'],
      ['fall_events', 'trigger_reason', 'TEXT'], ['fall_events', 'source', "TEXT NOT NULL DEFAULT 'UNKNOWN'"], ['fall_events', 'trajectory_json', 'TEXT'],
      ['telemetry_logs', 'source', "TEXT NOT NULL DEFAULT 'UNKNOWN'"]
    ]) ensureColumn(db, table, column, definition);
    db.exec('CREATE INDEX IF NOT EXISTS idx_telemetry_device_ts ON telemetry_logs (device_id, ts_ms)');
    db.exec("UPDATE rooms SET house_id = 'house-01' WHERE id = 'room-01' AND house_id IS NULL");
  },
  function v2_bknight3(db) {
    for (const [table, column, definition] of [
      ['rooms', 'radar_flip_x', 'INTEGER'],            // NULL = theo RADAR_FLIP_X trong .env như bản cũ
      ['room_zones', 'idle_remind_min', 'INTEGER'], ['room_objects', 'idle_remind_min', 'INTEGER'],
      ['elderly_profiles', 'idle_remind_min', 'INTEGER'], ['elderly_profiles', 'idle_notify', 'INTEGER NOT NULL DEFAULT 0'],
      ['elderly_profiles', 'alert_mode', "TEXT NOT NULL DEFAULT 'SEQUENCE'"], ['elderly_profiles', 'report_hour', 'INTEGER'], ['elderly_profiles', 'report_last_day', 'TEXT'], ['elderly_profiles', 'phone', 'TEXT'],
      ['caregivers', 'duty_days', 'INTEGER'], ['caregivers', 'duty_from', 'INTEGER'], ['caregivers', 'duty_to', 'INTEGER'],
      ['devices', 'provisioned', 'INTEGER NOT NULL DEFAULT 0'], ['devices', 'pause_started_at', 'INTEGER'], ['devices', 'pause_reminded_at', 'INTEGER'], ['devices', 'health_json', 'TEXT'],
      ['fall_events', 'next_step_at', 'INTEGER'], ['fall_events', 'remind_round', 'INTEGER NOT NULL DEFAULT 0'], ['fall_events', 'evidence_json', 'TEXT'],
      ['fall_events', 'fell_at', 'INTEGER'], ['fall_events', 'closed_by', 'TEXT'], ['fall_events', 'others_present', 'INTEGER NOT NULL DEFAULT 0']
    ]) ensureColumn(db, table, column, definition);
    db.exec(read('schemas', '003_v3.sql'));
  }
];
const LATEST = MIGRATIONS.length;

/** Vị trí mẫu để bản trình diễn vừa mở đã có đốm sáng trên bản đồ. Chỉ dùng cho dữ liệu mẫu. */
function seedInitialTelemetry(db) {
  const now = Date.now(), insert = db.prepare(`INSERT INTO telemetry_logs (device_id, ts_ms, raw_x, raw_y, room_x, room_y, speed_mps, zone_type, fsm_state, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'NORMAL', 'SIMULATED')`);
  for (const [id, x, y, zone] of [['radar-room-01', 2.35, 1.75, 'WALK_ZONE'], ['radar-room-02', 1.45, 1.4, 'REST_ZONE'], ['radar-room-03', 2.6, 1.9, 'WALK_ZONE']]) {
    if (db.prepare('SELECT 1 FROM telemetry_logs WHERE device_id = ?').get(id)) continue;
    for (const [ago, dx, v] of [[4000, 0.35, 0.45], [2000, 0.15, 0.32], [500, 0, 0.08]]) insert.run(id, now - ago, x - dx, y - dx / 2, x - dx, y - dx / 2, v, zone);
  }
}

function open(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 4000; PRAGMA foreign_keys = ON;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  return db;
}

/**
 * Mở cơ sở dữ liệu, sao lưu nếu sắp nâng cấp, rồi nâng cấp. Tệp hỏng thì cất riêng ra và lấy bản sao lưu gần nhất.
 * @param {string} [customPath] đường dẫn tệp, hoặc ':memory:'
 * @param {{seedDemo?: boolean}} [options] seedDemo: có nạp nhà mẫu vào tệp trống không
 */
function initializeDatabase(customPath, { seedDemo } = {}) {
  const file = customPath || DB_PATH, notes = [];
  if (file !== ':memory:') {
    fs.mkdirSync(path.join(path.dirname(file), 'uploads'), { recursive: true });
    if (fs.existsSync(file) && !isHealthy(file)) notes.push(restoreLatest(file));
  }
  const db = open(file);
  const isNew = !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'rooms'").get();
  const from = db.prepare('PRAGMA user_version').get().user_version;
  if (!isNew && from < LATEST && file !== ':memory:') notes.push('Đã sao lưu dữ liệu cũ trước khi nâng cấp: ' + path.basename(backupDatabase(db, file, 'truoc-nang-cap')));

  db.exec(read('schemas', '001_init.sql'));
  for (let v = from; v < LATEST; v++) {
    db.exec('BEGIN');
    try { MIGRATIONS[v](db); db.exec(`PRAGMA user_version = ${v + 1}`); db.exec('COMMIT'); } catch (err) { db.exec('ROLLBACK'); db.close(); throw new Error(`Không nâng cấp được dữ liệu ở bước ${v + 1}: ${err.message}`); }
  }
  // Bản cũ lưu nhầm góc vẽ (90) làm góc xoay sau khi bấm "Lưu sơ đồ", khiến tọa độ radar thật bị xoay 90 độ. Bản 2.1 mở xen kẽ có thể ghi lại lỗi này.
  db.exec("UPDATE rooms SET radar_angle_deg = 0 WHERE radar_angle_deg = 90 AND EXISTS (SELECT 1 FROM sensors s WHERE s.room_id = rooms.id AND s.angle_deg = 90)");

  const empty = db.prepare('SELECT COUNT(*) AS n FROM houses').get().n === 0;
  if (empty && (seedDemo ?? (file === ':memory:' || process.env.SEED_DEMO === 'true' || demoMode()))) { db.exec(read('seeds', 'seed_demo.sql')); seedInitialTelemetry(db); }
  for (const note of notes) { console.log(note); db.prepare("INSERT INTO command_logs (created_at, category, command_type, actor, summary, status) VALUES (?, 'SYSTEM', 'DATABASE', 'BKnight', ?, 'WARN')").run(Date.now(), note); }
  return db;
}

module.exports = { DB_PATH, DB_DIR, LATEST, initializeDatabase };
