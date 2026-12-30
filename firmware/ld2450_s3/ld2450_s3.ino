/*
 * BKnight, firmware 3.0 cho ESP32-S3 + HLK-LD2450.
 *
 * Mới so với bản cũ:
 *  - Giữ khoảng 2,4 giây khung radar gần nhất, mỗi khung có số thứ tự và thời điểm đo. Wi-Fi khựng một giây không làm mất cú té.
 *  - Trả thêm sức khỏe thiết bị: phiên bản, thời gian chạy, sóng Wi-Fi, số khung mỗi giây, số khung lỗi.
 *  - Nối lại Wi-Fi bền hơn, và có tên bknight-xxxx.local trong mạng nhà.
 *  - Đường cũ /api/telemetry vẫn giữ nguyên, nên phần mềm 2.1 vẫn dùng được với firmware này.
 *
 * Khóa thiết bị và Wi-Fi nằm trong local_config.h, tệp này không được đưa lên mạng hay vào ZIP nộp bài.
 */
#include <Arduino.h>
#include <ESPmDNS.h>
#include <WiFi.h>
#include <esp_http_server.h>
#include <esp_random.h>
#include <mbedtls/gcm.h>
#include <mbedtls/md.h>
#include "local_config.h"

#define FW_VERSION "3.0.0"
constexpr int RADAR_RX = 16, RADAR_TX = 17;
constexpr size_t RING = 24;            // 24 khung, khoảng 2,4 giây ở 10 khung/giây
constexpr size_t V1_PLAIN = 256;       // phải khớp MAX_PLAIN trong backend/bridge/ingest.js
constexpr size_t V2_PLAIN = 2048;
constexpr unsigned long STALE_MS = 2000;

constexpr int signedValue(uint16_t v) { return (v & 0x8000) ? int(v & 0x7fff) : -int(v & 0x7fff); }
static_assert(signedValue(0x86b1) == 1713 && signedValue(0x030e) == -782, "LD2450 sign format");

struct Frame {
  uint32_t seq, at;
  int16_t x[3], y[3], speed[3];
  bool present[3];
};
Frame ring[RING];
uint32_t lastSeq = 0, badFrames = 0, lastFrameAt = 0, framesThisSecond = 0;
float framesPerSecond = 0;
portMUX_TYPE radarLock = portMUX_INITIALIZER_UNLOCKED;
uint32_t bootId = 0;
char hostName[24] = "bknight";
httpd_handle_t server = nullptr;

// Chỉ tác vụ httpd dùng các vùng nhớ này, mỗi lúc một yêu cầu, nên để tĩnh cho khỏi tràn ngăn xếp.
char plain[V2_PLAIN + 1];
uint8_t sealed[V2_PLAIN];
char reply[V2_PLAIN * 2 + 160];
Frame copied[RING];

/* ---------------- Đọc radar ---------------- */
uint8_t raw[30];
size_t used = 0;
uint16_t wordAt(size_t i) { return uint16_t(raw[i]) | (uint16_t(raw[i + 1]) << 8); }

void storeFrame() {
  Frame f = {};
  f.at = millis();
  for (int t = 0; t < 3; ++t) {
    size_t i = 4 + 8 * t;
    f.present[t] = wordAt(i) || wordAt(i + 2) || wordAt(i + 4) || wordAt(i + 6);
    f.x[t] = signedValue(wordAt(i));
    f.y[t] = signedValue(wordAt(i + 2));
    f.speed[t] = signedValue(wordAt(i + 4));
  }
  portENTER_CRITICAL(&radarLock);
  f.seq = ++lastSeq;
  ring[f.seq % RING] = f;
  lastFrameAt = f.at;
  portEXIT_CRITICAL(&radarLock);
  ++framesThisSecond;
}

