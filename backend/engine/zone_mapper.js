const { ZONE_TYPES } = require('../config/constants');

const ZONE_PRIORITY = [
  ZONE_TYPES.IGNORE_ZONE,
  ZONE_TYPES.EXIT_ZONE,
  ZONE_TYPES.HIGH_RISK_ZONE,
  ZONE_TYPES.REST_ZONE
];

/**
 * Ray-casting algorithm to determine whether (x, y) lies inside polygon [[x1, y1], ...].
 */
function pointInPolygon(point, polygon) {
  if (!Array.isArray(polygon) || polygon.length < 3) return false;
  let inside = false;
  const { x, y } = point;

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0];
    const yi = polygon[i][1];
    const xj = polygon[j][0];
    const yj = polygon[j][1];

    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Map a room coordinate (x, y) into its semantic zone by priority.
 */
function classifyZone(point, zones) {
  for (const type of ZONE_PRIORITY) {
    const match = zones.find((z) => z.zone_type === type && pointInPolygon(point, z.polygon));
    if (match) return match;
  }

  return {
    id: 'zone-walk-default',
    name: 'Lối đi giữa phòng',
    zone_type: ZONE_TYPES.WALK_ZONE,
    polygon: [],
    max_idle_sec: 35
  };
}

module.exports = {
  pointInPolygon,
  classifyZone
};
