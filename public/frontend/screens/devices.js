import { apiClient } from '../services/api_client.js';
import { store } from '../app/store.js';
import { h, fill, head, part, button, field, form, input, select, toast, region } from '../app/dom.js';
import { openDialog, ask } from '../components/dialog.js';
import { RoomMap } from '../components/room_map.js';
import { clock, ago, low } from '../app/words.js';
import { planOf } from '../app/plans.js';

const reload = async () => store.setState(await apiClient.getState());
const vn = n => String(n).replace('.', ',');

/** Thêm radar: tìm trong mạng hoặc nhập địa chỉ, thử kết nối, rồi mới gắn vào phòng. */
export function deviceForm(done, { roomId = null, device = null } = {}) {
  const host = input({ value: device?.host || '', placeholder: '192.168.1.25', inputmode: 'url' }), token = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false' }), name = input({ value: device?.name || 'Radar ' + (store.state.rooms.filter(r => r.monitored).length + 1), maxlength: 40 });
  const room = select(store.state.rooms.map(r => [r.id, r.name + (r.monitored && r.id !== device?.room_id ? ' (đang có radar, sẽ bị thay)' : '')]), device?.room_id || roomId || store.state.rooms.find(r => !r.monitored)?.id || store.state.mainRoomId), found = h('div', { class: 'found', role: 'status' });
  const link = () => ({ host: host.value, ...(token.value ? { token: token.value.trim() } : {}), ...(device ? { device_id: device.id } : {}) });
  const search = button('Tìm trong mạng nhà', async () => {
    fill(found, 'Đang tìm, mất khoảng 10 giây…'); const r = await apiClient.post('/api/devices/scan');
    fill(found, r.found.length ? h('div', { class: 'row' }, r.found.map(f => button(f.host + (f.known ? `, đang là ${f.known}` : ''), () => { host.value = f.host; token.focus(); }))) : h('p', {}, `Không thấy radar nào trong mạng ${r.networks.join(', ') || 'này'}. Kiểm tra: ESP32 đã có điện, đã nạp phần mềm, và cùng Wi-Fi với máy tính này. Wi-Fi 5 GHz thì ESP32 không vào được.`));
  });
  return form(device ? 'Lưu' : 'Gắn radar', async () => { const r = await apiClient.post('/api/devices', { ...link(), name: name.value, room_id: room.value }); await reload(); toast(`Radar đã hoạt động${r.info.people ? `, đang thấy ${r.info.people} người` : ''}.`); done?.(r); },
    h('div', { class: 'with-button' }, field('Địa chỉ của ESP32', host, 'Bấm nút tìm bên dưới, hoặc xem dãy số hiện trong Serial Monitor.'), search), found,
    field('Khóa thiết bị', token, device ? 'Để trống nếu không đổi.' : 'Để trống nếu ESP32 được nạp từ chính máy tính này.'), h('div', { class: 'pair' }, field('Tên', name), field('Gắn vào phòng', room)),
    h('div', { class: 'row' }, button('Thử kết nối', async () => { const { info } = await apiClient.post('/api/devices/test', link()); toast(`Kết nối được. ${info.protocol === 2 ? 'Phần mềm ESP32 bản ' + info.fw : 'ESP32 dùng phần mềm bản cũ, vẫn chạy được'}. Đang thấy ${info.people} người.`); })));
}

export function selfTestView(checks) {
  const bad = checks.filter(c => c.status === 'fail').length, warn = checks.filter(c => c.status === 'warn').length, word = { ok: 'Đạt', warn: 'Nên xem', fail: 'Chưa đạt' };
  return [h('p', { class: 'lead' }, bad ? `${bad} mục chưa đạt.` : warn ? 'Chạy được, có vài mục nên xem.' : 'Mọi mục đều đạt.'), h('ul', { class: 'checks' }, checks.map(c => h('li', { class: c.status }, h('strong', {}, word[c.status]), h('div', {}, h('span', {}, c.name + ': ' + c.detail), c.fix ? h('p', {}, c.fix) : null))))];
}

