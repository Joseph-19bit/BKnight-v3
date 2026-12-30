// Chạy đúng mã nguồn firmware (ld2450_s3.ino) với radar giả: một người đi vòng quanh, 10 khung mỗi giây, thỉnh thoảng có byte rác.
#include <cmath>
#include <vector>
#include <netinet/in.h>
#include <sys/socket.h>
#include <unistd.h>
#include "../ld2450_s3/ld2450_s3.ino"
FakeSerial Serial, Serial1; FakeEsp ESP; FakeWifi WiFi; FakeMdns MDNS;
static std::vector<httpd_uri_t> uris;
static int port() { const char *p = getenv("CONG"); return p ? atoi(p) : 3443; }
esp_err_t httpd_register_uri_handler(httpd_handle_t, const httpd_uri_t *u) { uris.push_back(*u); return 0; }
static void serve(int c) {
  std::string in; char buf[2048];
  while (true) {
    size_t end;
    while ((end = in.find("\r\n\r\n")) == std::string::npos) { ssize_t n = recv(c, buf, sizeof buf, 0); if (n <= 0) { close(c); return; } in.append(buf, n); }
    std::string head = in.substr(0, end); in.erase(0, end + 4);
    std::string url = head.substr(4, head.find(' ', 4) - 4), path = url.substr(0, url.find('?'));
    httpd_req_t r; if (path.size() < url.size()) r.query = url.substr(path.size() + 1);
    for (size_t i = head.find("\r\n"); i != std::string::npos;) { size_t e = head.find("\r\n", i + 2), k = head.find(": ", i + 2); if (k != std::string::npos) r.headers[head.substr(i + 2, k - i - 2)] = head.substr(k + 2, (e == std::string::npos ? head.size() : e) - k - 2); i = e; }
    bool hit = false; { static std::mutex one; std::lock_guard<std::mutex> g(one); for (auto &u : uris) if (path == u.uri) { u.handler(&r); hit = true; } }
    if (!hit) { r.status = "404 Not Found"; r.body = "Nothing"; }
    std::string out = "HTTP/1.1 " + r.status + "\r\nContent-Type: " + r.type + "\r\nContent-Length: " + std::to_string(r.body.size()) + "\r\n\r\n" + r.body;
    if (send(c, out.data(), out.size(), MSG_NOSIGNAL) < 0) { close(c); return; }
  }
}
esp_err_t httpd_start(httpd_handle_t *h, const httpd_config_t *) {
  int s = socket(AF_INET, SOCK_STREAM, 0), on = 1; setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &on, sizeof on);
  sockaddr_in a{}; a.sin_family = AF_INET; a.sin_port = htons(port()); a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  if (bind(s, (sockaddr *)&a, sizeof a) || listen(s, 8)) return 1;
  std::thread([s] { while (true) { int c = accept(s, nullptr, nullptr); if (c >= 0) std::thread(serve, c).detach(); } }).detach();
  *h = &uris; return 0;
}
static void put(std::vector<uint8_t> &f, int v) { uint16_t w = v >= 0 ? 0x8000 | v : -v; f.push_back(w & 255); f.push_back(w >> 8); }
int main() {
  setup();
  std::thread([] {
    for (int k = 0;; ++k) {
      double t = k * 0.1; std::vector<uint8_t> f = {0xaa, 0xff, 0x03, 0x00};
      put(f, int(1000 * cos(t))); put(f, int(2000 + 800 * sin(t))); put(f, -int(30 * cos(t))); put(f, 360);
      if (k % 20 < 10) { put(f, -1200); put(f, 3100); put(f, 0); put(f, 360); } else f.insert(f.end(), 8, 0);
      f.insert(f.end(), 8, 0); f.push_back(0x55); f.push_back(0xcc);
      if (k % 50 == 49) { uint8_t junk[7] = {1, 2, 3, 0xaa, 0xff, 9, 9}; Serial1.push(junk, 7); }
      Serial1.push(f.data(), f.size()); delay(100);
    }
  }).detach();
  while (true) loop();
}
