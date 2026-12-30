// httpd giả: cùng tên hàm với ESP-IDF, chạy trên ổ cắm TCP thường. Mỗi lúc xử lý một yêu cầu, giống thật.
#pragma once
#include <Arduino.h>
typedef int esp_err_t;
#define ESP_OK 0
#define HTTP_GET 1
enum { HTTPD_401_UNAUTHORIZED = 401, HTTPD_500_INTERNAL_SERVER_ERROR = 500 };
struct httpd_req_t { std::map<std::string, std::string> headers; std::string query, status = "200 OK", body, type = "text/plain"; };
struct httpd_uri_t { const char *uri; int method; esp_err_t (*handler)(httpd_req_t *); };
struct httpd_config_t { int server_port, stack_size, recv_wait_timeout, send_wait_timeout; bool lru_purge_enable; };
#define HTTPD_DEFAULT_CONFIG() httpd_config_t{}
typedef void *httpd_handle_t;
esp_err_t httpd_start(httpd_handle_t *, const httpd_config_t *);
esp_err_t httpd_register_uri_handler(httpd_handle_t, const httpd_uri_t *);
inline void httpd_stop(httpd_handle_t) {}
inline esp_err_t httpd_req_get_hdr_value_str(httpd_req_t *r, const char *k, char *out, size_t n) { auto i = r->headers.find(k); if (i == r->headers.end()) return 1; snprintf(out, n, "%s", i->second.c_str()); return i->second.size() < n ? 0 : 2; }
inline esp_err_t httpd_req_get_url_query_str(httpd_req_t *r, char *out, size_t n) { if (r->query.empty()) return 1; snprintf(out, n, "%s", r->query.c_str()); return r->query.size() < n ? 0 : 2; }
inline esp_err_t httpd_query_key_value(const char *q, const char *k, char *out, size_t n) { std::string s = std::string("&") + q, key = std::string("&") + k + "="; auto i = s.find(key); if (i == std::string::npos) return 1; std::string v = s.substr(i + key.size()); v = v.substr(0, v.find('&')); snprintf(out, n, "%s", v.c_str()); return v.size() < n ? 0 : 2; }
inline esp_err_t httpd_resp_set_status(httpd_req_t *r, const char *s) { r->status = s; return 0; }
inline esp_err_t httpd_resp_set_type(httpd_req_t *r, const char *s) { r->type = s; return 0; }
inline esp_err_t httpd_resp_set_hdr(httpd_req_t *, const char *, const char *) { return 0; }
inline esp_err_t httpd_resp_send(httpd_req_t *r, const char *b, ssize_t n) { r->body.assign(b, n); return 0; }
inline esp_err_t httpd_resp_sendstr(httpd_req_t *r, const char *b) { r->body = b; return 0; }
inline esp_err_t httpd_resp_send_err(httpd_req_t *r, int code, const char *b) { r->status = std::to_string(code) + " Error"; r->body = b; return 0; }
