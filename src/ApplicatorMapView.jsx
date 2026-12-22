import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { boundaryGroups, outlineTooltip } from "./utils/sharedBoundary";
import { pinIcon } from "./utils/pinIcon";

const LIB_STYLE   = { color: "#e000e0", weight: 2,   fillColor: "#e67be6", fillOpacity: 0.35, opacity: 1 };
const BASE_STYLE  = { color: "#1e6fd9", weight: 2.5, fillColor: "#3d8bff", fillOpacity: 0.45, opacity: 1 };
const FOCUS_STYLE = { color: "#fff",    weight: 3,   fillColor: "#FFE600", fillOpacity: 0.70, opacity: 1 };
const DONE_STYLE  = LIB_STYLE;

const ME_ICON = L.divIcon({
  className: "",
  html: '<div style="width:18px;height:18px;border-radius:50%;background:#1a73e8;border:3px solid #fff;box-shadow:0 0 0 2px rgba(26,115,232,.35),0 1px 4px rgba(0,0,0,.5);box-sizing:border-box"></div>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

// padBottom keeps fields clear of anything covering the foot of the map — in
// the cab that's the details sheet you drag up over it.
export default function ApplicatorMapView({ fields, libraryFields = [], focusFieldId, completedFieldIds = [], onFieldClick, height = 280, borderRadius = 6, padBottom = 0, driftPins = [] }) {
  const containerRef = useRef(null);
  const mapRef       = useRef(null);
  const layersRef    = useRef({});  // ticket field id → L.geoJSON layer (shared outlines: one layer, several ids)
  const libLayersRef = useRef([]);
  const onClickRef   = useRef(onFieldClick);
  onClickRef.current = onFieldClick;
  const completedFieldIdsRef = useRef(completedFieldIds);
  useEffect(() => { completedFieldIdsRef.current = completedFieldIds; });
  const padRef       = useRef(padBottom);
  padRef.current     = padBottom;
  const meMarkerRef  = useRef(null);
  const meCircleRef  = useRef(null);
  const watchIdRef   = useRef(null);
  const centerNextRef = useRef(false);
  const [locStatus, setLocStatus] = useState("off"); // off | searching | on | denied | unavailable

  useEffect(() => {
    const map = L.map(containerRef.current, { zoomControl: true, preferCanvas: true });
    L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { attribution: "Tiles © Esri", maxZoom: 19 }
    ).addTo(map);
    mapRef.current = map;
    return () => {
      if (watchIdRef.current != null) navigator.geolocation.clearWatch(watchIdRef.current);
      map.remove(); mapRef.current = null;
    };
  }, []);

  // The cab mounts us inside a stage whose size settles a tick after we're
  // created, so keep Leaflet's idea of the container in step with the real one.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => mapRef.current?.invalidateSize());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const startLocating = () => {
    if (!("geolocation" in navigator)) { setLocStatus("unavailable"); return; }
    if (watchIdRef.current != null) return;
    setLocStatus("searching");
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const map = mapRef.current;
        if (!map) return;
        const ll = [pos.coords.latitude, pos.coords.longitude];
        const acc = pos.coords.accuracy || 0;
        if (!meMarkerRef.current) {
          meCircleRef.current = L.circle(ll, { radius: acc, color: "#1a73e8", weight: 1, fillColor: "#1a73e8", fillOpacity: 0.12, interactive: false }).addTo(map);
          meMarkerRef.current = L.marker(ll, { icon: ME_ICON, interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(map);
        } else {
          meMarkerRef.current.setLatLng(ll);
          meCircleRef.current.setLatLng(ll).setRadius(acc);
        }
        setLocStatus("on");
        if (centerNextRef.current) {
          centerNextRef.current = false;
          map.flyTo(ll, Math.max(map.getZoom(), 15), { duration: 0.6 });
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          navigator.geolocation.clearWatch(watchIdRef.current);
          watchIdRef.current = null;
          setLocStatus("denied");
        } else if (!meMarkerRef.current) {
          setLocStatus("unavailable");
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
  };

  // Start automatically only if location was already allowed, so opening the map never prompts
  useEffect(() => {
    navigator.permissions?.query({ name: "geolocation" })
      .then(p => { if (p.state === "granted") startLocating(); })
      .catch(() => {});
  }, []); // eslint-disable-line

  const onLocateClick = () => {
    const map = mapRef.current;
    if (meMarkerRef.current && map) {
      map.flyTo(meMarkerRef.current.getLatLng(), Math.max(map.getZoom(), 15), { duration: 0.6 });
      return;
    }
    centerNextRef.current = true;
    if (locStatus === "denied" || locStatus === "unavailable") {
      if (watchIdRef.current != null) navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    startLocating();
  };

  const fitPad = (n) => ({
    paddingTopLeft:     [n, n],
    paddingBottomRight: [n, n + padRef.current],
  });

  // One layer per outline; a shared boundary names every field on it.
  const addFieldLayer = (map, key, tooltip, style, onClick) => {
    let gj; try { gj = JSON.parse(key); } catch { return null; }
    const layer = L.geoJSON(gj, { style });
    layer.bindTooltip(tooltip, { sticky: true, opacity: 0.9 });
    layer.on("click", () => {
      try { map.flyToBounds(layer.getBounds(), { ...fitPad(40), duration: 0.6 }); } catch { /* no-op */ }
      onClick?.();
    });
    layer.addTo(map);
    return layer;
  };

  // Keyed on ids so routine ticket saves don't rebuild layers or reset the view
  const fieldKey = fields.map(f => f.id).join(",");
  const libKey   = libraryFields.filter(f => f.boundary_geojson).map(f => f.id).join(",");

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    libLayersRef.current.forEach(l => l.remove());
    Object.values(layersRef.current).forEach(l => l.remove());
    libLayersRef.current = [];
    layersRef.current = {};

    const ticketGroups = boundaryGroups(fields);
    const ticketKeys = new Set(ticketGroups.map(g => g.key));
    const libGroups = boundaryGroups(libraryFields);
    libGroups
      .filter(g => !ticketKeys.has(g.key))
      .forEach(g => {
        const layer = addFieldLayer(map, g.key, outlineTooltip(g.fields, { acres: false }), LIB_STYLE);
        if (layer) libLayersRef.current.push(layer);
      });

    const doneSet = new Set(completedFieldIds);
    const allBounds = [];
    ticketGroups.forEach(({ key, fields: group }) => {
      const ids = group.map(f => f.id);
      // A field sharing this outline but not on the ticket is named, so the
      // operator knows only part of the shape is to be sprayed.
      const others = (libGroups.find(g => g.key === key)?.fields || []).filter(f => !ids.includes(f.id));
      const tip = outlineTooltip(group, { acres: false })
        + (others.length ? `<div style="font-size:11px;margin-top:3px;color:#a33">Not on this ticket: ${others.map(f => f.name.replace(/[<>&]/g, "")).join(", ")}</div>` : "");
      const style = ids.includes(focusFieldId) ? FOCUS_STYLE : ids.every(id => doneSet.has(id)) ? DONE_STYLE : BASE_STYLE;
      const layer = addFieldLayer(map, key, tip, style, () => {
        const done = new Set(completedFieldIdsRef.current);
        onClickRef.current?.((ids.find(id => !done.has(id)) ?? ids[0]));
      });
      if (!layer) return;
      ids.forEach(id => { layersRef.current[id] = layer; });
      try { allBounds.push(layer.getBounds()); } catch { /* no-op */ }
    });

    if (allBounds.length) {
      map.invalidateSize();   // fit against the container's real size, not a stale one
      const merged = allBounds.reduce((a, b) => a.extend(b), L.latLngBounds(allBounds[0]));
      map.fitBounds(merged, fitPad(24));
    }
  }, [fieldKey, libKey]); // eslint-disable-line

  // Pinned drift risks beside this ticket's fields: [{ key, lat, lng, kind, risk, label }]
  const pinKey = driftPins.map(p => `${p.key}:${p.risk}:${p.label}`).join("|");
  useEffect(() => {
    const layer = L.layerGroup().addTo(mapRef.current);
    driftPins.forEach(p => {
      const text = document.createElement("span");
      text.textContent = p.label;
      L.marker([p.lat, p.lng], { icon: pinIcon(p.kind, p.risk) }).bindTooltip(text, { direction: "top", offset: [0, -16] }).addTo(layer);
    });
    return () => layer.remove();
  }, [pinKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Highlight + fly to focused field
  useEffect(() => {
    const doneSet = new Set(completedFieldIds);
    // Fields on a shared outline share one layer: focus wins, done only when all are.
    const byLayer = new Map();
    Object.entries(layersRef.current).forEach(([id, layer]) => {
      if (!byLayer.has(layer)) byLayer.set(layer, []);
      byLayer.get(layer).push(Number(id));
    });
    byLayer.forEach((ids, layer) => {
      layer.setStyle(
        ids.includes(focusFieldId)          ? FOCUS_STYLE :
        ids.every(id => doneSet.has(id))    ? DONE_STYLE  : BASE_STYLE
      );
    });
    if (focusFieldId && layersRef.current[focusFieldId]) {
      try {
        mapRef.current?.flyToBounds(
          layersRef.current[focusFieldId].getBounds(),
          { ...fitPad(40), duration: 0.6 }
        );
      } catch { /* no-op */ }
    }
  }, [focusFieldId, completedFieldIds.join(",")]); // eslint-disable-line

  const locMsg = locStatus === "denied"
    ? "Location is blocked. Allow it for this app in your phone's Settings."
    : locStatus === "unavailable" ? "Can't get your location right now." : null;

  return (
    // isolation: Leaflet's panes/controls use z-index up to 1000; contain them so the
    // map can't paint over the app's fixed header and bottom nav when scrolled.
    // The height lives on the wrapper too, so callers can hand us a percentage
    // and have it resolve against their own box (the cab's map/sheet stage).
    <div style={{ position: "relative", isolation: "isolate", height }}>
      <div ref={containerRef} style={{ height: "100%", width: "100%", borderRadius, overflow: "hidden" }} />
      <button type="button" onClick={onLocateClick}
        title="Show my location" aria-label="Show my location"
        style={{ position: "absolute", top: 10, right: 10, zIndex: 1000, width: 44, height: 44,
          borderRadius: 6, border: "2px solid rgba(0,0,0,0.25)", background: "#fff", cursor: "pointer",
          display: "flex", alignItems: "center", justifyContent: "center", padding: 0,
          color: locStatus === "on" ? "#1a73e8" : "#444" }}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"
          style={locStatus === "searching" ? { animation: "blLocPulse 1s ease-in-out infinite" } : undefined}>
          <circle cx="12" cy="12" r="7" />
          <circle cx="12" cy="12" r="2.5" fill={locStatus === "on" ? "currentColor" : "none"} />
          <path d="M12 1v4M12 19v4M1 12h4M19 12h4" />
        </svg>
      </button>
      <style>{"@keyframes blLocPulse{0%,100%{opacity:1}50%{opacity:.3}}"}</style>
      {locMsg && (
        <div style={{ position: "absolute", left: 10, right: 10, bottom: 24, zIndex: 1000, background: "rgba(255,255,255,0.95)",
          borderRadius: 6, padding: "6px 10px", fontSize: 12, color: "#7a2a00", boxShadow: "0 1px 4px rgba(0,0,0,0.25)" }}>
          {locMsg}
        </div>
      )}
    </div>
  );
}