void readRadar() {
  static bool synced = true;
  while (Serial1.available()) {
    raw[used++] = Serial1.read();
    if (used < sizeof(raw)) continue;
    if (raw[0] == 0xaa && raw[1] == 0xff && raw[2] == 0x03 && raw[3] == 0x00 && raw[28] == 0x55 && raw[29] == 0xcc) {
      storeFrame();
      used = 0;
      synced = true;
    } else {
      if (synced) { ++badFrames; synced = false; }  // đếm một lần cho mỗi lần lạc nhịp, không đếm từng byte
      memmove(raw, raw + 1, sizeof(raw) - 1);
      --used;
    }
  }
}

/* ---------------- Mã hóa ---------------- */
void toHex(const uint8_t *bytes, size_t n, char *out) {
  const char digits[] = "0123456789abcdef";
  for (size_t i = 0; i < n; ++i) {
    out[2 * i] = digits[bytes[i] >> 4];
    out[2 * i + 1] = digits[bytes[i] & 15];
  }
  out[2 * n] = 0;
}

bool radarHmac(const char *message, uint8_t *out) {
  const auto *md = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  return md && mbedtls_md_hmac(md, (const uint8_t *)DEVICE_TOKEN, strlen(DEVICE_TOKEN), (const uint8_t *)message, strlen(message), out) == 0;
}

// Kiểm tra chữ ký "<32 ký tự ngẫu nhiên>.<HMAC>". suffix là phần tham số cũng phải được ký.
bool signedBy(httpd_req_t *req, const char *prefix, const char *suffix, char *challenge) {
  char auth[98] = {}, message[96], expected[65];
  uint8_t digest[32];
  if (httpd_req_get_hdr_value_str(req, "X-Radar-Auth", auth, sizeof(auth)) != ESP_OK || strlen(auth) != 97 || auth[32] != '.') return false;
  for (int i = 0; i < 32; ++i)
    if (!((auth[i] >= '0' && auth[i] <= '9') || (auth[i] >= 'a' && auth[i] <= 'f'))) return false;
  snprintf(message, sizeof(message), "%s:%.32s%s", prefix, auth, suffix);
  if (!radarHmac(message, digest)) return false;
  toHex(digest, sizeof(digest), expected);
  unsigned diff = 0;
  for (int i = 0; i < 64; ++i) diff |= uint8_t(auth[33 + i]) ^ uint8_t(expected[i]);
  memcpy(challenge, auth, 32);
  challenge[32] = 0;
  return diff == 0;
}

esp_err_t sendSealed(httpd_req_t *req, size_t length, const char *keyLabel, const char *challenge) {
  uint8_t key[32], nonce[12], tag[16];
  if (!radarHmac(keyLabel, key)) return httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "Key failed");
  esp_fill_random(nonce, sizeof(nonce));
  mbedtls_gcm_context gcm;
  mbedtls_gcm_init(&gcm);
  int result = mbedtls_gcm_setkey(&gcm, MBEDTLS_CIPHER_ID_AES, key, 256);
  if (!result)
    result = mbedtls_gcm_crypt_and_tag(&gcm, MBEDTLS_GCM_ENCRYPT, length, nonce, sizeof(nonce), (const uint8_t *)challenge, 32, (const uint8_t *)plain, sealed, sizeof(tag), tag);
  mbedtls_gcm_free(&gcm);
  memset(key, 0, sizeof(key));
  if (result) return httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "Encryption failed");
  char nonceHex[25], tagHex[33];
  toHex(nonce, sizeof(nonce), nonceHex);
  toHex(tag, sizeof(tag), tagHex);
  size_t n = snprintf(reply, sizeof(reply), "{\"nonce\":\"%s\",\"tag\":\"%s\",\"data\":\"", nonceHex, tagHex);
  toHex(sealed, length, reply + n);
  n += length * 2;
  memcpy(reply + n, "\"}", 3);
  httpd_resp_set_type(req, "application/json");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store");
  return httpd_resp_send(req, reply, n + 2);
}

/* ---------------- Trả lời máy tính ---------------- */
esp_err_t refuse(httpd_req_t *req) { return httpd_resp_send_err(req, HTTPD_401_UNAUTHORIZED, "Unauthorized"); }
esp_err_t noRadar(httpd_req_t *req) {
  httpd_resp_set_status(req, "503 Service Unavailable");
  return httpd_resp_sendstr(req, "Radar unavailable");
}

