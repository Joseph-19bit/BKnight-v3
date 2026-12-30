/**
 * Khi nào thì nhắc "ở yên quá lâu". Đây là chỗ mà giờ ngủ và các ngưỡng theo vùng, theo người thật sự có tác dụng.
 *  - Vùng có số phút riêng thì dùng số đó.
 *  - Giường, ghế: trong giờ ngủ không nhắc. Ngoài giờ ngủ nhắc sau 4 giờ.
 *  - Chỗ khác: theo số phút của người được theo dõi (mặc định 15). Chỗ dễ té bằng một phần ba. Trong giờ ngủ giảm một nửa,
 *    vì nửa đêm mà đứng hay nằm yên ngoài giường thì đáng lo hơn ban ngày.
 */
function isSleepHour(elderly, date) {
  const from = elderly?.sleep_start_hour ?? 22, to = elderly?.sleep_end_hour ?? 6, h = date.getHours();
  return from === to ? false : from < to ? h >= from && h < to : h >= from || h < to;
}
function makeIdleLimit(elderly, date = new Date()) {
  const asleep = isSleepHour(elderly, date), base = elderly?.idle_remind_min || 15;
  return zone => {
    if (zone.zone_type === 'EXIT_ZONE' || zone.zone_type === 'IGNORE_ZONE') return null;
    if (zone.zone_type === 'REST_ZONE') return asleep ? null : (zone.idle_remind_min || 240) * 60000;
    const minutes = zone.idle_remind_min || (zone.zone_type === 'HIGH_RISK_ZONE' ? Math.max(3, base / 3) : base);
    return minutes * 60000 * (asleep && !zone.idle_remind_min ? 0.5 : 1);
  };
}
module.exports = { makeIdleLimit, isSleepHour };
