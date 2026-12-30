// Arduino giả, đủ để chạy ld2450_s3.ino trên máy tính Linux. Xem ../chay.sh
#pragma once
#include <algorithm>
#include <chrono>
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <map>
#include <mutex>
#include <string>
#include <thread>
using std::min;
inline unsigned long millis() { static auto t0 = std::chrono::steady_clock::now(); return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - t0).count(); }
inline void delay(int ms) { std::this_thread::sleep_for(std::chrono::milliseconds(ms)); }
#define SERIAL_8N1 0
struct String { std::string s; const char *c_str() const { return s.c_str(); } };
struct FakeSerial {
  std::deque<uint8_t> in; std::mutex m;
  void begin(long, int = 0, int = 0, int = 0) {}
  void setRxBufferSize(int) {}
  int available() { std::lock_guard<std::mutex> g(m); return in.size(); }
  int read() { std::lock_guard<std::mutex> g(m); int b = in.front(); in.pop_front(); return b; }
  void push(const uint8_t *b, size_t n) { std::lock_guard<std::mutex> g(m); in.insert(in.end(), b, b + n); }
  void println(const char *t) { fprintf(stderr, "%s\n", t); }
  void printf(const char *f, ...) { va_list a; va_start(a, f); vfprintf(stderr, f, a); va_end(a); }
};
extern FakeSerial Serial, Serial1;
struct FakeEsp { uint64_t getEfuseMac() { return 0xbeef00000000ULL; } void restart() { exit(3); } };
extern FakeEsp ESP;
typedef std::mutex portMUX_TYPE;
#define portMUX_INITIALIZER_UNLOCKED {}
#define portENTER_CRITICAL(m) (m)->lock()
#define portEXIT_CRITICAL(m) (m)->unlock()
