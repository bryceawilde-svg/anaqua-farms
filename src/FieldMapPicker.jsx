import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { outlineTooltip } from "./utils/sharedBoundary";
import { hasPin, mapGroups } from "./utils/fieldPins";
import { fieldLayer } from "./utils/fieldLayer";

// High-contrast colors that read clearly on Esri satellite imagery
const CROP_COLORS = {
  Cotton:  "#FFE600",  // bright yellow
  Corn:    "#00D9FF",  // bright cyan
  Soybean: "#7CFC00",  // lawn green
};
const DEFAULT_COLOR = "#FF8C00";  // orange for no-crop / unknown
const OTHER_COLOR   = "#E000E0";  // magenta for fields outside the selected crop

const isFallow = (c) => /^fallow$/i.test(c || "");

// A Fallow ticket matches fallow fields, fields whose crop is out of season
// (Pre-Season / Post-Harvest in Crop Season Status) and fields whose crop was marked
// harvested in the crop plan (off.ids); they keep their crop color.
const matchesCrop = (field, cropFilter, off) => {
  if (!cropFilter) return true;
  if (isFallow(cropFilter)) return isFallow(field.crop) || off.crops.includes(field.crop) || off.ids.has(field.id);
  return field.crop === cropFilter && !off.ids.has(field.id);
};

// One outline can carry several fields (a shared boundary). It matches the crop
// filter when any of its fields does, and takes the color of the first that does.
const groupMatches = (fields, cropFilter, off) => fields.some(f => matchesCrop(f, cropFilter, off));

function fillColor(fields, cropFilter, offSeason) {
  const f = fields.find(x => matchesCrop(x, cropFilter, offSeason));
  if (!f) return OTHER_COLOR;
  return CROP_COLORS[f.crop] || DEFAULT_COLOR;
}

// A shared outline gets a dashed border, so two fields on one shape read as such.
function styleFor(fields, cropFilter, selected, offSeason) {
  const c = fillColor(fields, cropFilter, offSeason);
  const dash = fields.length > 1 ? { dashArray: "7 5" } : { dashArray: null };
  return selected
    ? { color: "#fff",  weight: 3,   fillColor: c, fillOpacity: 0.72, opacity: 1, ...dash }
    : { color: c,       weight: 2,   fillColor: c, fillOpacity: groupMatches(fields, cropFilter, offSeason) ? 0.38 : 0.25, opacity: 1, ...dash };
}

function hoverStyle(fields, cropFilter, offSeason) {
  const c = fillColor(fields, cropFilter, offSeason);
  return   { color: "#fff",  weight: 2.5, fillColor: c, fillOpacity: 0.58, opacity: 1, dashArray: fields.length > 1 ? "7 5" : null };
}

const escHtml = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function fitVisible(map, entries) {
  const bounds = entries
    .map(({ layer }) => { try { return layer.getBounds(); } catch { return null; } })
    .filter(Boolean);
  if (!bounds.length) return;
  const merged = bounds.reduce((a, b) => a.extend(b), L.latLngBounds(bounds[0]));
  map.fitBounds(merged, { padding: [20, 20] });
}

