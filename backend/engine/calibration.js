const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

/** Radar treo ngược thì trái phải bị đảo. Từng phòng cài riêng được; chưa cài thì theo RADAR_FLIP_X trong .env như bản cũ. */
const isFlipped = room => (room.radar_flip_x == null ? process.env.RADAR_FLIP_X === 'true' : Boolean(room.radar_flip_x));

/** Đổi tọa độ radar (mét, gốc tại radar) sang tọa độ phòng bằng góc xoay và vị trí treo. */
function radarToRoom({ xM, yM }, room) {
  const rad = ((room.radar_angle_deg || 0) * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad), x = isFlipped(room) ? -xM : xM;
  return { x: Number((x * cos - yM * sin + (room.radar_mount_x || 0)).toFixed(3)), y: Number((x * sin + yM * cos + (room.radar_mount_y || 0)).toFixed(3)) };
}
const clampToRoom = ({ x, y }, room) => ({ x: clamp(x, 0, room.width_m), y: clamp(y, 0, room.height_m) });

/** Khoảng cách (m) mà điểm đo nằm ngoài tường. Bóng ma do sóng phản xạ hay rơi ra ngoài phòng. */
function outsideRoomBy({ x, y }, room) { return Math.hypot(Math.max(0, -x, x - room.width_m), Math.max(0, -y, y - room.height_m)); }

const GHOST_MARGIN_M = 0.4;
/** Bước 1 của bộ phát hiện: đổi tọa độ, bỏ điểm nằm ngoài tường. targets theo đơn vị LD2450 (mm, cm/s). */
function toDetections(targets, room) {
  return targets.map(t => ({ raw: radarToRoom({ xM: (t.x_mm || 0) / 1000, yM: (t.y_mm || 0) / 1000 }, room), speedMps: Number.isFinite(t.speed_cms) ? Math.abs(t.speed_cms) / 100 : 0 }))
    .filter(d => outsideRoomBy(d.raw, room) <= GHOST_MARGIN_M).map(d => ({ ...clampToRoom(d.raw, room), raw: d.raw, speedMps: d.speedMps }));
}

/** Rìa vùng quét của LD2450 (6 m, mỗi bên 60 độ): mất dấu ở đây thường là đi ra khỏi tầm. */
function nearCoverageEdge(point, room) {
  if (!point) return false;
  const a = ((room.radar_angle_deg || 0) * Math.PI) / 180, dx = point.x - (room.radar_mount_x || 0), dy = point.y - (room.radar_mount_y || 0);
  const x = dx * Math.cos(a) + dy * Math.sin(a), y = -dx * Math.sin(a) + dy * Math.cos(a);
  return Math.hypot(x, y) > 5.6 || Math.abs(Math.atan2(x, y)) > (55 * Math.PI) / 180;
}

module.exports = { radarToRoom, clampToRoom, outsideRoomBy, toDetections, nearCoverageEdge, isFlipped };
