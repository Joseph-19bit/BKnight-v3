# Từ bản 3.0, việc cấu hình và nạp ESP32 làm bằng NAP-ESP32.bat, chạy được cả trên PowerShell cũ của Windows.
$root = Split-Path $PSScriptRoot
node (Join-Path $root "scripts/nap-esp32.js") --chi-cau-hinh