/** Đi một vòng để radar tự đo phòng. Chỉ gợi ý, người dùng xem rồi mới lưu. */
export function walkDialog(roomId, go) {
  const STEPS = [['empty', 'Mọi người ra khỏi phòng', 'Trong 20 giây, radar ghi lại những thứ tự động đậy như quạt, rèm.', 'Phòng đã trống, bắt đầu'], ['walls', 'Một người đi chậm men theo tường', 'Đi một vòng hoặc hơn trong 45 giây, cách tường khoảng một gang tay. Chỉ một người trong phòng.', 'Bắt đầu đi'], ['door', 'Đứng yên ở cửa ra vào', 'Đứng trong 8 giây.', 'Đã đứng ở cửa']];
  let step = 0, timer; const body = h('div', { class: 'walk' }), box = openDialog('Để radar tự đo phòng', body, { wide: true });
  box.addEventListener('close', () => { clearInterval(timer); apiClient.post('/api/setup-walk', { action: 'clear' }).catch(() => {}); });
  const show = () => { const [phase, title, text, start] = STEPS[step]; fill(body, h('p', { class: 'hint' }, `Bước ${step + 1} trong 3`), h('h3', {}, title), h('p', {}, text), h('div', { class: 'row' }, button(start, () => run(phase), 'main'), phase === 'walls' ? null : button('Bỏ qua bước này', next))); };
  const next = () => { step++; step < STEPS.length ? show() : result(); };
  async function run(phase) {
    await apiClient.post('/api/setup-walk', { action: 'start', phase, room_id: roomId }); const left = h('strong', { class: 'big-count' }), note = h('p', { role: 'status' }); fill(body, h('h3', {}, STEPS[step][1]), left, note);
    timer = setInterval(async () => { try { const s = await apiClient.get('/api/setup-walk'); left.textContent = s.secondsLeft; note.textContent = s.crowded ? 'Radar thấy nhiều hơn một người. Hãy để một người đi thôi.' : phase === 'walls' ? `Đã ghi ${s.counts.walls} điểm.` : ''; if (!s.phase) { clearInterval(timer); next(); } } catch (err) { clearInterval(timer); toast(err.message, 'bad'); show(); } }, 500);
  }
  async function result() {
    const s = (await apiClient.get('/api/setup-walk')).suggestion; if (!s || s.problem) return fill(body, h('p', { class: 'problem' }, s?.problem || 'Chưa có đủ dữ liệu.'), button('Đi lại từ bước men tường', () => { step = 1; show(); }, 'main'));
    const plan = await planOf(roomId), map = new RoomMap({ label: 'Sơ đồ gợi ý' }), r = s.room, room = { ...plan.room, width_m: r.width_m, height_m: r.height_m };
    const objects = [...(s.door ? [{ name: s.door.name, object_type: 'DOOR', zone_role: 'EXIT_ZONE', polygon: s.door.polygon }] : []), ...s.noise.map(n => ({ name: n.name, object_type: 'FAN', zone_role: 'IGNORE_ZONE', polygon: n.polygon }))], sensors = [{ ...plan.sensors[0], x_m: Math.min(r.radar_x, r.width_m), y_m: Math.min(r.radar_y, r.height_m), angle_deg: (90 + r.radar_deg + 360) % 360 }];
    map.setPlan({ room, zones: [], objects, sensors });
    fill(body, h('p', {}, `Phòng khoảng ${vn(r.width_m)} x ${vn(r.height_m)} mét. Hãy so với phòng thật; đo sai thì đi lại hoặc sửa tay sau.`), map.node, h('p', { class: 'nudge' }, 'Dùng kết quả này sẽ thay sơ đồ cũ, kể cả giường và ghế đã đặt. Sau đó cần đặt lại giường, ghế.'),
      h('div', { class: 'row' }, button('Dùng sơ đồ này', async () => { await apiClient.put(`/api/rooms/${roomId}/layout`, { width_m: r.width_m, height_m: r.height_m, zones: [], objects, sensors: sensors.map(({ id, name, x_m, y_m, angle_deg, fov_deg }) => ({ id, name, x_m, y_m, angle_deg, fov_deg })) }); await reload(); box.close(); toast('Đã lưu. Giờ hãy đặt giường và ghế.'); go('rooms', roomId); }, 'main'), button('Đi lại', () => { step = 0; show(); })));
  }
  show();
}