// Bản 1, giữ nguyên cho phần mềm cũ: chỉ khung mới nhất.
esp_err_t serveLatest(httpd_req_t *req) {
  char challenge[33];
  if (!signedBy(req, "request", "", challenge)) return refuse(req);
  Frame f;
  portENTER_CRITICAL(&radarLock);
  const bool fresh = lastSeq && millis() - lastFrameAt < STALE_MS;
  f = ring[lastSeq % RING];
  portEXIT_CRITICAL(&radarLock);
  if (!fresh) return noRadar(req);
  size_t n = snprintf(plain, V1_PLAIN, "{\"targets\":[");
  bool first = true;
  for (int t = 0; t < 3; ++t) if (f.present[t]) {
    n += snprintf(plain + n, V1_PLAIN - n, "%s{\"x_mm\":%d,\"y_mm\":%d,\"speed_cms\":%d}", first ? "" : ",", f.x[t], f.y[t], f.speed[t]);
    if (n >= V1_PLAIN - 3) return httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "Frame too large");
    first = false;
  }
  n += snprintf(plain + n, V1_PLAIN - n, "]}");
  return sendSealed(req, n, "radar-response-v1", challenge);
}

// Bản 2: mọi khung sau số N còn trong bộ đệm. Mỗi khung: [số thứ tự, tuổi tính bằng mili giây, x, y, tốc độ, ...]
esp_err_t serveFrames(httpd_req_t *req) {
  char query[48] = {}, afterText[12] = {}, suffix[16], challenge[33];
  if (httpd_req_get_url_query_str(req, query, sizeof(query)) != ESP_OK || httpd_query_key_value(query, "after", afterText, sizeof(afterText)) != ESP_OK) return refuse(req);
  for (const char *c = afterText; *c; ++c) if (*c < '0' || *c > '9') return refuse(req);
  snprintf(suffix, sizeof(suffix), ":%s", afterText);
  if (!signedBy(req, "frames", suffix, challenge)) return refuse(req);
  uint32_t after = strtoul(afterText, nullptr, 10), now, newest;
  size_t count = 0;
  portENTER_CRITICAL(&radarLock);
  now = millis();
  newest = lastSeq;
  const bool fresh = newest && now - lastFrameAt < STALE_MS;
  if (after > newest) after = 0;  // máy tính còn nhớ số của lần chạy trước
  uint32_t from = newest >= RING ? newest - RING + 1 : 1;
  if (after + 1 > from) from = after + 1;
  for (uint32_t s = from; s <= newest && newest; ++s) copied[count++] = ring[s % RING];
  portEXIT_CRITICAL(&radarLock);
  if (!fresh) return noRadar(req);

  size_t n = snprintf(plain, V2_PLAIN, "{\"v\":2,\"boot\":%lu,\"now\":%lu,\"last\":%lu,\"fw\":\"%s\",\"up\":%lu,\"rssi\":%d,\"fps\":%.1f,\"bad\":%lu,\"f\":[",
    (unsigned long)bootId, (unsigned long)now, (unsigned long)newest, FW_VERSION, (unsigned long)(now / 1000), int(WiFi.RSSI()), framesPerSecond, (unsigned long)badFrames);
  for (size_t i = 0; i < count; ++i) {
    if (n > V2_PLAIN - 90) break;  // một khung dài nhất khoảng 75 ký tự
    const Frame &f = copied[i];
    n += snprintf(plain + n, V2_PLAIN - n, "%s[%lu,%lu", i ? "," : "", (unsigned long)f.seq, (unsigned long)(now - f.at));
    for (int t = 0; t < 3; ++t) if (f.present[t]) n += snprintf(plain + n, V2_PLAIN - n, ",%d,%d,%d", f.x[t], f.y[t], f.speed[t]);
    n += snprintf(plain + n, V2_PLAIN - n, "]");
  }
  n += snprintf(plain + n, V2_PLAIN - n, "]}");
  return sendSealed(req, n, "radar-response-v2", challenge);
}

