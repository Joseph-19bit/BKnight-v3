/** Hỏi người dùng trong cửa sổ dòng lệnh. */
const readline = require('node:readline/promises');
let dong; // không có bàn phím thật: đọc lần lượt từng dòng được đưa vào
async function hoi(cau, macDinh = '') {
  if (!process.stdin.isTTY) { process.stdout.write(cau + '\n'); dong ||= readline.createInterface({ input: process.stdin })[Symbol.asyncIterator](); const r = await dong.next(); if (r.done) throw new Error('Không nhận được câu trả lời.'); return r.value.trim() || macDinh; }
  const r = readline.createInterface({ input: process.stdin, output: process.stdout }); try { return (await r.question(cau)).trim() || macDinh; } finally { r.close(); }
}
/** Gõ mật khẩu: chỉ hiện dấu sao. Không có cửa sổ thật (chạy từ tệp khác) thì đọc như thường. */
function hoiKin(cau) {
  const inp = process.stdin; if (!inp.isTTY) return hoi(cau);
  return new Promise((ok, no) => {
    process.stdout.write(cau); let text = ''; inp.setRawMode(true); inp.resume(); inp.setEncoding('utf8');
    const end = () => { inp.setRawMode(false); inp.pause(); inp.off('data', on); process.stdout.write('\n'); };
    const on = chunk => { for (const c of chunk) {
      if (c === '\r' || c === '\n') { end(); return ok(text); } if (c === '\u0003') { end(); return no(new Error('Đã dừng.')); }
      if (c === '\u007f' || c === '\b') { if (text) { text = [...text].slice(0, -1).join(''); process.stdout.write('\b \b'); } } else if (c >= ' ') { text += c; process.stdout.write('*'); }
    } };
    inp.on('data', on);
  });
}
module.exports = { hoi, hoiKin };
