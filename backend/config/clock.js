/**
 * Hai loại đồng hồ:
 *  - Date.now(): giờ treo tường, để ghi "lúc 02:14". Có thể nhảy tới hoặc lùi khi máy đồng bộ giờ.
 *  - monoNow(): chỉ chạy tới, để đếm "đã nằm yên bao lâu". Bộ phát hiện chỉ dùng loại này.
 */
const base = Date.now() - performance.now();
const monoNow = () => Math.round(base + performance.now());
/** Đổi mốc của bộ phát hiện sang giờ treo tường và ngược lại. */
const toWall = mono => mono + (Date.now() - monoNow());
const toMono = wall => wall - (Date.now() - monoNow());

module.exports = { monoNow, toWall, toMono };