void startServer() {
  httpd_config_t config = HTTPD_DEFAULT_CONFIG();
  config.server_port = 3443;
  config.stack_size = 8192;
  config.lru_purge_enable = true;  // máy tính rớt mạng để lại kết nối treo thì tự dọn
  config.recv_wait_timeout = 3;
  config.send_wait_timeout = 3;
  if (httpd_start(&server, &config) != ESP_OK) {
    server = nullptr;
    Serial.println("Khong mo duoc cong 3443");
    return;
  }
  httpd_uri_t latest = {}, frames = {};
  latest.uri = "/api/telemetry";
  latest.method = HTTP_GET;
  latest.handler = serveLatest;
  frames.uri = "/api/v2/frames";
  frames.method = HTTP_GET;
  frames.handler = serveFrames;
  if (httpd_register_uri_handler(server, &latest) != ESP_OK || httpd_register_uri_handler(server, &frames) != ESP_OK) {
    httpd_stop(server);
    server = nullptr;
  }
}

/* ---------------- Wi-Fi ---------------- */
void connectWifi() {
  WiFi.disconnect();
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

void keepWifi(unsigned long now) {
  static unsigned long lastTry = 0, downSince = 0, waitMs = 5000;
  static bool wasUp = false;
  if (!strlen(WIFI_SSID)) return;
  const bool up = WiFi.status() == WL_CONNECTED;
  if (up && !wasUp) {
    waitMs = 5000;
    downSince = 0;
    MDNS.end();
    if (MDNS.begin(hostName)) MDNS.addService("bknight", "tcp", 3443);
    Serial.printf("Wi-Fi OK. Dia chi: %s, ten: %s.local, song %d dBm\n", WiFi.localIP().toString().c_str(), hostName, int(WiFi.RSSI()));
    if (!server) startServer();
  }
  if (!up) {
    if (!downSince) downSince = now;
    if (now - lastTry >= waitMs) {
      lastTry = now;
      connectWifi();
      waitMs = min(waitMs * 2, 30000UL);  // thử lại thưa dần: 5, 10, 20, 30 giây
    }
    // Mất Wi-Fi quá 5 phút thì khởi động lại cả bo mạch: đôi khi ngăn xếp Wi-Fi bị kẹt.
    if (now - downSince > 300000UL) ESP.restart();
  }
  wasUp = up;
}

void setup() {
  Serial.begin(115200);
  Serial1.setRxBufferSize(8192);
  Serial1.begin(256000, SERIAL_8N1, RADAR_RX, RADAR_TX);
  bootId = esp_random();
  snprintf(hostName, sizeof(hostName), "bknight-%04x", unsigned(ESP.getEfuseMac() >> 32) & 0xffff);
  Serial.printf("BKnight firmware %s\n", FW_VERSION);
  if (strlen(WIFI_SSID)) {
    WiFi.persistent(false);
    WiFi.mode(WIFI_STA);
    WiFi.setHostname(hostName);
    WiFi.setSleep(false);  // tiết kiệm điện của Wi-Fi làm trả lời chậm thêm tới 100 ms
    WiFi.setAutoReconnect(true);
    connectWifi();
  } else {
    Serial.println("Chua cau hinh Wi-Fi. Hay chay NAP-ESP32.bat");
  }
}

void loop() {
  readRadar();
  const unsigned long now = millis();
  static unsigned long lastSecond = 0, lastPrint = 0;
  if (now - lastSecond >= 1000) {
    framesPerSecond = framesThisSecond * 1000.0f / (now - lastSecond);
    framesThisSecond = 0;
    lastSecond = now;
  }
  if (now - lastPrint >= 5000) {
    lastPrint = now;
    Serial.printf("Radar %s, %.1f khung/giay, loi %lu, Wi-Fi %s, IP %s\n", lastSeq && now - lastFrameAt < STALE_MS ? "OK" : "KHONG CO DU LIEU",
      framesPerSecond, (unsigned long)badFrames, WiFi.status() == WL_CONNECTED ? "OK" : "mat", WiFi.localIP().toString().c_str());
  }
  keepWifi(now);
  delay(1);
}
