/* Một kết nối SSE dùng chung cho mọi thẻ đang mở của trình duyệt. Thẻ nào im lặng quá 15 giây thì coi như đã đóng. */
const ports = new Map();
let source = null, retry = 0, lastState = null, link = 'wait';

const tell = message => { for (const port of ports.keys()) port.postMessage(message); };
function open() {
  clearTimeout(retry); if (source) source.close();
  source = new EventSource('/api/stream');
  source.onopen = () => { link = 'open'; tell({ type: 'open' }); };
  for (const type of ['state', 'live', 'chat', 'log', 'storage-alert']) source.addEventListener(type, e => { const data = JSON.parse(e.data); if (type === 'state') lastState = data; tell({ type, data }); });
  source.onerror = () => { link = 'lost'; tell({ type: 'lost' }); if (source.readyState === EventSource.CLOSED) { clearTimeout(retry); retry = setTimeout(open, 3000); } };
}
function sweep() {
  const now = Date.now(); for (const [port, seen] of ports) if (now - seen > 120000) ports.delete(port); // thẻ ẩn bị trình duyệt làm chậm đồng hồ, nên chờ lâu
  if (!ports.size && source) { source.close(); source = null; clearTimeout(retry); lastState = null; link = 'wait'; }
}
setInterval(sweep, 10000);
onconnect = event => {
  const port = event.ports[0];
  port.onmessage = ({ data }) => {
    if (data === 'bye') { ports.delete(port); sweep(); return; }
    const isNew = !ports.has(port); ports.set(port, Date.now());
    if (data === 'restart' || !source) return open();
    if (isNew && link === 'open') { port.postMessage({ type: 'open' }); if (lastState) port.postMessage({ type: 'state', data: lastState }); }
  };
};
