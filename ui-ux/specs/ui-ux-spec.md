# Thiết kế giao diện BKnight 3.0

## Ý tưởng

**Căn phòng ban đêm, mỗi người là một đốm đèn.** Trang chủ không phải bảng số liệu mà là một căn phòng nhìn từ trên xuống. Ánh đèn của căn phòng nói thay cho hệ thống:

- Đèn vàng ấm: đang theo dõi, không có gì bất thường.
- Đèn tắt, phòng xám lại: hệ thống không nhìn thấy gì. Không bao giờ được trông giống "bình thường".
- Cả màn hình chuyển san hô: nghi ngờ té ngã. Màu này không dùng ở bất kỳ chỗ nào khác.

Chỉ một thứ nổi bật là căn phòng. Mọi thứ còn lại là chữ và đường kẻ trên nền sáng, không đóng khung thành thẻ.

## Người dùng thật

Người con 45 tuổi, 2 giờ sáng, đang ngái ngủ, một tay cầm điện thoại. Vì vậy: câu đầu tiên trên màn hình phải trả lời được "có chuyện gì không", nút quan trọng nằm ở nửa dưới màn hình, và không có từ nào phải suy nghĩ.

## Nền tảng

| | |
|---|---|
| Màu | đêm `#14213a`, đêm sâu `#0d172b`, đèn `#f2b65a`, san hô `#c93a2b`, lá `#1f6b4f`, sương `#eef1f6`, mực `#17233b` |
| Chữ | Be Vietnam Pro 400, 600, 800. Cỡ 15, 17, 21, 28, 40. Căn trái, dòng tối đa khoảng 68 ký tự |
| Nút | cao từ 48 px, một nút chính cho mỗi màn hình |
| Chuyển động | chỉ có đốm đèn di chuyển theo người thật, và số đếm ngược. Tắt hết khi máy bật "giảm chuyển động" |

## Bố cục

```
Điện thoại                       Máy tính
┌──────────────────┐             ┌────────────────────────────────────────┐
│ Phòng ngủ  Khách │ nền đêm     │ BKnight   Trang chủ  Lịch sử  ...      │
│ Không có gì      │             ├──────────────┬─────────────────────────┤
│ bất thường       │             │ Không có gì  │                         │
│ Một người ở gần… │             │ bất thường   │     căn phòng           │
│ ┌──────────────┐ │             │ Một người ở… │        ●                │
│ │  căn phòng ● │ │             │              │                         │
│ └──────────────┘ │             ├──────────────┴─────────────────────────┤
├──────────────────┤ nền sáng    │ Nếu có chuyện sẽ báo │ Hôm nay          │
│ Nếu có chuyện…   │             └────────────────────────────────────────┘
│ Hôm nay          │
├──────────────────┤             Cảnh báo (mọi cỡ màn hình)
│ Nhà Sử Người Thêm│             ┌──────────────────┐
└──────────────────┘             │ Nghi ngờ té ngã  │ san hô, trọn màn hình
                                 │ Phòng ngủ, gần…  │
Lúc đếm ngược                    │ 02:14, 3 phút    │
 Có thể vừa bị té     4          │ [căn phòng nhỏ]  │
 Đang chờ xem có đứng dậy không. │ Đã báo ai, ra sao│
 Hết giờ sẽ báo Chị Minh Anh.    │ [Tôi đang tới]   │ ngón cái với tới
 [Không sao, đừng báo]           │ [Gọi về nhà][115]│
                                 └──────────────────┘
```

- **Lần đầu cài đặt:** mỗi màn hình một câu hỏi, có số bước, bỏ qua được phần Zalo và radar. Việc bỏ qua hiện lại ở trang chủ dưới dạng "Còn 2 việc".
- **Sửa sơ đồ:** căn phòng chiếm hết chiều ngang, thanh đồ đạc ở dưới. Vật dán vào tường khi tới gần. Có hoàn tác, dùng được bằng bàn phím.
- **Lịch sử:** nhóm theo ngày, mỗi dòng một câu. Mở ra thì xem lại đường đi trước lúc báo.
- **Trình diễn:** bên trái là căn phòng và năm bước, bên phải là điện thoại người thân. Luôn có chữ "Mô phỏng".

## Từ ngữ

Một ý một từ: "té" (không lẫn với "ngã" trên giao diện), "người thân", "radar", "báo", "đang tới", "đã an toàn", "báo nhầm", "tạm dừng". Lỗi luôn kèm việc cần làm tiếp. Không hiện tọa độ, mã sự cố hay tên trạng thái kỹ thuật ngoài mục Thiết bị.

| Chỗ | Câu dùng |
|---|---|
| Tiêu đề lúc đếm ngược | Có thể vừa bị té |
| Giải thích | Đang chờ xem có đứng dậy không. Hết giờ sẽ báo [tên người thân]. |
| Nút phụ | Không sao, đừng báo |
| Sau khi bấm | Đã hủy, không báo người thân. |
| Bước 3 ở trang Trình diễn | Chờ vài giây cho chắc |
