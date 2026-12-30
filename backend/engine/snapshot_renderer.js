const { ZONE_TYPES } = require('../config/constants');

/* Màu của căn phòng ban đêm, giống bản đồ trên web. */
const ZONE_COLOR = {
  [ZONE_TYPES.REST_ZONE]: '96,170,140',
  [ZONE_TYPES.HIGH_RISK_ZONE]: '232,104,88',
  [ZONE_TYPES.EXIT_ZONE]: '120,165,235',
  [ZONE_TYPES.IGNORE_ZONE]: '140,150,170'
};
const escapeXml = str => String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const short = (text, n) => { const s = String(text ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

/** Ảnh chụp sơ đồ phòng lúc có cảnh báo: vùng, đường đi trước đó, và chỗ cần tới. Không ghi tọa độ. */
function renderRoomSnapshotSvg({ room, zones = [], objects = [], sensors = [], trail = [], alertPoint, zoneName, statusLabel = 'Vị trí hiện tại' }) {
  const width = 460, pad = 20, top = 44, w = room.width_m || 5, h = room.height_m || 4, k = Math.min((width - pad * 2) / w, 420 / h), height = Math.round(h * k + top + pad), left = (width - w * k) / 2;
  const at = (x, y) => [(left + x * k).toFixed(1), (top + y * k).toFixed(1)];
  const areas = [...zones, ...objects].filter(z => z.polygon?.length >= 3).map(z => {
    const c = ZONE_COLOR[z.zone_role ?? z.zone_type] || '150,160,180', [tx, ty] = at(Math.min(...z.polygon.map(p => p[0])), Math.min(...z.polygon.map(p => p[1])));
    return `<polygon points="${z.polygon.map(([x, y]) => at(x, y).join(',')).join(' ')}" fill="rgba(${c},.2)" stroke="rgba(${c},.8)"/><text x="${+tx + 5}" y="${+ty + 14}" font-size="10" fill="#dfe6f2">${escapeXml(short(z.name, 18))}</text>`;
  }).join('');
  const path = trail.slice(-60).map(p => at(p.x, p.y).join(',')).join(' ');
  const dots = (sensors.length ? sensors : [{ x_m: room.radar_mount_x || 0, y_m: room.radar_mount_y || 0 }]).map(s => { const [x, y] = at(s.x_m, s.y_m); return `<circle cx="${x}" cy="${y}" r="5" fill="#fff"/>`; }).join('');
  let spot = '';
  if (alertPoint) { const [x, y] = at(alertPoint.x, alertPoint.y); spot = `<circle cx="${x}" cy="${y}" r="22" fill="rgba(255,107,90,.3)"/><circle cx="${x}" cy="${y}" r="8" fill="#ff6b5a" stroke="#fff" stroke-width="2"/>`; }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="Be Vietnam Pro, Segoe UI, sans-serif"><rect width="${width}" height="${height}" fill="#14213a"/>`
    + `<text x="${pad}" y="26" font-size="13" font-weight="700" fill="#f2b65a">${escapeXml(short(`${statusLabel}: ${room.name}, ${zoneName || 'trong phòng'}`, 58))}</text>`
    + `<rect x="${left}" y="${top}" width="${w * k}" height="${h * k}" fill="#1b2b49" stroke="#51658f" stroke-width="2"/>${areas}`
    + (path ? `<polyline points="${path}" fill="none" stroke="#f2b65a" stroke-width="2.5" stroke-linejoin="round" opacity=".8"/>` : '') + dots + spot + '</svg>';
}

module.exports = { renderRoomSnapshotSvg };
