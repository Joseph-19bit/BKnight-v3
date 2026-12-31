const { monoNow, toWall } = require('../config/clock');

function cloudSnapshot(model, frame, snapshot, now = monoNow()) {
  const fresh = model?.status === 'scored' && model.tsMs <= now && now - model.tsMs < 3000 &&
    frame.targets.length === 1 && Number.isFinite(model.score) && model.score >= 0 && model.score <= 1;
  const state = snapshot?.state;
  return {
    version:2, sharing:true, tsMs:Math.round(toWall(frame.tsMs)),
    targets:frame.targets.map(t => ({ x:t.x_mm/1000, y:t.y_mm/1000, speed:t.speed_cms/100 })),
    state:['CONFIRMED_ALERT','ESCALATED','ACKNOWLEDGED'].includes(state) ? 'alert' :
      ['PRE_ALERT','SUSPECT'].includes(state) ? 'suspect' :
      ['NORMAL','RESOLVED'].includes(state) ? 'monitoring' : 'unknown',
    status:fresh ? 'scored' : !model || model.status === 'unavailable' ? 'unavailable' :
      model.status === 'error' ? 'error' : 'waiting',
    ...(fresh ? { score:model.score } : {})
  };
}

function exhibition(publish) {
  let roomId, until = 0, since = 0, lastFrame = 0, lastAck = 0, failure = '';
  const status = () => !lastFrame || monoNow()-lastFrame > 3000 ? 'Chưa nhận được khung radar mới.' :
    failure || (lastAck && monoNow()-lastAck < 3000 ? 'Vercel đã nhận dữ liệu.' : 'Đang chờ Vercel phản hồi…');
  const view = () => ({ url:'https://opc-2026.vercel.app/', configured:!!publish, status:status(), roomId:monoNow() < until ? roomId : null, until:toWall(until) });
  function stop() {
    if (!until) return;
    until = 0;
    if (publish) void publish({ version:2, sharing:false, tsMs:Date.now() });
  }
  return {
    view, stop,
    start(id) {
      if (!publish) throw Error('Chưa nối đám mây.');
      since = monoNow();
      lastFrame = lastAck = 0;
      failure = '';
      until = since + 8 * 3600000;
      roomId = id;
    },
    update(id, frame, snapshot, model) {
      const now = monoNow();
      if (!until) return;
      if (now >= until) return stop();
      if (id !== roomId || frame.tsMs < since || now - frame.tsMs > 800) return;
      lastFrame = now;
      const session = since;
      Promise.resolve(publish(cloudSnapshot(model,frame,snapshot,now))).then(code => {
        if (!code || session !== since || !until) return;
        if (code === 200) { lastAck = monoNow(); failure = ''; }
        else failure = code === 401 ? 'Vercel từ chối khóa EXHIBITION_TOKEN.' :
          code === 400 ? 'Kiểm tra đồng hồ máy tính và dữ liệu radar.' : 'Không gửi được dữ liệu. Đang thử lại…';
      });
    }
  };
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
    const stop = snapshot.sharing === false;
    if (!stop && (pending || now < nextAt)) return;
    nextAt = now + 500;
    if (!stop) pending = true;
    let status = 503;
    try {
      const response = await send(endpoint, { method: 'POST', redirect: 'error',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(snapshot), signal: AbortSignal.timeout(5000) });
      status = response.status || 200;
      if (!response.ok) throw new Error('HTTP ' + response.status);
      await response.body?.cancel();
      if (failed) console.log('Cloud connection restored.');
      failed = false;
      return 200;
    } catch {
      if (!failed) console.warn('Cloud publishing failed; retrying automatically.');
      failed = true;
      return status;
    } finally { if (!stop) pending = false; }
  };
}

module.exports = { exhibition, cloudSnapshot, createCloudPublisher };
