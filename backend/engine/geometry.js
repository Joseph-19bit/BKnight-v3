/** Các phép tính nhỏ dùng chung trong bộ phát hiện. */
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const median = list => { const s = [...list].sort((a, b) => a - b); return s[s.length >> 1]; };
const center = list => ({ x: median(list.map(p => p.x)), y: median(list.map(p => p.y)) });
const quantile = (list, q) => { const s = [...list].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const clamp01 = v => Math.max(0, Math.min(1, v));

module.exports = { dist, median, center, quantile, clamp01 };
