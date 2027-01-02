import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { hasPin, pinMapStart } from "./utils/fieldPins";

const PIN_ICON = L.divIcon({
  className: "",
  html: '<div style="font-size:34px;line-height:34px;text-align:center;filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))">📍</div>',
  iconSize: [34, 34], iconAnchor: [17, 33],
});

// Button for the field editor. Only for fields without a boundary: a boundary already
// says where the field is. `value` is any object with centroid_lat/lng; onChange gets both.
export function FieldPinButton({ value, onChange, name, farm, fields, theme, isMobile }) {
  const [open, setOpen] = useState(false);
  if (value?.boundary_geojson) return null;
  const pinned = hasPin(value);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} style={{ background: theme.fill, color: theme.ink2, border: "none",
        borderRadius: isMobile ? 10 : 5, padding: isMobile ? "11px 14px" : "4px 10px", cursor: "pointer", fontSize: isMobile ? 13 : 12, fontWeight: 700, fontFamily: "inherit" }}>
        {pinned ? "📍 On the map · Move pin" : "📍 Set location on map"}
      </button>
      {open && <FieldPinDialog {...{ value, name, farm, fields, theme, isMobile }}
        onClose={() => setOpen(false)}
        onSave={(pin) => { onChange({ centroid_lat: pin?.[0] ?? null, centroid_lng: pin?.[1] ?? null }); setOpen(false); }} />}
    </>
  );
}

function FieldPinDialog({ value, name, farm, fields, theme, isMobile, onSave, onClose }) {
  const start = hasPin(value) ? [parseFloat(value.centroid_lat), parseFloat(value.centroid_lng)] : null;
  const [pin, setPin] = useState(start);
  const boxRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);

  useEffect(() => {
    const { center, zoom } = pinMapStart({ pin: start, farm, fields });
    const map = L.map(boxRef.current, { zoomControl: true }).setView(center, zoom);
    L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { attribution: "Tiles © Esri", maxZoom: 19 }
    ).addTo(map);
    map.on("click", (e) => { const p = e.latlng.wrap(); setPin([+p.lat.toFixed(6), +p.lng.toFixed(6)]); });
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; markerRef.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!pin) { markerRef.current?.remove(); markerRef.current = null; return; }
    if (markerRef.current) markerRef.current.setLatLng(pin);
    else markerRef.current = L.marker(pin, { icon: PIN_ICON, interactive: false, keyboard: false }).addTo(map);
  }, [pin]);

  const btn = { padding: 13, borderRadius: 11, fontSize: 14, fontWeight: 800, fontFamily: "inherit", cursor: "pointer", border: "none" };
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Set field location" onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 1200, background: "rgba(10,20,14,0.5)", display: "flex",
        alignItems: isMobile ? "flex-end" : "center", justifyContent: "center", padding: isMobile ? 0 : 20, fontFamily: "'Hanken Grotesk',system-ui,sans-serif" }}>
      <div style={{ background: theme.card, color: theme.ink, width: "100%", maxWidth: 640, boxSizing: "border-box",
        borderRadius: isMobile ? "20px 20px 0 0" : 18, padding: isMobile ? "16px 14px 24px" : 20 }}>
        <div style={{ fontSize: 17, fontWeight: 800 }}>Where is {name?.trim() || "this field"}?</div>
        <div style={{ fontSize: 13, color: theme.mut, margin: "3px 0 10px" }}>
          {pin ? "Tap again to move the pin." : "Tap the middle of the field to drop a pin."} The pin places the field on your maps and sets where its weather is read.
        </div>
        <div ref={boxRef} data-testid="pin-map" style={{ height: isMobile ? "52vh" : 380, borderRadius: 12, overflow: "hidden", isolation: "isolate", cursor: "crosshair" }} />
        <div style={{ display: "flex", gap: 9, marginTop: 12 }}>
          <button type="button" onClick={onClose} style={{ ...btn, flex: 1, background: theme.fill, color: theme.ink2 }}>Cancel</button>
          {start && <button type="button" onClick={() => onSave(null)} style={{ ...btn, flex: 1, background: theme.tintRed, color: theme.red }}>Remove pin</button>}
          <button type="button" disabled={!pin} onClick={() => onSave(pin)}
            style={{ ...btn, flex: 2, background: pin ? theme.green : theme.fill, color: pin ? "#fff" : theme.mut, cursor: pin ? "pointer" : "default" }}>Use this location</button>
        </div>
      </div>
    </div>, document.body);
}
