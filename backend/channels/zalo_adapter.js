const crypto = require('node:crypto');
const { THRESHOLDS } = require('../config/constants');
const { alertText } = require('./family_messages');

/**
 * Verify Zalo OA Webhook HMAC/SHA-256 signature:
 * mac = sha256(appId + data + timeStamp + OAsecretKey)
 */
function verifyZaloSignature({ appId, data, timeStamp, oaSecretKey, signatureHeader }) {
  if (!signatureHeader || !oaSecretKey) return false;
  const expected = crypto
    .createHash('sha256')
    .update(`${appId}${data}${timeStamp}${oaSecretKey}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(String(signatureHeader).replace(/^mac=/i, '').trim(), 'utf8');
  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

/**
 * Determine whether caregiver is inside Zalo OA's 48-hour free interactive window.
 */
function isWithin48hWindow(caregiver, nowMs = Date.now()) {
  if (!caregiver || !/^\d+$/.test(String(caregiver.zalo_user_id || '')) || !caregiver.last_zalo_interaction_at) return false;
  const age = nowMs - caregiver.last_zalo_interaction_at;
  return age >= 0 && age <= THRESHOLDS.ZALO_48H_WINDOW_MS;
}

function canSendConsultation(caregiver, nowMs = Date.now()) {
  if (!caregiver?.zalo_user_id || !caregiver.last_zalo_interaction_at) return false;
  const age = nowMs - caregiver?.last_zalo_interaction_at;
  return Number.isFinite(age) && age >= 0 && age <= 7 * 24 * 3600 * 1000;
}

function buildZbsPayload(caregiver, elderly, room, event) {
  return {
    endpoint: 'https://business.openapi.zalo.me/message/template',
    body: {
      phone: String(caregiver.phone_e164).replace(/^\+/, ''),
      template_data: {
        elderly_name: elderly.full_name,
        room_name: room.name,
        zone_name: event.zone_name,
        coord_xy: `(${event.last_x.toFixed(2)}, ${event.last_y.toFixed(2)})`,
        event_time: new Date(event.triggered_at).toLocaleTimeString('vi-VN', { hour12: false }),
        event_id: event.id
      }
    }
  };
}

/**
 * Build Zalo notification dispatch payload using Adapter Pattern:
 * - Within 48h window -> Zalo OA v3 Consultation Interactive Message (/v3.0/oa/message/cs)
 * - Consultation can be paid after 48h, subject to the 7-day OpenAPI eligibility window.
 * - Otherwise use an approved ZBS Template Message.
 */
function buildAlertDispatch({ caregiver, elderly, room, event, snapshotSvg, isEscalation = false, nowMs = Date.now() }) {
  const within48h = isWithin48hWindow(caregiver, nowMs);
  const eligible = canSendConsultation(caregiver, nowMs);
  const preferZbs = process.env.RADAR_LIVE_ALERTS === 'true' || process.env.ZALO_ALERT_CHANNEL === 'ZBS_TEMPLATE' ||
    (!process.env.ZALO_ALERT_CHANNEL && Boolean(process.env.ZALO_ZBS_TEMPLATE_ID));
  const freeOnly = process.env.ZALO_COST_MODE !== 'PAID_ALLOWED';
  const channel = require('../config/auth').demoEnabled() ? 'OA_CS' : freeOnly
    ? within48h ? 'OA_CS' : 'OA_UNAVAILABLE'
    : preferZbs ? 'ZBS_TEMPLATE' : eligible ? 'OA_CS' : 'ZBS_TEMPLATE';
  const text = alertText({ elderly, room, event, escalation: isEscalation, simulated: event.source === 'SIMULATED', guide: false });

  const buttons = [
    { title: 'Tôi đang tới', type: 'oa.query.show', payload: `#ack_coming:${event.id}`, style: 'primary' },
    { title: 'Báo nhầm', type: 'oa.query.show', payload: `#false_alarm:${event.id}`, style: 'default' },
    { title: 'Đã an toàn', type: 'oa.query.show', payload: `#resolved:${event.id}`, style: 'default' },
    { title: 'Gọi 115', type: 'oa.query.show', payload: `#call_115:${event.id}`, style: 'danger' }
  ];

  // Production Zalo OpenAPI v3 payload shape (for reference & live adapter integration)
  const zaloApiPayload = channel === 'OA_UNAVAILABLE' ? null : channel === 'OA_CS'
    ? {
        endpoint: 'https://openapi.zalo.me/v3.0/oa/message/cs',
        body: {
          recipient: { user_id: caregiver.zalo_user_id },
          message: {
            text,
            attachment: {
              type: 'template',
              payload: { buttons }
            }
          }
        }
      }
    : buildZbsPayload(caregiver, elderly, room, event);

  return {
    channel,
    within48h,
    text,
    buttons,
    snapshotSvg,
    zaloApiPayload
  };
}

module.exports = {
  verifyZaloSignature,
  isWithin48hWindow,
  canSendConsultation,
  buildZbsPayload,
  buildAlertDispatch
};
