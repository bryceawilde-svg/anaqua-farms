// Fields typed in by hand have no boundary, but can carry a map pin (centroid_lat/lng).
// Maps draw one outline per boundary (see sharedBoundary) and one pin per such field.
import { boundaryGroups } from "./sharedBoundary.js";

export const hasPin = (f) => !f?.boundary_geojson && !!parseFloat(f?.centroid_lat) && !!parseFloat(f?.centroid_lng);

// [{ key, fields, pin? }]: every outline, then every pinned field.
export function mapGroups(fields) {
  return [
    ...boundaryGroups(fields),
    ...(fields || []).filter(hasPin).map(f => ({
      key: `pin:${f.id}:${f.centroid_lat},${f.centroid_lng}`, fields: [f],
      pin: [parseFloat(f.centroid_lat), parseFloat(f.centroid_lng)],
    })),
  ];
}

// Where the pin dialog opens: the field's own pin, else near another field, else the
// farm's town, else the whole country.
export function pinMapStart({ pin, farm, fields }) {
  const ok = (p) => p && p.every(n => Number.isFinite(n) && n !== 0);
  if (ok(pin)) return { center: pin, zoom: 16 };
  const near = (fields || []).find(f => parseFloat(f.centroid_lat) && parseFloat(f.centroid_lng));
  if (near) return { center: [parseFloat(near.centroid_lat), parseFloat(near.centroid_lng)], zoom: 14 };
  if (ok(farm)) return { center: farm, zoom: 13 };
  return { center: [39.5, -98.35], zoom: 4 };
}
