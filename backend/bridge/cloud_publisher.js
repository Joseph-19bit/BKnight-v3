const STATUSES = new Set(['scored', 'waiting', 'unavailable', 'error']);

/**
 * Dữ liệu công khai của bản đám mây. Mặc định KHÔNG kèm tọa độ: vị trí sinh hoạt là chuyện riêng của gia đình.
 * position chỉ bật khi đặt "publishPosition": true trong .local/cloud-link.json, với sự đồng ý của người trong phòng.
 */
function cloudSnapshot(model, targets, now = Date.now(), { position = false } = {}) {
  const status = STATUSES.has(model?.status) ? model.status : 'unavailable';
  const fresh = status === 'scored' && Number.isFinite(model.tsMs) &&
    model.tsMs <= now && now - model.tsMs <= 3000 && targets?.length === 1;
  const result = { tsMs: fresh ? model.tsMs : now, status: status === 'scored' && !fresh ? 'waiting' : status };
  const warning = model?.warnings?.[0];
  if (Number.isFinite(warning?.tsMs) && warning.tsMs <= now && Number.isFinite(warning.score) &&
      warning.score >= 0 && warning.score <= 1) result.lastWarning = { tsMs: warning.tsMs, score: warning.score };
  if (Number.isFinite(model?.threshold) && model.threshold >= 0 && model.threshold <= 1) result.threshold = model.threshold;
  if (fresh && Number.isFinite(model.score) && model.score >= 0 && model.score <= 1 && typeof model.suspected === 'boolean') {
    result.score = model.score;
    result.suspected = model.suspected;
    if (position && [model.xMm, model.yMm, model.speedCms].every(Number.isFinite)) {
      Object.assign(result, { xMm: model.xMm, yMm: model.yMm, speedCms: model.speedCms });
    }
  } else if (result.status === 'scored') result.status = 'waiting';
  return result;
}

function createCloudPublisher(url, token, send = fetch) {
  if (!url && !token) return null;
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || token?.length < 32 || !token) {
    throw new Error('Cloud publishing requires an HTTPS URL and a token of at least 32 characters.');
  }
  let nextAt = 0, pending = false, failed = false;
  return async (snapshot) => {
    const now = Date.now();
    if (pending || now < nextAt) return;
    nextAt = now + 2000;
    pending = true;
    try {
      const response = await send(endpoint, { method: 'POST', redirect: 'error',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(snapshot), signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      await response.body?.cancel();
      if (failed) console.log('Cloud connection restored.');
      failed = false;
    } catch {
      if (!failed) console.warn('Cloud publishing failed; retrying automatically.');
      failed = true;
    } finally { pending = false; }
  };
}

module.exports = { cloudSnapshot, createCloudPublisher };
