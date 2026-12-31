import { RoomMap } from './frontend/components/room_map.js';
import { h, fill } from './frontend/app/dom.js';

const el = id => document.getElementById(id);
const map = new RoomMap({label:'Vị trí tương đối với radar'});
el('map').append(map.node);
map.setPlan({room:{width_m:12,height_m:6}, sensors:[{x_m:6,y_m:0,angle_deg:90}]});
const format = value => value.toLocaleString('vi-VN',{maximumFractionDigits:2});
let trail = [], expiry, next, current, failures = 0;

function clear(message, title) {
  clearTimeout(expiry);
  trail = [];
  map.setPeople([]);
  el('connection').className = '';
  el('connection').textContent = message;
  el('assessment').textContent = title;
  el('notice').dataset.state = '';
  el('score').textContent = el('count').textContent = '—';
  fill(el('targets'));
}

function render(data, elapsed) {
  const live = data.live;
  const stale = () => clear('Dữ liệu cũ','Mất tín hiệu cập nhật');
  if (data.stale) return stale();
  if (!live?.sharing) return clear('Chưa chia sẻ','Đang chờ phiên trình diễn');
  const left = 3000 - data.ageMs - elapsed;
  if (!(left > 0)) return stale();
  clearTimeout(expiry);
  expiry = setTimeout(stale,left);
  const points = live.targets;
  el('connection').className = 'on';
  el('connection').textContent = 'Trực tuyến';
  el('updated').textContent = new Date(live.tsMs).toLocaleTimeString('vi-VN');
  el('notice').dataset.state = live.state;
  el('assessment').textContent = ({
    suspect:'Đang phân tích dấu hiệu bất thường', alert:'Cảnh báo nghi té ngã',
    monitoring:!points.length ? 'Chưa có mục tiêu' : points.some(p => p.speed !== 0) ? 'Phát hiện chuyển động' : 'Đang theo dõi'
  })[live.state] || 'Chưa đủ dữ liệu đánh giá';
  el('score').textContent = live.status === 'scored' ? format(live.score) :
    ({unavailable:'Chưa bật',error:'Gặp lỗi',waiting:'Đang chờ'})[live.status] || '—';
  el('count').textContent = points.length;
  fill(el('targets'), points.map(p => h('div',{class:'target'},
    h('span',{},format(Math.hypot(p.x,p.y))+' m'),h('span',{},format(p.speed)+' m/s'))));
  const people = points.filter(p => p.y >= 0 && p.y <= 6 && Math.abs(p.x) <= 6)
    .map((p,i) => ({id:i,x:p.x+6,y:p.y,state:'NORMAL'}));
  const single = points.length === 1 && people.length === 1;
  const prev = trail.at(-1), p = people[0];
  if (!single || !prev || live.tsMs - prev.at > 1800 || Math.hypot(prev.x-p.x,prev.y-p.y)>1.5) trail = [];
  map.node.classList.toggle('smooth', !!trail.length);
  if (single) {
    if (prev?.at !== live.tsMs) trail.push({...p, at:live.tsMs});
    trail = trail.filter(t => live.tsMs-t.at < 3000);
    p.trail = trail.map(t => [t.x,t.y]);
  }
  map.setPeople(people);
}

async function refresh() {
  clearTimeout(next);
  current?.abort();
  current = null;
  if (document.hidden) return clear('Tạm dừng','Chờ cập nhật');
  const req = current = new AbortController(), start = performance.now();
  let period = 1000;
  const timer = setTimeout(() => req.abort(), 3000);
  try {
    const res = await fetch('/api/live',{cache:'no-store',signal:req.signal});
    if (!res.ok) throw Error();
    const data = await res.json();
    if (current !== req) return;
    render(data,performance.now()-start);
    if (!data.live && !data.stale) period = 5000;
    failures = 0;
  } catch {
    if (current !== req) return;
    failures++;
    clear(navigator.onLine ? 'Không kết nối được dịch vụ' : 'Mất Internet','Chưa nhận được dữ liệu');
  } finally {
    clearTimeout(timer);
    if (current === req && !document.hidden)
      next = setTimeout(refresh, failures ? Math.min(10000,1000 * 2 ** failures) : Math.max(100,period-performance.now()+start));
  }
}
document.addEventListener('visibilitychange',refresh);
window.addEventListener('online',refresh);
window.addEventListener('offline',() => { current?.abort(); clear('Mất Internet','Chưa nhận được dữ liệu'); });
const full = el('full');
full.hidden = !document.fullscreenEnabled;
full.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => { full.hidden = true; });
document.addEventListener('fullscreenchange',() => { full.textContent = document.fullscreenElement ? 'Thu nhỏ' : 'Toàn màn hình'; });
refresh();
