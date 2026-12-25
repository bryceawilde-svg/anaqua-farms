import L from "leaflet";

// Leaflet layer for one mapGroups() entry: the outline, or a dot for a pinned field.
// Returns null when the outline can't be read. The dot gets getBounds() so the maps can
// fit and fly to it like an outline, without zooming in to a single point.
export function fieldLayer(group, style) {
  if (group.pin) {
    const dot = L.circleMarker(group.pin, { radius: 10, ...style });
    dot.getBounds = () => dot.getLatLng().toBounds(600);
    return dot;
  }
  try { return L.geoJSON(JSON.parse(group.key), { style }); } catch { return null; }
}
