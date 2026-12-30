/** Lỗi do người gọi gửi sai, kèm câu tiếng Việt nói cách sửa. */
class AppError extends Error {
  constructor(status, message, code = null) { super(message); this.status = status; this.code = code; }
}
const bad = message => new AppError(400, message);

/**
 * Kiểm tra dữ liệu vào ở một nơi. Mỗi hàm nhận giá trị và tên tiếng Việt của ô, trả về giá trị đã làm sạch hoặc ném lỗi.
 * Trường không khai báo trong khuôn thì bị bỏ, không lọt xuống dưới.
 */
const v = {
  text: (max = 120, { min = 1 } = {}) => (x, label) => {
    if (typeof x !== 'string') throw bad(`${label} phải là chữ.`);
    const s = x.normalize('NFC').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
    if (s.length < min) throw bad(`Hãy nhập ${label.toLowerCase()}.`);
    if (s.length > max) throw bad(`${label} dài quá ${max} ký tự.`);
    return s;
  },
  number: (min, max, { int = false } = {}) => (x, label) => {
    if (typeof x !== 'number' || !Number.isFinite(x) || (int && !Number.isInteger(x)) || x < min || x > max) throw bad(`${label} phải là số từ ${String(min).replace('.', ',')} đến ${String(max).replace('.', ',')}.`);
    return x;
  },
  bool: () => (x, label) => { if (typeof x !== 'boolean') throw bad(`${label} chỉ nhận có hoặc không.`); return x; },
  oneOf: list => (x, label) => { if (!list.includes(x)) throw bad(`${label} không hợp lệ.`); return x; },
  id: () => (x, label) => { if (typeof x !== 'string' || !/^[\w.-]{1,100}$/.test(x)) throw bad(`${label} không hợp lệ.`); return x; },
  list: (item, max = 60, { min = 0 } = {}) => (x, label) => { if (!Array.isArray(x) || x.length > max || x.length < min) throw bad(`${label} không hợp lệ hoặc quá dài.`); return x.map(i => item(i, label)); },
  shape: fields => (x, label) => { if (!x || typeof x !== 'object' || Array.isArray(x)) throw bad(`${label} không hợp lệ.`); return check(x, fields); },
  phone: () => (x) => {
    const phone = String(x || '').replace(/[\s().-]/g, '').replace(/^0/, '+84').replace(/^84/, '+84');
    if (!/^\+84\d{9,10}$/.test(phone)) throw bad('Số điện thoại chưa đúng. Ví dụ đúng: 0901234567.');
    return phone;
  }
};
/** Cho phép bỏ trống. nullable: chấp nhận null nghĩa là "xóa giá trị". */
const optional = (rule, { nullable = false } = {}) => Object.assign((x, label) => (x === null && nullable ? null : rule(x, label)), { optional: true });

/** fields: { tên: [luật, 'Tên hiển thị'] } */
function check(body, fields) {
  const out = {};
  for (const [key, [rule, label]] of Object.entries(fields)) {
    if (body?.[key] === undefined) { if (rule.optional) continue; throw bad(`Thiếu ${label.toLowerCase()}.`); }
    out[key] = rule(body[key], label);
  }
  return out;
}
/** Tọa độ nằm trong phòng. */
const polygonIn = (width, height, { min = 3, max = 12 } = {}) => (x, label) => {
  if (!Array.isArray(x) || x.length < min || x.length > max || x.some(p => !Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) || p[0] < -0.001 || p[0] > width + 0.001 || p[1] < -0.001 || p[1] > height + 0.001)) throw bad(`${label} nằm ngoài phòng hoặc có hình không hợp lệ.`);
  return x;
};

module.exports = { AppError, v, optional, check, polygonIn };
