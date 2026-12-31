/** Vài hàm nhỏ để dựng giao diện. Mọi chữ đều đi qua textContent nên tên người có thẻ HTML cũng vô hại. */
export function h(tag, props = {}, ...children) {
  const node = tag === 'svg' || props?.ns ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false || key === 'ns') continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.setAttribute('class', value);
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (['value', 'checked', 'disabled', 'selected', 'hidden', 'open'].includes(key)) node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  add(node, children);
  return node;
}
export function add(node, children) {
  for (const child of children.flat(3)) if (child != null && child !== false) node.append(child instanceof Node ? child : String(child));
  return node;
}
export const fill = (node, ...children) => { node.replaceChildren(); return add(node, children); };

/** Chỉ vẽ lại khi dữ liệu liên quan thật sự đổi, để không mất vị trí cuộn hay ô đang nhập. */
export function region(node, keyOf, render) {
  let last;
  return data => { const key = JSON.stringify(keyOf(data)); if (key === last) return; last = key; fill(node, render(data)); };
}

let toastTimer;
const hideToast = () => { const box = document.getElementById('toast'); clearTimeout(toastTimer); if (box?.matches(':popover-open')) box.hidePopover(); };
/** Thông báo ngắn. Nằm trên cả hộp thoại đang mở, biến mất khi bấm tiếp việc khác. */
export function toast(text, tone = '') {
  const box = document.getElementById('toast');
  hideToast(); box.className = 'toast ' + tone; box.textContent = text; if (!text) return;
  box.showPopover(); document.getElementById('say').textContent = text; toastTimer = setTimeout(hideToast, tone === 'bad' ? 12000 : 6000);
}
document.addEventListener('pointerdown', hideToast);
/** Nút bấm có việc cần chờ: khóa nút trong lúc chạy, lỗi thì nói ra. */
export function button(text, work, cls = '', extra = {}) {
  const b = h('button', { type: 'button', class: cls, ...extra }, text);
  b.addEventListener('click', () => busy(b, work)); return b;
}
export async function busy(control, work) {
  if (control.getAttribute('aria-busy') === 'true') return;
  control.setAttribute('aria-busy', 'true');
  try { await work(); } catch (err) { toast(err.message, 'bad'); } finally { control.removeAttribute('aria-busy'); }
}

let ids = 0;
/** Ô nhập có nhãn và câu gợi ý gắn đúng cho trình đọc màn hình. */
export function field(label, control, hint = '') {
  control.id ||= 'o' + ++ids;
  const note = hint ? h('p', { class: 'hint', id: control.id + '-hint' }, hint) : null;
  if (note) control.setAttribute('aria-describedby', note.id);
  return h('div', { class: 'field' }, h('label', { for: control.id }, label), control, note);
}
export const input = (props = {}) => h('input', { type: 'text', autocomplete: 'off', ...props });
export const select = (options, value, props = {}) => { const s = h('select', props, options.map(([v, text]) => h('option', { value: v }, text))); s.value = value ?? ''; return s; };
export const tick = (text, props = {}) => h('label', { class: 'tick' }, h('input', { type: 'checkbox', ...props }), h('span', {}, text));
/** Biểu mẫu: bấm Enter hay bấm nút đều như nhau, lỗi hiện ngay cạnh nút. */
export function form(submitText, work, ...children) {
  const problem = h('p', { class: 'problem', role: 'alert', hidden: true }), submit = h('button', { type: 'submit', class: 'main' }, submitText);
  const f = h('form', { novalidate: true, class: 'form' }, children, problem, h('div', { class: 'row' }, submit));
  f.addEventListener('submit', async e => {
    e.preventDefault(); if (submit.getAttribute('aria-busy') === 'true') return;
    problem.hidden = true; submit.setAttribute('aria-busy', 'true');
    try { await work(); } catch (err) { problem.textContent = err.message; problem.hidden = false; } finally { submit.removeAttribute('aria-busy'); }
  });
  return f;
}
export const head = (title, ...rest) => h('header', { class: 'page-head' }, h('h1', { tabindex: '-1' }, title), rest);
export const part = (title, ...rest) => h('section', { class: 'part' }, h('h2', {}, title), rest);
