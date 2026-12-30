# Đóng góp code

```
node --test                                      toàn bộ bài thử, khoảng 15 giây
node scripts/kiem-thu/cham_diem.js 100 300000    chấm bộ phát hiện trên radar giả lập
node scripts/kiem-thu/phat_lai.js                phát lại tệp ghi từ radar thật
node --expose-gc scripts/kiem-thu/chay_dai.js    24 giờ dữ liệu tua nhanh, xem bộ nhớ
bash firmware/thu_tren_may_tinh/chay.sh          chạy firmware thật trên máy tính (Linux, cần g++, mbedtls)
node scripts/build-cloud-portal.js               dựng lại public/ sau khi sửa giao diện
node scripts/tao-bang-api.js                     dựng lại docs/API.md sau khi sửa đường API
```

## Nguyên tắc

1. Sửa lỗi thì viết bài thử trượt trước, rồi mới sửa.
2. Chỉnh ngưỡng bằng hạt giống 300000, 400000, 500000. Hạt giống **120000 là bộ chấm cuối**, chỉ chạy khi đã chốt, không chỉnh theo nó. Bản sau nên chọn hạt giống mới.
3. Không thêm gói npm. Không tải gì từ Internet khi mở trang.
4. Trên giao diện luôn nói "nghi ngờ té ngã". Bảng từ ngữ ở [ui-ux-spec.md](../ui-ux/specs/ui-ux-spec.md).
5. Màu san hô chỉ dùng khi có cảnh báo.
6. Mọi chữ đưa vào trang phải qua `h()` hoặc `textContent`, không dùng `innerHTML`. Không viết `style="..."` trong HTML: CSP sẽ chặn, và phải như vậy.
7. Thêm đường API: khai trong `backend/routes`, có `role` và `body`. Thiếu `role` thì bài thử báo.
8. Đổi cấu trúc dữ liệu: thêm một bước trong `migrator.js`, chỉ thêm, không xóa cột, để còn quay lại bản cũ được.
