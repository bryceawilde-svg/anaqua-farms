import { DIRS, avoidWindsFor, compass } from "./drift";
import { boundaryRings, pointInField } from "./nearby";

// Geometry for the drift map: how far a pinned risk is from a field, which winds carry
// spray from the field to it, and the ground downwind of a field. Distances are feet on
// a flat projection, which is fine at field scale. Rings are [lng, lat].

const FT_PER_DEG = 69.17 * 5280;
const rad = (d) => d * Math.PI / 180;

export const NEAR_FT = 1320;        // ¼ mile: fields this close to a new pin start ticked, and the depth of the shading
export const LIST_FT = 2640;        // ½ mile: fields offered for a new pin

// Feet east and north of an origin.
const toFt = (lat0, lng0) => {
  const kx = Math.cos(rad(lat0)) * FT_PER_DEG;
  return ([lng, lat]) => [(lng - lng0) * kx, (lat - lat0) * FT_PER_DEG];
};

const bearing = (x, y) => (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;

// Does a ray from the origin toward a compass bearing cross the segment a–b within maxFt?
const rayHits = (deg, a, b, maxFt) => {
  const dx = Math.sin(rad(deg)), dy = Math.cos(rad(deg));
  const ex = b[0] - a[0], ey = b[1] - a[1];
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-9) return false;
  const t = (a[0] * ey - a[1] * ex) / den;      // feet along the ray
  const u = (a[0] * dy - a[1] * dx) / den;      // 0–1 along the segment
  return t >= 0 && t <= maxFt && u >= 0 && u <= 1;
};

// A pin against one field: { ft, direction, winds }, or null when the field has no
// boundary. `direction` is the side of the field it's on. `winds` are the ones to avoid:
// the three that blow toward that side, plus any wind with this field straight upwind of
// the pin, which catches a house in a notch or in the middle of a field.
export function measurePin(lat, lng, field) {
  const rings = boundaryRings(field).flat();
  if (!rings.length) return null;
  const ft = toFt(lat, lng);
  let best = Infinity, near = [0, 0];
  const upwind = new Set();
  for (const ring of rings) {
    const pts = ring.map(ft);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
      const t = len ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / len)) : 0;
      const p = [a[0] + t * dx, a[1] + t * dy];
      const d = Math.hypot(p[0], p[1]);
      if (d < best) { best = d; near = p; }
      DIRS.forEach((w, k) => { if (!upwind.has(w) && rayHits(k * 45, a, b, NEAR_FT)) upwind.add(w); });
    }
  }
  const direction = compass(bearing(-near[0], -near[1]));
  if (pointInField(lat, lng, field)) return { ft: 0, direction, winds: [...DIRS] };
  const side = avoidWindsFor(direction);
  return {
    ft: Math.floor(best / 10) * 10,             // rounded down: never reads farther than it is
    direction,
    winds: DIRS.filter(w => side.includes(w) || upwind.has(w)),
  };
}

// Fields within maxFt of a pin, nearest first: [{ field, ft, direction, winds }].
export const fieldsNearPin = (lat, lng, fields, maxFt = LIST_FT) =>
  (fields || []).map(field => ({ field, ...measurePin(lat, lng, field) }))
    .filter(x => x.ft != null && x.ft <= maxFt)
    .sort((a, b) => a.ft - b.ft);

// Pinned rows gathered back into pins: [{ key, lat, lng, kind, rows }].
export function pinGroups(hazards) {
  const by = new Map();
  for (const h of hazards || []) {
    if (h.lat == null || h.lng == null) continue;
    const key = `${h.lat},${h.lng},${h.kind}`;
    if (!by.has(key)) by.set(key, { key, lat: h.lat, lng: h.lng, kind: h.kind, rows: [] });
    by.get(key).rows.push(h);
  }
  return [...by.values()];
}

const hull = (pts) => {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half(p.reverse())];
};

// The ground downwind of a field, as Leaflet [lat, lng] outlines (one per polygon): the
// field slid `depth` feet downwind, fanned across the 45° a compass wind covers. It shows
// direction only; it is not an estimate of how far spray will travel.
export function downwindShapes(field, wind, depth = NEAR_FT) {
  if (!DIRS.includes(wind)) return [];
  const down = DIRS.indexOf(wind) * 45 + 180;
  return boundaryRings(field).filter(poly => poly[0]?.length > 2).map(([outer]) => {
    const kx = Math.cos(rad(outer[0][1])) * FT_PER_DEG;
    const slid = [-22.5, 0, 22.5].flatMap(off => outer.map(([lng, lat]) => [
      lng + Math.sin(rad(down + off)) * depth / kx,
      lat + Math.cos(rad(down + off)) * depth / FT_PER_DEG,
    ]));
    return hull([...outer.map(([lng, lat]) => [lng, lat]), ...slid]).map(([lng, lat]) => [lat, lng]);
  });
}
