const { loadEnv } = require('./env');

loadEnv();

const FSM_STATES = {
  NORMAL: 'NORMAL',
  SUSPECT: 'SUSPECT',                 // vừa có di chuyển nhanh đột ngột, đang xem tiếp
  PRE_ALERT: 'PRE_ALERT',             // đủ nghi ngờ, đang đếm ngược
  CONFIRMED_ALERT: 'CONFIRMED_ALERT', // đã báo người thân, chưa ai nhận
  ACKNOWLEDGED: 'ACKNOWLEDGED',       // có người đang tới
  ESCALATED: 'ESCALATED',             // đã báo người kế tiếp
  RESOLVED: 'RESOLVED'
};

const ZONE_TYPES = {
  REST_ZONE: 'REST_ZONE',
  HIGH_RISK_ZONE: 'HIGH_RISK_ZONE',
  EXIT_ZONE: 'EXIT_ZONE',
  IGNORE_ZONE: 'IGNORE_ZONE',
  WALK_ZONE: 'WALK_ZONE'
};

const offline = Number(process.env.OFFLINE_THRESHOLD_SEC || 20) * 1000;
/**
 * preAlertMs: từ lúc di chuyển nhanh tới lúc bắt đầu đếm ngược. confirmMs: thời gian đếm ngược.
 * minWaitMs, maxWaitMs: kẹp thời gian chờ mỗi người thân. arrivalMs: đã nhận "đang tới" thì bao lâu sau hỏi lại.
 */
const SLA_PRESETS = {
  demo: { mode: 'demo', preAlertMs: 3500, confirmMs: 4500, minWaitMs: 3000, maxWaitMs: 20000, arrivalMs: 15000, remindMs: 20000, heartbeatTimeoutMs: offline },
  live: { mode: 'live', preAlertMs: 3500, confirmMs: 4500, minWaitMs: 30000, maxWaitMs: 900000, arrivalMs: 300000, remindMs: 120000, heartbeatTimeoutMs: offline },
  production: { mode: 'production', preAlertMs: 3500, confirmMs: 4500, minWaitMs: 30000, maxWaitMs: 900000, arrivalMs: 300000, remindMs: 120000, heartbeatTimeoutMs: Math.max(60000, offline) }
};

const THRESHOLDS = {
  ZALO_48H_WINDOW_MS: 48 * 3600 * 1000,
  HEARTBEAT_POLL_MS: 2000,
  SERVER_PORT: Number(process.env.PORT || 3000)
};

module.exports = { FSM_STATES, ZONE_TYPES, SLA_PRESETS, THRESHOLDS };