export default function FieldMapPicker({ fields, selectedFields, onAdd, onRemove, cropFilter, offSeasonCrops: offCrops = [], fallowIds = [], filterIds = null }) {
  const offKey = offCrops.join("|") + "#" + fallowIds.join(",");
  const offSeasonCrops = useMemo(() => ({ crops: offCrops, ids: new Set(fallowIds) }), [offKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const filterKey = filterIds ? [...filterIds].sort().join(",") : "";
  const containerRef = useRef(null);
  const mapRef       = useRef(null);
  // outline key → { layer, fields } (one outline can carry several fields)
  const layersRef    = useRef({});
  // Keeps click handlers and filter current without rebuilding layers
  const stateRef     = useRef({ selectedFields, onAdd, onRemove, cropFilter, offSeasonCrops });
  useEffect(() => { stateRef.current = { selectedFields, onAdd, onRemove, cropFilter, offSeasonCrops }; });

  // Init map once on mount
  useEffect(() => {
    const map = L.map(containerRef.current, {
      zoomControl: true,
      attributionControl: true,
      preferCanvas: true,
    });
    L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { attribution: "Tiles © Esri", maxZoom: 19 }
    ).addTo(map);
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; };
  }, []);

  // Build polygon layers when fields arrive
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fields.length) return;

    Object.values(layersRef.current).forEach(({ layer }) => layer.remove());
    layersRef.current = {};

    mapGroups(fields).forEach((entry) => {
        const { key, fields: group } = entry;
        const isPicked = (f) => stateRef.current.selectedFields.some(sf => sf.id === f.id);
        const anySelected = () => group.some(isPicked);
        const currentStyle = () => styleFor(group, stateRef.current.cropFilter, anySelected(), stateRef.current.offSeasonCrops);
        const toggle = (f) => { if (isPicked(f)) stateRef.current.onRemove(f.id); else stateRef.current.onAdd(f); };

        const layer = fieldLayer(entry, currentStyle());
        if (!layer) return;

        layer.on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          if (group.length === 1) { toggle(group[0]); return; }
          // Shared boundary: with a crop picked and only one of its fields that crop,
          // that one is meant. Otherwise ask which field.
          const { cropFilter: cf, offSeasonCrops: off } = stateRef.current;
          const fits = cf ? group.filter(f => matchesCrop(f, cf, off)) : [];
          if (fits.length === 1) { toggle(fits[0]); return; }
          const html = `<div style="font-size:12px;font-weight:700;margin-bottom:6px">Shared boundary — pick the field</div>`
            + group.map((f, i) => `<button data-i="${i}" style="display:block;width:100%;text-align:left;margin:0 0 5px;padding:7px 9px;border-radius:7px;cursor:pointer;font:inherit;font-size:12.5px;`
              + (isPicked(f) ? `background:#1f6f3f;color:#fff;border:1px solid #1f6f3f">✓ ` : `background:#fff;color:#222;border:1px solid #bbb">`)
              + `<strong>${escHtml(f.name)}</strong> · ${(parseFloat(f.acres) || 0).toFixed(1)} ac${f.crop ? ` · ${escHtml(f.crop)}` : ""}</button>`).join("");
          // The hover label would sit on top of the choice, so it's off while the popup is open.
          layer.closeTooltip(); layer.unbindTooltip();
          const popup = L.popup({ closeButton: true, autoPan: true, minWidth: 210 }).setLatLng(e.latlng).setContent(html).openOn(map);
          popup.on("remove", () => layer.bindTooltip(tip, { sticky: true, opacity: 0.92 }));
          popup.getElement()?.querySelectorAll("button[data-i]").forEach(btn => {
            btn.addEventListener("click", (ev) => { ev.stopPropagation(); toggle(group[Number(btn.dataset.i)]); map.closePopup(popup); });
          });
        });
        layer.on("mouseover", () => {
          if (!anySelected()) layer.setStyle(hoverStyle(group, stateRef.current.cropFilter, stateRef.current.offSeasonCrops));
        });
        layer.on("mouseout", () => {
          layer.setStyle(currentStyle());
        });
        const tip = outlineTooltip(group);
        layer.bindTooltip(tip, { sticky: true, opacity: 0.92 });

        layer.addTo(map);
        layersRef.current[key] = { layer, fields: group };
      });

    // Fit to the selected crop's fields, or all fields
    const cf = stateRef.current.cropFilter;
    const all = Object.values(layersRef.current);
    const matching = all.filter(({ fields: g }) => groupMatches(g, cf, stateRef.current.offSeasonCrops));
    fitVisible(map, matching.length ? matching : all);
  }, [fields]);  

  // Restyle and re-fit when crop filter changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const entries = Object.values(layersRef.current);
    const matching = entries.filter(({ fields: g }) => groupMatches(g, cropFilter, offSeasonCrops));
    if (matching.length) fitVisible(map, matching);
  }, [cropFilter, offKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Update styles when selection or crop filter changes
  useEffect(() => {
    const selectedIds = new Set(selectedFields.map(f => f.id));
    const map = mapRef.current;
    Object.values(layersRef.current).forEach(({ layer, fields: g }) => {
      if (map?.hasLayer(layer)) layer.setStyle(styleFor(g, cropFilter, g.some(f => selectedIds.has(f.id)), offSeasonCrops));
    });
    // Highlighted crop draws above magenta fields so its borders stay visible
    Object.values(layersRef.current).forEach(({ layer, fields: g }) => {
      if (map?.hasLayer(layer) && groupMatches(g, cropFilter, offSeasonCrops)) layer.bringToFront();
    });
  }, [selectedFields, cropFilter, offKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // A filter hides the fields it leaves out (selected ones stay) and zooms to the rest.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const selectedIds = new Set(selectedFields.map(f => f.id));
    const shown = [];
    Object.values(layersRef.current).forEach(entry => {
      const keep = !filterIds || entry.fields.some(f => filterIds.has(f.id) || selectedIds.has(f.id));
      if (keep) { if (!map.hasLayer(entry.layer)) entry.layer.addTo(map); shown.push(entry); }
      else if (map.hasLayer(entry.layer)) entry.layer.remove();
    });
    if (filterIds && shown.length) fitVisible(map, shown);
  }, [filterKey, fields]); // eslint-disable-line react-hooks/exhaustive-deps

  const noGeoCount = fields.filter(f => !f.boundary_geojson && !hasPin(f)).length;
  const legend = cropFilter && isFallow(cropFilter)
    ? [...offSeasonCrops.crops.map(c => [`${c} (off season)`, CROP_COLORS[c] || DEFAULT_COLOR]), [cropFilter, DEFAULT_COLOR], ["In-season fields", OTHER_COLOR]]
    : cropFilter
    ? [[cropFilter, CROP_COLORS[cropFilter] || DEFAULT_COLOR], ["Other fields", OTHER_COLOR]]
    : [...Object.entries(CROP_COLORS), ["Other", DEFAULT_COLOR]];

  return (
    <div>
      <div
        ref={containerRef}
        // isolation keeps Leaflet's z-indexes (up to 1000) under the app's fixed header / nav
        style={{ height: 360, borderRadius: 6, border: "1.5px solid #c8dbb0", overflow: "hidden", position: "relative", isolation: "isolate" }}
      />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 4 }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {legend.map(([crop, color]) => (
            <span key={crop} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, color: "#555" }}>
              <span style={{ display: "inline-block", width: 12, height: 12, borderRadius: 2, background: color, border: "1px solid #999" }} />
              {crop}
            </span>
          ))}
        </div>
        {noGeoCount > 0 && (
          <span style={{ fontSize: 11, color: "#aaa" }}>
            {noGeoCount} field{noGeoCount > 1 ? "s" : ""} not on the map
          </span>
        )}
      </div>
    </div>
  );
}
