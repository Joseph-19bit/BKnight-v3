#pragma once
struct FakeMdns { void end() {} bool begin(const char *) { return true; } void addService(const char *, const char *, int) {} };
extern FakeMdns MDNS;
