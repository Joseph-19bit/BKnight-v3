#pragma once
#include <Arduino.h>
#define WL_CONNECTED 3
#define WIFI_STA 1
struct FakeIp { String toString() { return {"127.0.0.1"}; } };
struct FakeWifi { int status() { return WL_CONNECTED; } int RSSI() { return -58; } FakeIp localIP() { return {}; } void disconnect() {} void begin(const char *, const char *) {} void persistent(bool) {} void mode(int) {} void setHostname(const char *) {} void setSleep(bool) {} void setAutoReconnect(bool) {} };
extern FakeWifi WiFi;
