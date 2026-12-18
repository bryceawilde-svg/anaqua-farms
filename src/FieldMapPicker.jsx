import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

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

function fillColor(field, cropFilter, offSeason) {
  if (!matchesCrop(field, cropFilter, offSeason)) return OTHER_COLOR;
  return CROP_COLORS[field.crop] || DEFAULT_COLOR;
}

function styleFor(field, cropFilter, selected, offSeason) {
  const c = fillColor(field, cropFilter, offSeason);
  return selected
    ? { color: "#fff",  weight: 3,   fillColor: c, fillOpacity: 0.72, opacity: 1 }
    : { color: c,       weight: 2,   fillColor: c, fillOpacity: matchesCrop(field, cropFilter, offSeason) ? 0.38 : 0.25, opacity: 1 };
}

function hoverStyle(field, cropFilter, offSeason) {
  const c = fillColor(field, cropFilter, offSeason);
  return   { color: "#fff",  weight: 2.5, fillColor: c, fillOpacity: 0.58, opacity: 1 };
}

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
  // id (number) → { layer, field }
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

    fields
      .filter(f => f.boundary_geojson)
      .forEach(field => {
        let gj;
        try { gj = JSON.parse(field.boundary_geojson); } catch { return; }

        const isSelected = () => stateRef.current.selectedFields.some(sf => sf.id === field.id);
        const currentStyle = () => styleFor(field, stateRef.current.cropFilter, isSelected(), stateRef.current.offSeasonCrops);

        const layer = L.geoJSON(gj, { style: currentStyle() });

        layer.on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          if (isSelected()) stateRef.current.onRemove(field.id);
          else              stateRef.current.onAdd(field);
        });
        layer.on("mouseover", () => {
          if (!isSelected()) layer.setStyle(hoverStyle(field, stateRef.current.cropFilter, stateRef.current.offSeasonCrops));
        });
        layer.on("mouseout", () => {
          layer.setStyle(currentStyle());
        });
        layer.bindTooltip(
          `<strong style="font-size:13px">${field.name}</strong><br/>${parseFloat(field.acres || 0).toFixed(2)} ac${field.crop ? ` · ${field.crop}` : ""}`,
          { sticky: true, opacity: 0.92 }
        );

        layer.addTo(map);
        layersRef.current[field.id] = { layer, field };
      });

    // Fit to the selected crop's fields, or all fields
    const cf = stateRef.current.cropFilter;
    const all = Object.values(layersRef.current);
    const matching = all.filter(({ field: f }) => matchesCrop(f, cf, stateRef.current.offSeasonCrops));
    fitVisible(map, matching.length ? matching : all);
  }, [fields]);  

  // Restyle and re-fit when crop filter changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const entries = Object.values(layersRef.current);
    const matching = entries.filter(({ field }) => matchesCrop(field, cropFilter, offSeasonCrops));
    if (matching.length) fitVisible(map, matching);
  }, [cropFilter, offKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Update styles when selection or crop filter changes
  useEffect(() => {
    const selectedIds = new Set(selectedFields.map(f => f.id));
    const map = mapRef.current;
    Object.entries(layersRef.current).forEach(([id, { layer, field }]) => {
      if (map?.hasLayer(layer)) layer.setStyle(styleFor(field, cropFilter, selectedIds.has(Number(id)), offSeasonCrops));
    });
    // Highlighted crop draws above magenta fields so its borders stay visible
    Object.values(layersRef.current).forEach(({ layer, field }) => {
      if (map?.hasLayer(layer) && matchesCrop(field, cropFilter, offSeasonCrops)) layer.bringToFront();
    });
  }, [selectedFields, cropFilter, offKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // A filter hides the fields it leaves out (selected ones stay) and zooms to the rest.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const selectedIds = new Set(selectedFields.map(f => f.id));
    const shown = [];
    Object.values(layersRef.current).forEach(entry => {
      const keep = !filterIds || filterIds.has(entry.field.id) || selectedIds.has(entry.field.id);
      if (keep) { if (!map.hasLayer(entry.layer)) entry.layer.addTo(map); shown.push(entry); }
      else if (map.hasLayer(entry.layer)) entry.layer.remove();
    });
    if (filterIds && shown.length) fitVisible(map, shown);
  }, [filterKey, fields]); // eslint-disable-line react-hooks/exhaustive-deps

  const noGeoCount = fields.filter(f => !f.boundary_geojson).length;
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
            {noGeoCount} field{noGeoCount > 1 ? "s" : ""} missing boundary
          </span>
        )}
      </div>
    </div>
  );
}
