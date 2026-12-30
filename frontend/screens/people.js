import { apiClient } from '../services/api_client.js';
import { store } from '../app/store.js';
import { h, fill, head, part, button, field, form, input, select, tick, toast, region } from '../app/dom.js';
import { openDialog, ask } from '../components/dialog.js';
import { phoneText, plainName } from '../app/words.js';

const reload = async () => store.setState(await apiClient.getState());
const DAYS = [['T2', 1], ['T3', 2], ['T4', 3], ['T5', 4], ['T6', 5], ['T7', 6], ['CN', 0]];
const hours = none => [['', none], ...Array.from({ length: 24 }, (_, i) => [String(i), String(i).padStart(2, '0') + ':00'])];
const dutyText = c => { const days = c.duty_days ? DAYS.filter(([, d]) => c.duty_days & (1 << d)).map(([t]) => t).join(', ') : '', time = c.duty_from != null && c.duty_to != null ? `${c.duty_from}h đến ${c.duty_to}h` : ''; return days || time ? 'Trực ' + [days, time].filter(Boolean).join(', ') : ''; };

/** Biểu mẫu thêm hoặc sửa người thân, dùng chung cho trang này và phần cài đặt lần đầu. */
export function caregiverForm(c, done, { simple = false } = {}) {
  const name = input({ value: c?.full_name || '', placeholder: 'Chị Minh Anh (con gái)' }), phone = input({ value: c ? phoneText(c.phone_e164) : '', type: 'tel', inputmode: 'tel', placeholder: '0901 234 567' });
  const wait = select([[30, '30 giây'], [60, '1 phút'], [120, '2 phút'], [180, '3 phút'], [300, '5 phút'], [600, '10 phút']], [30, 60, 120, 180, 300, 600].find(v => v >= (c?.wait_seconds ?? 60)) ?? 600);
  const days = DAYS.map(([text, d]) => [d, h('input', { type: 'checkbox', checked: !c?.duty_days || Boolean(c.duty_days & (1 << d)) }), text]), from = select(hours('Cả ngày'), c?.duty_from ?? ''), to = select(hours('Cả ngày'), c?.duty_to ?? '');
  const uid = input({ value: c?.zalo_user_id || '' }); let waitTouched = false; wait.addEventListener('change', () => { waitTouched = true; });
  return form(c ? 'Lưu' : 'Thêm người thân', async () => {
    const mask = days.reduce((m, [d, box]) => m | (box.checked ? 1 << d : 0), 0), half = (from.value === '') !== (to.value === '');
    if (!simple && !mask) throw new Error('Hãy chọn ít nhất một ngày trực.'); if (half) throw new Error('Hãy chọn cả giờ bắt đầu và giờ hết trực, hoặc để cả hai là "Cả ngày".');
    const body = { full_name: name.value, phone_e164: phone.value, ...(simple ? {} : { ...(waitTouched || !c ? { wait_seconds: Number(wait.value) } : {}), duty_days: mask === 127 ? null : mask, duty_from: from.value === '' ? null : Number(from.value), duty_to: to.value === '' ? null : Number(to.value), zalo_user_id: uid.value }) };
    await (c ? apiClient.put('/api/caregivers/' + c.id, body) : apiClient.post('/api/caregivers', body)); await reload(); toast(c ? 'Đã lưu.' : 'Đã thêm ' + name.value.trim() + '.'); done?.();
  }, field('Tên', name, 'Nên ghi cả quan hệ, để mọi người trong tin nhắn dễ nhận ra.'), field('Số điện thoại', phone), simple ? null : [
    field('Đợi người này trả lời trong', wait, 'Quá thời gian này mà chưa trả lời thì báo người kế tiếp.'),
    h('details', { open: Boolean(dutyText(c || {})) }, h('summary', {}, 'Ca trực'), h('p', { class: 'hint' }, 'Trong ca trực, người này được báo trước. Ngoài ca vẫn được báo, nhưng sau những người khác.'), h('fieldset', { class: 'days' }, h('legend', {}, 'Ngày trực'), days.map(([, box, text]) => h('label', {}, box, h('span', {}, text)))), h('div', { class: 'pair' }, field('Từ', from), field('Đến', to))),
    h('details', {}, h('summary', {}, 'Zalo OA doanh nghiệp (ít dùng)'), field('Zalo UID', uid, 'Chỉ cần khi dùng Zalo OA có trả phí. Đa số gia đình để trống.'))]);
}

