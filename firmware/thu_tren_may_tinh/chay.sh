#!/bin/sh
# Dành cho người viết firmware, trên Linux: apt install g++ libmbedtls-dev, rồi chạy ./chay.sh
# Sau đó: node scripts/kiem-thu/hoi_esp32.js 127.0.0.1 $(printf 'ab%.0s' $(seq 32))
cd "$(dirname "$0")" && mkdir -p /tmp/bk-fw && printf '#pragma once\nconstexpr char DEVICE_TOKEN[] = "%s";\nconstexpr char WIFI_SSID[] = "x";\nconstexpr char WIFI_PASSWORD[] = "x";\n' "$(printf 'ab%.0s' $(seq 32))" > /tmp/bk-fw/local_config.h
sed 's/#include "local_config.h"/#include "\/tmp\/bk-fw\/local_config.h"/' ../ld2450_s3/ld2450_s3.ino > /tmp/bk-fw/ld2450_s3.ino
sed 's#../ld2450_s3/ld2450_s3.ino#/tmp/bk-fw/ld2450_s3.ino#' may_gia.cpp > /tmp/bk-fw/may_gia.cpp
g++ -std=gnu++20 -O1 -g -fsanitize=address,undefined -Wall -Istub /tmp/bk-fw/may_gia.cpp -lmbedcrypto -lpthread -o /tmp/bk-fw/may_gia && exec /tmp/bk-fw/may_gia
