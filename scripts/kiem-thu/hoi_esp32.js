/** Hỏi thử một ESP32 trong 5 giây và in kết quả. Dùng: node scripts/kiem-thu/hoi_esp32.js <địa chỉ IP> <khóa thiết bị> [cổng] */
const { probe, RadarLink } = require('../../backend/bridge/radar_link');
const [host, token, port = 3443] = process.argv.slice(2);
if (!host || !token) { console.log('Dùng: node scripts/kiem-thu/hoi_esp32.js <địa chỉ IP> <khóa thiết bị> [cổng]'); process.exit(1); }
const device = { host, token, port: Number(port) };
probe(device).then(info => {
  console.log('Kết nối được:', info);
  const frames = []; let health = null;
  const link = new RadarLink({ device, onFrame: f => frames.push(f), onHealth: h => { health = h; }, onStatus: s => console.log(s) });
  link.start();
  setTimeout(() => {
    link.stop(); const gaps = frames.slice(1).map((f, i) => f.tsMs - frames[i].tsMs).sort((a, b) => a - b);
    console.log(`Nhận ${frames.length} khung trong 5 giây, sót ${link.missed}. Khoảng cách giữa hai khung: giữa ${gaps[gaps.length >> 1]} ms, lớn nhất ${gaps.at(-1)} ms.`);
    console.log('Khung cuối:', JSON.stringify(frames.at(-1)), 'Sức khỏe:', health); process.exit(0);
  }, 5000);
}, err => { console.log('LỖI:', err.message); process.exit(1); });
