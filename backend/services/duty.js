/**
 * Thứ tự báo tin tại một thời điểm. Người đang trong ca trực lên trước, giữ nguyên thứ tự ưu tiên giữa họ với nhau.
 * Người ngoài ca KHÔNG bị bỏ ra, chỉ xuống cuối: không bao giờ được có lúc không ai nhận tin.
 */
function onDuty(caregiver, date) {
  const { duty_days: days, duty_from: from, duty_to: to } = caregiver, h = date.getHours();
  let day = date.getDay();
  if (from != null && to != null && from !== to) {
    if (from < to ? h < from || h >= to : h < from && h >= to) return false;
    if (from > to && h < to) day = (day + 6) % 7; // ca qua đêm tính cho ngày bắt đầu ca
  }
  return days == null || days === 0 || Boolean(days & (1 << day));
}
function alertOrder(caregivers, nowMs = Date.now()) {
  const date = new Date(nowMs), sorted = [...caregivers].sort((a, b) => a.priority_order - b.priority_order);
  return [...sorted.filter(c => onDuty(c, date)), ...sorted.filter(c => !onDuty(c, date))];
}
module.exports = { alertOrder, onDuty };
