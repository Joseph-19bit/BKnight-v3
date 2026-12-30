/**
 * Nạp phần mềm cho ESP32-S3, từng bước. Thay cho Configure-RadarLink.ps1 và Build-RadarFirmware.ps1.
 *   node scripts/nap-esp32.js              hỏi Wi-Fi nếu chưa có, biên dịch, nạp
 *   node scripts/nap-esp32.js --chi-cau-hinh   chỉ ghi cấu hình, tự nạp bằng Arduino IDE
 *   node scripts/nap-esp32.js --cong COM6  chọn sẵn cổng
 * Tên Wi-Fi, mật khẩu và khóa thiết bị chỉ nằm trong máy này (local_config.h và .local), Git và ZIP đều bỏ qua.
 */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto'), { spawnSync } = require('node:child_process');
const { ROOT, LOCAL_DIR, readJson, writeJson } = require('../backend/config/secrets'), { hoi, hoiKin } = require('./lib/hoi');
const SKETCH = path.join(ROOT, 'firmware', 'ld2450_s3'), HEADER = path.join(SKETCH, 'local_config.h'), LINK = path.join(LOCAL_DIR, 'radar-link.json');
const FQBN = 'esp32:esp32:esp32s3:FlashSize=16M,PSRAM=opi,PartitionScheme=app3M_fat9M_16MB';
const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1] || true; };

/** Viết chữ thành chuỗi C theo từng byte, nên tên Wi-Fi tiếng Việt hay có dấu nháy đều đúng. */
const cString = text => '"' + [...Buffer.from(text, 'utf8')].map(b => '\\x' + b.toString(16).padStart(2, '0')).join('') + '"';
function wifiProblem(ssid, password) {
  const a = Buffer.byteLength(ssid), b = Buffer.byteLength(password);
  if (a < 1 || a > 32) return 'Tên Wi-Fi phải từ 1 đến 32 ký tự.'; if (b && (b < 8 || b > 63)) return 'Mật khẩu Wi-Fi phải từ 8 đến 63 ký tự (để trống nếu Wi-Fi không có mật khẩu).'; return null;
}
function header(token, ssidLine, passLine) { return `#pragma once\n// Tệp này có mật khẩu Wi-Fi và khóa thiết bị. Không gửi cho ai.\nconstexpr char DEVICE_TOKEN[] = "${token}";\n${ssidLine}\n${passLine}\n`; }

async function configure() {
  const old = fs.existsSync(HEADER) ? fs.readFileSync(HEADER, 'utf8') : '', line = name => old.match(new RegExp(`constexpr char ${name}\\[\\] = "[^\\r\\n]*";`))?.[0];
  const link = readJson(LINK, {}), token = /^[0-9a-f]{64}$/i.test(link.token || '') ? link.token : old.match(/DEVICE_TOKEN\[\] = "([0-9a-f]{64})"/i)?.[1] || crypto.randomBytes(32).toString('hex');
  let ssid = line('WIFI_SSID'), pass = line('WIFI_PASSWORD');
  if (!ssid || /= "";/.test(ssid) || !pass || (await hoi('Đã có cấu hình Wi-Fi từ lần trước. Dùng lại? Enter = dùng lại, gõ D = đổi Wi-Fi khác: ')).toUpperCase() === 'D') {
    for (;;) {
      const name = await hoi('Tên Wi-Fi (loại 2,4 GHz, ESP32 không vào được 5 GHz): '), secret = await hoiKin('Mật khẩu Wi-Fi: '), problem = wifiProblem(name, secret);
      if (problem) { console.log(problem); if (!process.stdin.isTTY) throw new Error(problem); continue; }
      ssid = `constexpr char WIFI_SSID[] = ${cString(name)};`; pass = `constexpr char WIFI_PASSWORD[] = ${cString(secret)};`; break;
    }
  }
  fs.writeFileSync(HEADER, header(token, ssid, pass), { mode: 0o600 }); writeJson(LINK, { ...link, token });
  console.log('Đã ghi cấu hình cho ESP32.');
}
function findCli() {
  const list = [process.env.ARDUINO_CLI, path.join(process.env.LOCALAPPDATA || '', 'Programs/Arduino IDE/resources/app/lib/backend/resources/arduino-cli.exe'), 'C:/Program Files/Arduino IDE/resources/app/lib/backend/resources/arduino-cli.exe'].filter(Boolean);
  return list.find(f => fs.existsSync(f)) || (spawnSync('arduino-cli', ['version']).status === 0 ? 'arduino-cli' : null);
}
function cliRunner(cli) { const config = path.join(os.homedir(), '.arduinoIDE', 'arduino-cli.yaml'), base = fs.existsSync(config) ? ['--config-file', config] : []; return (args, quiet = false) => spawnSync(cli, [...base, ...args], { encoding: 'utf8', stdio: quiet ? 'pipe' : 'inherit', maxBuffer: 1 << 26 }); }
async function choosePort(run) {
  if (typeof arg('--cong') === 'string') return arg('--cong');
  let list = []; try { const out = JSON.parse(run(['board', 'list', '--format', 'json'], true).stdout); list = (out.detected_ports || out).map(p => p.port).filter(p => p?.protocol === 'serial'); } catch { /* hỏi tay bên dưới */ }
  const usb = list.filter(p => p.properties?.vid); if (usb.length === 1) { console.log('Thấy ESP32 ở cổng ' + usb[0].address + '.'); return usb[0].address; }
  if (list.length) console.log('Các cổng đang có: ' + list.map(p => p.address).join(', ')); else console.log('Không thấy cổng nào. Kiểm tra cáp USB phải là cáp có truyền dữ liệu, không phải cáp chỉ để sạc.');
  return hoi('Gõ tên cổng, ví dụ COM6: ');
}

async function main() {
  await configure(); if (process.argv.includes('--chi-cau-hinh')) return console.log('Giờ mở firmware/ld2450_s3/ld2450_s3.ino bằng Arduino IDE rồi bấm nút nạp.');
  const cli = findCli(); if (!cli) throw new Error('Không tìm thấy Arduino IDE. Cài tại arduino.cc/en/software, mở lên một lần, cài gói "esp32 by Espressif Systems" trong Boards Manager, rồi chạy lại tệp này.');
  const run = cliRunner(cli); console.log('Đang biên dịch, lần đầu mất vài phút…');
  const build = path.join(os.tmpdir(), 'bknight-build'); fs.mkdirSync(build, { recursive: true });
  if (run(['compile', '--fqbn', FQBN, '--build-path', build, SKETCH]).status !== 0) throw new Error('Biên dịch không được. Nếu thấy chữ "platform not installed", hãy cài gói "esp32 by Espressif Systems" trong Boards Manager của Arduino IDE. Nếu thư mục BKnight có dấu tiếng Việt, hãy chuyển sang chỗ không dấu, ví dụ C:\\BKnight.');
  const port = await choosePort(run); if (!port) throw new Error('Chưa chọn cổng.');
  if (run(['upload', '--fqbn', FQBN, '--port', port, '--input-dir', build, SKETCH]).status !== 0) throw new Error('Nạp không được. Đóng Serial Monitor của Arduino IDE, rút cắm lại cáp USB. Vẫn lỗi thì giữ nút BOOT trên ESP32 trong lúc nạp.');
  console.log('\nNạp xong. Mở CHAY-RADAR-THAT.bat, vào mục Thiết bị, bấm "Gắn radar" rồi "Tìm trong mạng nhà". Không cần nhập khóa.');
}
if (require.main === module) main().catch(err => { console.log('\nLỖI:', err.message); process.exitCode = 1; });
module.exports = { cString, wifiProblem, header };
