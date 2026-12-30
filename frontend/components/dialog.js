import { h, button, busy } from '../app/dom.js';

/** Hộp thoại dùng thẻ dialog có sẵn của trình duyệt: tự giữ tiêu điểm, bấm Esc là đóng. */
export function openDialog(title, content, { wide = false } = {}) {
  const box = h('dialog', { class: 'dialog' + (wide ? ' wide' : ''), 'aria-label': title }, h('div', { class: 'dialog-head' }, h('h2', {}, title), h('button', { type: 'button', class: 'quiet', onclick: () => box.close() }, 'Đóng')), content);
  document.body.append(box); box.addEventListener('close', () => box.remove()); box.showModal();
  return box;
}
/** Hỏi lại trước việc quan trọng. Nút nói rõ sẽ làm gì, không dùng "OK". Trả về lời hứa đúng hoặc sai. */
export function ask({ title, text, yes, no = 'Thôi, giữ nguyên', danger = false, typed = null }) {
  return new Promise(resolve => {
    let answer = false; const word = typed && h('input', { type: 'text', autocomplete: 'off', 'aria-label': 'Gõ lại: ' + typed });
    const go = h('button', { type: 'button', class: danger ? 'danger' : 'main' }, yes);
    const box = h('dialog', { class: 'dialog', 'aria-label': title }, h('h2', {}, title), h('p', {}, text), typed && h('p', {}, 'Gõ lại đúng tên này để tiếp tục: ', h('strong', {}, typed)), word, h('div', { class: 'row' }, button(no, () => box.close()), go));
    if (typed) { go.disabled = true; word.addEventListener('input', () => { go.disabled = word.value.normalize('NFC').trim() !== typed.normalize('NFC'); }); }
    go.addEventListener('click', () => busy(go, () => { answer = true; box.close(); }));
    document.body.append(box); box.addEventListener('close', () => { box.remove(); resolve(answer); }); box.showModal();
  });
}
