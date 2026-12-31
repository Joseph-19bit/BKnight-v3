# Trình diễn tại gian hàng

Website https://opc-2026.vercel.app/ chỉ đọc trạng thái phiên đang bật.
Khóa EXHIBITION_TOKEN dành riêng cho máy gửi, không thay CLOUD_INGEST_TOKEN hoặc tài khoản quản trị.

1. Lưu khóa ngẫu nhiên tối thiểu 32 ký tự trong trường token ở .local/exhibition.json trên máy radar. Giữ kín tệp này.
2. Trong Vercel, đặt cùng giá trị cho EXHIBITION_TOKEN ở Production và triển khai lại. Giữ nguyên Upstash. Preview chỉ dùng khóa và dữ liệu thử nghiệm riêng.
3. Mở lại CHAY-RADAR-THAT.bat khi có thể tạm ngừng theo dõi. Đăng nhập local, vào Thiết bị và chọn Chia sẻ đúng radar khi tất cả người tham gia đồng ý.
4. Mở trang chủ bằng điện thoại 4G để xác nhận dữ liệu mới trước khi phát mã QR. Các mục tiêu dùng hệ tọa độ tương đối so với radar, không phải bản đồ nhà.
5. Chọn Dừng chia sẻ khi kết thúc. Kiểm tra lại bằng điện thoại. Mỗi phiên tối đa 8 giờ, khởi động lại sẽ tắt. Phiên không tự động mở sau khi thay khóa.

Nếu website không cập nhật, kiểm tra mạng máy tính, đồng hồ, trạng thái API và biến Production. Đừng đăng khóa lên GitHub hay gửi qua chat.
Để thu hồi khóa, thay EXHIBITION_TOKEN rồi triển khai lại, dừng phiên và cập nhật khóa trên máy.
