/**
 * Mọi con số của bộ phát hiện nằm ở đây.
 * CHƯA hiệu chỉnh bằng radar thật của nhóm. Các số được chọn trên radar giả lập (hạt giống 300000),
 * còn kết quả báo cáo lấy từ bộ chấm riêng (hạt giống 120000). Xem docs/GIOI-HAN.md.
 */
module.exports.T = {
  // Theo dõi từng người. LD2450 trả tối đa 3 người, chừa chỗ cho người đang tạm mất dấu.
  MAX_TRACKS: 5, GATE_BASE_M: 0.6, GATE_SPEED: 3.5, GATE_MAX_M: 1.6, SUSPECT_GATE_M: 0.9,
  CONFIRM_HITS: 8, CONFIRM_AGE_MS: 1500, CONFIRM_RANGE_M: 0.3, // đủ bằng chứng là người, không phải nhiễu
  DROP_LOST_MS: 3000, WINDOW_MS: 3000, HISTORY_MS: 7000, TRAIL_MS: 12000, MERGE_M: 0.75, EMA_ALPHA: 0.48,

  // Nảy sinh nghi ngờ: cố ý nhạy. Có báo hay không là do điểm nghi ngờ ở dưới quyết định.
  SPIKE_MPS: 1.45, SUDDEN_GAIN_MPS: 0.45, WALK_RUN_MPS: 1.15, WALK_RUN_MS: 800,

  // Điểm nghi ngờ, thang 100. Dưới mức này thì không đếm ngược, chỉ nhắc trên màn hình.
  SCORE_MIN: 70,

  // Mất dấu chỉ tính là té khi TRƯỚC ĐÓ đã thấy người nằm lại một chỗ. Sát tường hay rìa tầm quét thì cần thấy lâu hơn,
  // vì đi ra khỏi tầm cũng là "đi nhanh rồi mất dấu", và radar có thể giữ điểm cuối thêm khoảng một giây.
  SETTLED_MS: 1100, SETTLED_EDGE_MS: 2200, SETTLED_RADIUS_M: 0.25, WALL_M: 0.5, LOST_NEEDS_AGE_MS: 3000,

  // Nằm yên, và đã đi khỏi chỗ đó.
  STILL_RADIUS_M: 0.3, STILL_WINDOW_MS: 2500, MOVED_AWAY_M: 0.55, MOVING_MS: 1200, GIVE_UP_MS: 6000, WALKING_STRIDE_M: 0.9, EXIT_MARGIN_M: 0.4,

  // Mất kết nối ngắn hơn mức này thì tiếp tục suy xét như chưa có gì; dài hơn thì do link_guard.js lo.
  GAP_KEEP_MS: 8000,

  // Chỉ nhắc trên màn hình.
  SLOW_FALL_MPS: 1.05, ATTENTION_MS: 10000, NOT_SEEN_MS: 60000
};