/** Hiện mã 6 số và tự đóng khi người thân đã nhắn đúng mã. */
export async function linkDialog(c) {
  const r = await apiClient.post('/api/zalo-bot/link', { caregiver_id: c.id }), left = h('p', { class: 'hint' });
  const box = openDialog('Nối Zalo cho ' + plainName(c.full_name), h('div', {}, h('ol', { class: 'steps-list' }, h('li', {}, 'Trên điện thoại của ' + plainName(c.full_name) + ', mở Zalo và tìm ', h('strong', {}, r.bot_name || 'bot của bạn'), '.'), h('li', {}, 'Nhắn đúng 6 số này:', h('p', { class: 'code', 'aria-label': [...r.code].join(' ') }, r.code)), h('li', {}, 'Bot trả lời "Xin chào" là xong. Nhớ bật thông báo cho cuộc trò chuyện đó.')), left));
  const timer = setInterval(async () => {
    const s = Math.round((r.expires - Date.now()) / 1000); left.textContent = s > 0 ? `Mã dùng một lần, còn hiệu lực ${Math.ceil(s / 60)} phút. Trang này tự cập nhật khi nối xong.` : 'Mã đã hết hạn. Đóng lại và lấy mã mới.';
    if (store.state.caregivers.find(x => x.id === c.id)?.bot_linked) { box.close(); toast(plainName(c.full_name) + ' đã nối Zalo.'); }
  }, 1000);
  box.addEventListener('close', () => clearInterval(timer));
}
async function sendTest(c) {
  if (!await ask({ title: 'Gửi tin thử cho ' + plainName(c.full_name) + '?', text: 'Người này sẽ nhận một tin ghi rõ là tin kiểm tra, không phải cảnh báo.', yes: 'Gửi tin thử', no: 'Thôi' })) return;
  const r = await apiClient.post('/api/zalo/test', { caregiver_id: c.id, confirm: true });
  toast(r.mode === 'SIMULATED' ? 'Chưa gửi tin thật, vì người này chưa nối Zalo.' : 'Zalo đã nhận tin. Hãy hỏi ' + plainName(c.full_name) + ' xem điện thoại có hiện tin không.');
}
export function tokenForm(done) {
  const token = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false' });
  return h('div', {}, h('ol', { class: 'steps-list' }, h('li', {}, 'Mở Zalo trên điện thoại, tìm ', h('strong', {}, 'Zalo Bot Manager'), ', chọn "Tạo bot". Tên phải bắt đầu bằng chữ Bot, ví dụ "Bot BKnight".'), h('li', {}, 'Zalo nhắn lại một đoạn mã gọi là Bot Token. Nó giống mật khẩu: đừng gửi cho ai, đừng chụp màn hình.'), h('li', {}, 'Dán đoạn mã đó vào đây.')),
    form('Kiểm tra và lưu', async () => { if (!token.value.trim()) throw new Error('Hãy dán Bot Token vào ô trên.'); await apiClient.post('/api/zalo-bot/token', { token: token.value.trim() }); token.value = ''; await reload(); toast('Token đúng, đã lưu trên máy này.'); done?.(); }, field('Bot Token', token, 'Được cất trong máy tính này và không bao giờ hiện lại trên web.')));
}