function recordPart() {
  const labels = [['walking', 'Đi bộ'], ['sitting', 'Ngồi xuống và ngồi yên'], ['lying_rest', 'Nằm nghỉ'], ['walk_out', 'Đi ra khỏi tầm radar'], ['two_people', 'Hai người đi lại'], ['helper', 'Có người tới đỡ dậy'], ['empty_room', 'Phòng trống'], ['fast_lower_mattress', 'Hạ người nhanh trên nệm, có người đỡ']];
  const label = select(labels, 'walking'), consent = h('input', { type: 'checkbox' }), everyone = h('input', { type: 'checkbox' }), status = h('div', { role: 'status' }); let timer;
  const show = s => { clearInterval(timer); fill(status, h('p', {}, s.active ? `Đang ghi, ${s.samples} khung.` : s.last ? `Đã lưu ${s.last.samples} khung.` : 'Chưa ghi lượt nào.'), s.results?.length ? h('ol', {}, s.results.map(r => h('li', {}, `${labels.find(l => l[0] === r.label)?.[1]}, lượt ${r.trial}: ${r.alertAfterMs == null ? 'không báo' : 'có báo ở giây ' + vn((r.alertAfterMs / 1000).toFixed(1))}`))) : null); if (s.active) timer = setInterval(() => apiClient.get('/api/prototype/recording').then(show, () => clearInterval(timer)), 1000); };
  apiClient.get('/api/prototype/recording').then(show, () => {});
  return part('Ghi dữ liệu để kiểm tra lại', h('p', {}, 'Ghi 20 giây tọa độ radar vào máy tính này, để sau này chạy lại qua bộ phát hiện. Không tự té để thử.'), field('Hoạt động', label), h('label', { class: 'tick' }, consent, h('span', {}, 'Người tham gia đồng ý cho ghi')), h('label', { class: 'tick' }, everyone, h('span', {}, 'Mọi người trong phòng đều đồng ý (cần khi có từ hai người, nếu không tọa độ sẽ bị bỏ)')),
    h('div', { class: 'row' }, button('Bắt đầu ghi', async () => { if (!consent.checked) throw new Error('Cần người tham gia đồng ý trước khi ghi.'); show(await apiClient.post('/api/prototype/recording', { action: 'start', label: label.value, consent: true, everyone: everyone.checked })); }), button('Dừng', async () => show(await apiClient.post('/api/prototype/recording', { action: 'stop' })))), status);
}

