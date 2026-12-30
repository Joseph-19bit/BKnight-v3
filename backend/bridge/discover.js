const os = require('node:os');
const net = require('node:net');
const http = require('node:http');

/** Các mạng riêng mà máy tính đang nối vào, tối đa 254 địa chỉ mỗi mạng. */
function localNetworks() {
  return [...new Set(Object.values(os.networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)).map(a => a.address.split('.').slice(0, 3).join('.')))].slice(0, 4);
}
const portOpen = (host, port, ms) => new Promise(resolve => { const s = net.connect({ host, port }); const end = ok => { s.destroy(); resolve(ok); }; s.setTimeout(ms, () => end(false)); s.on('connect', () => end(true)); s.on('error', () => end(false)); });
/** ESP32 của BKnight trả lời 401 khi hỏi mà không có chữ ký. */
const looksLikeRadar = (host, port) => new Promise(resolve => { const r = http.get({ host, port, path: '/api/telemetry', timeout: 1500 }, res => { res.resume(); resolve(res.statusCode === 401); }); r.on('timeout', () => r.destroy()); r.on('error', () => resolve(false)); });

/** Tìm ESP32 trong mạng nhà. Chỉ gõ cửa cổng 3443, không gửi khóa hay bí mật nào. */
async function scan({ port = 3443, networks = localNetworks(), waitMs = 500 } = {}) {
  const hosts = networks.flatMap(n => Array.from({ length: 254 }, (_, i) => `${n}.${i + 1}`)), found = [];
  await Promise.all(Array.from({ length: 64 }, async () => { while (hosts.length) { const h = hosts.shift(); if (await portOpen(h, port, waitMs) && await looksLikeRadar(h, port)) found.push(h); } }));
  return { networks: networks.map(n => n + '.x'), found: found.sort() };
}
module.exports = { scan, localNetworks };
