const { Notifier } = require('./notifier');
const { randomUUID } = require('node:crypto');
const { getOaToken } = require('./zalo_tokens');

function zbsBody(notification, templateId) {
  const source = notification.zaloApiPayload?.body?.template_data || {};
  const { event_id, ...defaultFields } = source;
  let data = defaultFields;
  if (process.env.ZALO_ZBS_FIELDS) {
    const fields = JSON.parse(process.env.ZALO_ZBS_FIELDS);
    if (!fields || Array.isArray(fields) || typeof fields !== 'object' || !Object.keys(fields).length) {
      throw new Error('ZALO_ZBS_FIELDS phải là ánh xạ tên trường mẫu sang trường cảnh báo');
    }
    data = Object.fromEntries(Object.entries(fields).map(([key, value]) => {
      if (typeof value !== 'string' || !Object.hasOwn(source, value)) throw new Error('Trường mẫu Zalo không hợp lệ');
      return [key, source[value]];
    }));
  }
  const phone = String(notification.recipientPhone || notification.zaloApiPayload?.body?.phone || '').replace(/^\+/, '');
  if (!/^84\d{9,10}$/.test(phone) || !Object.keys(data).length) throw new Error('Thiếu số điện thoại Việt Nam hoặc dữ liệu mẫu');
  return { phone, template_id: templateId, template_data: data, tracking_id: randomUUID() };
}

/**
 * Zalo Notifier implementation supporting:
 * - Zalo OA consultation and ZBS Template Message via environment tokens
 * - Automatic safe simulation mode (logs formatted payload to console) when tokens are absent
 */
class ZaloNotifier extends Notifier {
  constructor({ fetchImpl = globalThis.fetch } = {}) {
    super('ZaloNotifier');
    this.fetchImpl = fetchImpl;
  }

  getTokens() {
    return {
      oaAccessToken: (process.env.ZALO_OA_ACCESS_TOKEN || '').trim(),
      // ZALO_ZNS_* are deprecated aliases.
      znsAccessToken: (process.env.ZALO_ZBS_ACCESS_TOKEN || process.env.ZALO_ZNS_ACCESS_TOKEN || '').trim(),
      znsTemplateId: (process.env.ZALO_ZBS_TEMPLATE_ID || process.env.ZALO_ZNS_TEMPLATE_ID || '').trim()
    };
  }

  getStatus() {
    const { oaAccessToken, znsAccessToken, znsTemplateId } = this.getTokens();
    const refreshConfigured = Boolean(process.env.ZALO_REFRESH_TOKEN && process.env.ZALO_APP_ID && process.env.ZALO_APP_SECRET);
    const hasOa = Boolean(oaAccessToken || refreshConfigured);
    const hasZns = Boolean((znsAccessToken || refreshConfigured) && znsTemplateId);
    return {
      name: this.name,
      configured: hasOa || hasZns,
      hasOaToken: hasOa,
      hasZnsToken: hasZns,
      demo: require('../config/auth').demoEnabled(),
      zbsConfigured: hasZns,
      costMode: process.env.ZALO_COST_MODE === 'PAID_ALLOWED' ? 'PAID_ALLOWED' : 'FREE_ONLY',
      mode: hasOa || hasZns ? 'LIVE' : 'SIMULATED'
    };
  }

  async send(notification) {
    if (require('../config/auth').demoEnabled()) return { ok: true, mode: 'SIMULATED', channel: notification.channel };
    if (process.env.ZALO_COST_MODE !== 'PAID_ALLOWED' &&
        (notification.channel !== 'OA_CS' || notification.freeEligible !== true)) {
      return { ok: false, retry: false, mode: 'FREE_ONLY', error: 'Cửa sổ OA miễn phí đã hết hoặc chưa được xác minh' };
    }
    const tokens = this.getTokens();
    const { znsTemplateId } = tokens;
    const useZns = notification.channel === 'ZBS_TEMPLATE';
    const refreshed = process.env.ZALO_REFRESH_TOKEN ? await getOaToken() : '';
    const oaAccessToken = refreshed || tokens.oaAccessToken;
    const znsAccessToken = refreshed || tokens.znsAccessToken;

    if (useZns && znsAccessToken && znsTemplateId && this.fetchImpl) {
      const body = zbsBody(notification, znsTemplateId);
      const res = await this.fetchImpl('https://business.openapi.zalo.me/message/template', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          access_token: znsAccessToken
        },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify(body)
      });
      const json = await res.json().catch(() => ({}));
      const ok = res.ok && json.error === 0;
      return {
        ok,
        mode: 'LIVE',
        channel: notification.channel,
        apiResponse: json,
        error: ok ? null : json.message || `HTTP ${res.status}`
      };
    }

    if (!useZns && oaAccessToken && notification.zaloApiPayload?.endpoint && this.fetchImpl) {
      const res = await this.fetchImpl(notification.zaloApiPayload.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          access_token: oaAccessToken
        },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify(notification.zaloApiPayload.body)
      });
      const json = await res.json().catch(() => ({}));
      const ok = res.ok && json.error === 0;
      return {
        ok,
        mode: 'LIVE',
        channel: notification.channel,
        apiResponse: json,
        error: ok ? null : json.message || `HTTP ${res.status}`
      };
    }

    if (process.env.NODE_ENV === 'production') return { ok: false, retry: false, mode: 'UNCONFIGURED', error: 'Missing channel credentials or payload' };
    // Local simulation when the selected channel has no credentials.
    return {
      ok: true,
      mode: 'SIMULATED',
      channel: notification.channel,
      reason: 'SIMULATED · Chưa cấu hình thông tin Zalo cho kênh này'
    };
  }
}

module.exports = { ZaloNotifier };