export default function people(root) {
  const list = h('div', {}), zalo = h('div', {}), mode = h('div', {});
  fill(root, head('Người thân', h('p', {}, 'Những người nhận tin khi hệ thống nghi ngờ có người té.')), list, part('Zalo', zalo), part('Cách báo', mode));

  const drawList = region(list, s => [s.caregivers, s.sendMode.bot.enabled], s => [s.caregivers.length ? h('ol', { class: 'people' }, s.caregivers.map((c, i) => h('li', {}, h('div', { class: 'who-line' }, h('strong', {}, c.full_name), h('span', {}, [phoneText(c.phone_e164), c.bot_linked ? 'đã nối Zalo' : 'chưa nối Zalo', dutyText(c)].filter(Boolean).join(', '))),
    h('div', { class: 'row' }, c.bot_linked ? button('Gửi thử', () => sendTest(c)) : button('Nối Zalo', () => (s.sendMode.bot.enabled ? linkDialog(c) : toast('Hãy cài Zalo Bot trước, ở phần Zalo ngay bên dưới.')), i === 0 ? 'main' : ''),
      button('Sửa', () => { const box = openDialog('Sửa ' + plainName(c.full_name), h('div', {}, caregiverForm(c, () => box.close()), h('div', { class: 'row danger-zone' }, c.bot_linked ? button('Bỏ nối Zalo', async () => { if (await ask({ title: 'Bỏ nối Zalo?', text: `${plainName(c.full_name)} sẽ không nhận được tin Zalo nữa.`, yes: 'Bỏ nối', danger: true })) { await apiClient.post('/api/zalo-bot/unlink', { caregiver_id: c.id }); await reload(); box.close(); } }) : null,
        button('Xóa người này', async () => { if (await ask({ title: `Xóa ${plainName(c.full_name)}?`, text: s.caregivers.length === 1 ? 'Đây là người nhận tin duy nhất. Xóa rồi thì không ai nhận được cảnh báo.' : 'Người này sẽ không nhận tin nữa.', yes: 'Xóa', danger: true })) { await apiClient.del('/api/caregivers/' + c.id); await reload(); box.close(); } }, 'danger')))); }),
      i > 0 ? button('Đưa lên trên', async () => { const ids = s.caregivers.map(x => x.id); [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; await apiClient.post('/api/caregivers/reorder', { ordered_ids: ids }); await reload(); }, '', { 'aria-label': 'Đưa lên trên: ' + plainName(c.full_name) }) : null)))) : h('p', { class: 'empty' }, 'Chưa có ai nhận tin. Khi có người té, hệ thống sẽ không báo được cho ai.'),
    button('Thêm người thân', () => { const box = openDialog('Thêm người thân', caregiverForm(null, () => box.close())); }, s.caregivers.length ? '' : 'main')]);

  const drawZalo = region(zalo, s => [s.sendMode.bot, s.sendMode.live, s.sendMode.demoReal, s.sendMode.queue, s.caregivers.map(c => c.bot_linked)], s => {
    const b = s.sendMode.bot, linked = s.caregivers.filter(c => c.bot_linked).length, cloud = apiClient.kind !== 'local';
    if (!b.enabled) return cloud ? h('p', {}, 'Chưa cài Zalo Bot. Việc này phải làm trên máy tính ở nhà.') : [h('p', {}, 'Chưa cài, nên tin chỉ hiện trên web này. Cài mất khoảng 5 phút, miễn phí, dùng tài khoản Zalo cá nhân.'), tokenForm()];
    return [h('p', {}, b.connected ? `Đang kết nối${b.name ? ' với ' + b.name : ''}. ${linked} trên ${s.caregivers.length} người đã nối.` : b.error || 'Đang kết nối với Zalo…'),
      s.sendMode.queue.waiting ? h('p', { class: 'nudge' }, `${s.sendMode.queue.waiting} tin đang chờ gửi. Hệ thống đang tự gửi lại.`) : null,
      s.hardwareMode ? h('div', { class: 'switch' }, h('div', {}, h('strong', {}, s.sendMode.live ? 'Gửi tin thật đang BẬT' : 'Gửi tin thật đang TẮT'), h('p', {}, s.sendMode.live ? 'Khi nghi ngờ có người té, tin sẽ tới điện thoại người thân.' : 'Cảnh báo chỉ hiện trên web, KHÔNG tới điện thoại ai. Bật sau khi đã gửi thử thành công.')),
        s.sendMode.live ? button('Tắt', async () => { if (await ask({ title: 'Tắt gửi tin thật?', text: 'Khi có người té, sẽ KHÔNG ai nhận được tin trên điện thoại.', yes: 'Tắt gửi tin', danger: true })) { await apiClient.post('/api/zalo/live', { on: false }); await reload(); } }) : button('Bật gửi tin thật', async () => { if (!linked) throw new Error('Hãy nối Zalo cho ít nhất một người thân trước.'); if (await ask({ title: 'Bật gửi tin thật?', text: `Từ giờ, khi radar nghi ngờ có người té, ${linked} người đã nối Zalo sẽ nhận tin.`, yes: 'Bật gửi tin thật' })) { await apiClient.post('/api/zalo/live', { on: true }); await reload(); toast('Đã bật gửi tin thật.'); } }, 'main'))
        : h('p', { class: 'hint' }, s.sendMode.demoReal ? 'Bản trình diễn SẼ gửi tin thật, có ghi chữ THỬ NGHIỆM.' : 'Bản trình diễn không gửi tin thật. Muốn gửi, đặt ZALO_BOT_DEMO=true trong tệp .env.'),
      cloud ? null : h('details', {}, h('summary', {}, 'Đổi hoặc gỡ token'), tokenForm(), button('Gỡ token khỏi máy này', async () => { if (await ask({ title: 'Gỡ Zalo Bot?', text: 'Không ai nhận được tin Zalo cho tới khi cài lại.', yes: 'Gỡ token', danger: true })) { await apiClient.post('/api/zalo-bot/token', { token: '' }); await reload(); } }, 'danger'))];
  });

  const drawMode = region(mode, s => [s.elderly, s.house?.id], s => {
    const e = s.elderly; if (!e) return h('p', {}, 'Hãy tạo nhà trước.');
    const how = select([['SEQUENCE', 'Lần lượt từng người theo thứ tự trên'], ['ALL', 'Tất cả mọi người cùng lúc']], e.alert_mode), report = select(hours('Không gửi'), e.report_hour ?? ''), notify = tick('Nhắn hỏi thăm khi ở yên một chỗ quá lâu', { checked: Boolean(e.idle_notify) });
    return form('Lưu cách báo', async () => { await apiClient.put(`/api/houses/${s.house.id}/household`, { ...householdBody(e), alert_mode: how.value, report_hour: report.value === '' ? null : Number(report.value), idle_notify: notify.querySelector('input').checked }); await reload(); toast('Đã lưu cách báo.'); },
      field('Khi nghi ngờ té ngã, báo cho', how), field('Bản tin mỗi sáng', report, 'Một tin ngắn cho người đầu danh sách: đêm qua có theo dõi được liên tục không, có cảnh báo nào không.'), notify, h('p', { class: 'hint' }, 'Tin hỏi thăm là mức nhẹ, ghi rõ không phải cảnh báo té. Số phút chỉnh ở mục Cài đặt.'));
  });
  return { update(what) { if (what === 'state') { drawList(store.state); drawZalo(store.state); drawMode(store.state); } } };
}
export const householdBody = e => ({ sleep_start_hour: e.sleep_start_hour, sleep_end_hour: e.sleep_end_hour, idle_remind_min: e.idle_remind_min, idle_notify: Boolean(e.idle_notify), alert_mode: e.alert_mode, report_hour: e.report_hour });
