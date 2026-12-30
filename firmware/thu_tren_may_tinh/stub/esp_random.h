#pragma once
#include <cstdlib>
inline uint32_t esp_random() { return arc4random(); }
inline void esp_fill_random(void *b, size_t n) { arc4random_buf(b, n); }