export default function devices(root, { go, param }) {
  const list = h('div', {}), test = h('div', {}), logs = h('div', {}), model = h('section', { class: 'part' }); let known = [];
  const sharing = h('section', { class: 'part', hidden:true });

  let lastShow;
  const load = async () => {
    const data = await apiClient.get('/api/devices');
    known = data.devices;
    drawList(store.state);
    if (apiClient.kind !== 'local' || !data.exhibition) return;
    const { configured, roomId, until, url, status } = data.exhibition;
    const key = JSON.stringify([configured, roomId, roomId && status, known.map(d => [d.room_id,d.name])]);
    if (key === lastShow) return;
    lastShow = key;
    sharing.hidden = false;
    async function change(id) {
      if (id && !await ask({ title:'Bật trình diễn công khai?', text:'Trong 8 giờ, mọi người có đường dẫn đều xem được vị trí, tốc độ và cảnh báo. Chỉ bật khi người tham gia đã đồng ý.', yes:'Bật chia sẻ' })) return;
      await apiClient.post('/api/exhibition', id ? {enabled:true, room_id:id} : {enabled:false});
      await load();
    }
    fill(sharing, h('h2', {}, 'Trình diễn công khai'),
      !configured ? h('p', {}, 'Chưa nối Vercel. Xem docs/DAM-MAY.md để thiết lập.') :
      roomId ? [h('p', {}, 'Đã bật cho ' + (known.find(d => d.room_id === roomId)?.name || 'radar') + ' đến ' + new Date(until).toLocaleTimeString('vi-VN')),
        h('p', {role:'status'}, status), button('Dừng chia sẻ', () => change(null), 'danger')] :
      known.filter(d => d.room_id).map(d => button('Chia sẻ ' + d.name, () => change(d.room_id), 'main')),
      h('details', {}, h('summary', {}, 'Liên kết và mã QR'), h('a', { href:url,target:'_blank',rel:'noopener' }, url),
        button('Sao chép liên kết', async () => { await navigator.clipboard.writeText(url); toast('Đã sao chép'); }),
        h('img',{src:'/ui-ux/assets/exhibition.svg',width:200,height:200,alt:'Mã QR mở BKnight'})));
  };
  const add = opts => { const box = openDialog(opts?.device ? 'Sửa ' + opts.device.name : 'Gắn radar', deviceForm(() => { box.close(); void load(); }, opts)); };
  fill(root, head('Thiết bị'), sharing, list, part('Tự kiểm tra', h('p', {}, 'Kiểm tra Node.js, dữ liệu, radar, Zalo và ổ đĩa. Mục nào chưa đạt sẽ có cách sửa.'), button('Kiểm tra ngay', async () => { fill(test, h('p', { class: 'loading' }, 'Đang kiểm tra…')); try { fill(test, selfTestView((await apiClient.get('/api/self-test')).checks)); } catch (err) { fill(test); throw err; } }, 'main'), test),
    model, store.state.recordingEnabled && apiClient.kind === 'local' ? recordPart() : null,
    h('details', { class: 'part', ontoggle: async e => { if (!e.target.open) return; try { const r = await apiClient.get('/api/logs?limit=100'); fill(logs, r.logs.length ? h('ul', { class: 'lines log' }, r.logs.reverse().map(l => h('li', {}, h('span', {}, clock(l.created_at)), h('span', {}, l.summary)))) : 'Chưa có gì.'); } catch (err) { fill(logs, err.message); } } }, h('summary', {}, 'Nhật ký hệ thống'), logs));

  const drawModel = region(model, s => s.modelShadow && [s.modelShadow.status, s.modelShadow.score?.toFixed?.(2), s.modelShadow.suspected], s => { const m = s.modelShadow; model.hidden = !m; return m && [h('h2', {}, 'Mô hình AI chạy song song'), h('p', {}, 'Chỉ để so sánh với bộ phát hiện chính. Mô hình này không bao giờ tự gửi cảnh báo.'), h('p', {}, m.status === 'scored' ? `Điểm lúc này: ${m.score.toFixed(2).replace('.', ',')} trên 1${m.suspected ? ', đang nghi ngờ' : ''}.` : { waiting: 'Đang chờ đủ dữ liệu chuyển động.', unavailable: 'Mô hình chưa sẵn sàng.', error: 'Mô hình gặp lỗi. Phần báo tin không bị ảnh hưởng.' }[m.status] || 'Đang chờ dữ liệu.')]; });
  const drawList = region(list, s => [known, s.rooms.map(r => [r.id, r.name, r.device?.status, r.device?.health, r.live?.connected, Math.round(r.live?.radarFps || 0)])], s => {
    if (!s.hardwareMode) return h('p', { class: 'empty' }, 'Đây là bản trình diễn, mọi radar đều là mô phỏng. Muốn dùng radar thật, đóng cửa sổ này và mở tệp CHAY-RADAR-THAT.bat.');
    return [known.length ? h('ul', { class: 'device-list' }, known.map(d => {
      const room = s.rooms.find(r => r.id === d.room_id), live = room?.live, hd = room?.device?.health, on = live?.connected, fps = live?.radarFps;
      return h('li', { class: on ? '' : 'down' }, h('h2', {}, d.name), h('p', { class: 'lead' }, on ? `Đang theo dõi ${low(room.name)}.` : `Không kết nối được. ${d.link.error || ''}`), h('dl', { class: 'facts' }, [['Địa chỉ', d.host], ['Tốc độ đọc', fps == null ? 'chưa có' : `${vn(fps)} khung mỗi giây${fps < 5 ? ', quá chậm, dễ bỏ sót' : fps < 8 ? ', hơi chậm' : ''}`], ['Phần mềm ESP32', hd?.protocol === 2 ? 'bản ' + hd.fw : hd?.protocol === 1 ? 'bản cũ, vẫn dùng được, nên nạp lại' : 'chưa rõ'], hd?.rssi ? ['Sóng Wi-Fi', `${hd.rssi} dBm${hd.rssi < -75 ? ', yếu' : ''}`] : null, hd?.uptime_s ? ['Đã chạy', ago(hd.uptime_s * 1000)] : null, hd?.protocol === 2 ? ['Khung lỗi, khung sót', `${hd.bad ?? 0}, ${hd.missed ?? 0}`] : null].filter(Boolean).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
        apiClient.kind === 'local' ? h('div', { class: 'row' }, on ? button('Để radar tự đo phòng', () => walkDialog(d.room_id, go)) : null, button('Sửa', () => add({ device: d })), button('Gỡ', async () => { if (await ask({ title: `Gỡ ${d.name}?`, text: `${room?.name || 'Phòng này'} sẽ không được theo dõi nữa. Muốn gắn lại phải nhập khóa thiết bị.`, yes: 'Gỡ radar', danger: true })) { await apiClient.del('/api/devices/' + d.id); await reload(); await load(); } }, 'danger')) : null);
    })) : h('p', { class: 'empty' }, 'Chưa gắn radar nào, nên hệ thống chưa theo dõi được ai.'), apiClient.kind === 'local' ? button('Gắn radar', () => add(), known.length ? '' : 'main') : null];
  });
  load().catch(err => fill(list, h('p', { class: 'problem' }, err.message), button('Thử lại', load)));
  if (param[0] === 'walk' && param[1]) setTimeout(() => walkDialog(param[1], go), 0);
  const timer = setInterval(() => load().catch(() => {}), 5000);
  return { update(what) { if (what !== 'chat') { drawList(store.state); drawModel(store.state); } }, leave() { clearInterval(timer); } };
}
