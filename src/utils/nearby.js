// Fields near a GPS point: the one you're standing in first, then the rest by distance
// to their nearest edge (or their centre when a field has no boundary).

const R_MI = 3958.8;
const rad = (d) => d * Math.PI / 180;

// Rings ([[lng, lat], …]) of a field's boundary, from GeoJSON stored as text or object.
export function boundaryRings(field) {
  let gj = field?.boundary_geojson;
  if (!gj) return [];
  if (typeof gj === "string") { try { gj = JSON.parse(gj); } catch { return []; } }
  const geoms = gj.type === "FeatureCollection" ? gj.features.map(f => f.geometry)
    : gj.type === "Feature" ? [gj.geometry] : [gj];
  const polys = geoms.filter(Boolean).flatMap(g => g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []);
  return polys;   // each polygon: [outer ring, …holes]
}

const inRing = (lng, lat, ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

export const pointInField = (lat, lng, field) =>
  boundaryRings(field).some(([outer, ...holes]) => outer && inRing(lng, lat, outer) && !holes.some(h => inRing(lng, lat, h)));

// Miles between two points.
export const milesBetween = (lat1, lng1, lat2, lng2) => {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R_MI * Math.asin(Math.min(1, Math.sqrt(a)));
};

// Miles from a point to the nearest edge of a field's boundary (flat projection; fine at field scale).
const milesToEdges = (lat, lng, polys) => {
  const kx = Math.cos(rad(lat)) * 69.17, ky = 69.17;   // miles per degree
  let best = Infinity;
  for (const poly of polys) for (const ring of poly) for (let i = 1; i < ring.length; i++) {
    const ax = (ring[i - 1][0] - lng) * kx, ay = (ring[i - 1][1] - lat) * ky;
    const bx = (ring[i][0] - lng) * kx,     by = (ring[i][1] - lat) * ky;
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
};

// [{ field, miles, inside }] nearest first; fields with no location are left out.
export function fieldsNear(lat, lng, fields, limit = 8) {
  const out = [];
  for (const f of fields || []) {
    const polys = boundaryRings(f);
    if (polys.length) {
      const inside = pointInField(lat, lng, f);
      out.push({ field: f, inside, miles: inside ? 0 : milesToEdges(lat, lng, polys) });
    } else if (f.centroid_lat && f.centroid_lng) {
      out.push({ field: f, inside: false, miles: milesBetween(lat, lng, +f.centroid_lat, +f.centroid_lng) });
    }
  }
  return out.sort((a, b) => (b.inside - a.inside) || a.miles - b.miles).slice(0, limit);
}

export const fmtMiles = (mi) => mi < 0.1 ? `${Math.max(1, Math.round(mi * 5280 / 10) * 10)} ft` : `${mi.toFixed(1)} mi`;

// The phone's location once, as a promise of { lat, lng, accuracy } or a readable error.
export function currentLocation() {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) { reject(new Error("This device can't share its location.")); return; }
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      e => reject(new Error(e.code === 1 ? "Location is turned off for BoomLog. Allow it in your phone's settings." : "Couldn't get your location. Try again.")),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
  });
}
