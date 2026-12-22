import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { boundaryGroups, outlineTooltip } from "./utils/sharedBoundary";
import { DIRS, SPRAY_MPH, avoidWinds, fmtFeet, goodWinds, hazardLabel, hazardsAtRisk, kindLabel, parseHourly, windList } from "./utils/drift";
import { NEAR_FT, downwindShapes, fieldsNearPin, pinGroups } from "./utils/driftMap";
import { addPin, removePin } from "./utils/driftStore";
import { pinIcon } from "./utils/pinIcon";
import { DriftKind, DriftList } from "./DriftRisks";

// The Map tab's drift side: pin the houses, water and crops near your fields, then slide
// through the forecast to see which fields the wind carries spray from toward one.

const PLAIN_STYLE = { color: "#fff",    weight: 1.5, fillColor: "#fff",    fillOpacity: 0.12, opacity: 0.8 };
const OK_STYLE    = { color: "#7CFC00", weight: 2.5, fillColor: "#7CFC00", fillOpacity: 0.28, opacity: 1 };
const HOLD_STYLE  = { color: "#ff3b30", weight: 3,   fillColor: "#ff3b30", fillOpacity: 0.40, opacity: 1 };
const SHADE_STYLE = { stroke: false, fillColor: "#ff9500", fillOpacity: 0.38, interactive: false };

const hourKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}`;
const hourLabel = (time, i) => {
  if (i === 0) return "This hour";
  const h = Number(time.slice(11, 13));
  const day = new Date(`${time.slice(0, 10)}T12:00`).toLocaleDateString(undefined, { weekday: "short" });
  return `${day} ${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
};

export default function DriftMap({ fields, hazards, onHazardsChange, orgId, farmLat, farmLng, theme, isMobile, showToast, topSlot = null }) {
  const containerRef = useRef(null);
  const mapRef       = useRef(null);
  const fieldLayers  = useRef([]);   // [{ layer, fields }]
  const clickRef     = useRef(null);
  const [hours, setHours]   = useState(null);     // forecast from this hour on; null = none yet
  const [at, setAt]         = useState(0);
  const [handWind, setHandWind] = useState(null); // wind tapped by hand when there's no forecast
  const [placing, setPlacing] = useState(false);
  const [draft, setDraft]   = useState(null);     // { lat, lng } of a pin not saved yet
  const [kind, setKind]     = useState("houses");
  const [traits, setTraits] = useState([]);
  const [note, setNote]     = useState("");
  const [skip, setSkip]     = useState({});       // field id → ticked, where it differs from the ¼-mile rule
  const [busy, setBusy]     = useState(false);
  const [pickedId, setPickedId] = useState(null);
  const [pinKey, setPinKey] = useState(null);

  // The forecast, read again every 15 minutes so "This hour" stays true on a map left open.
  useEffect(() => {
    if (!farmLat || !farmLng) return;
    let live = true;
    const load = () => fetch(`https://api.open-meteo.com/v1/forecast?latitude=${farmLat}&longitude=${farmLng}`
      + "&hourly=wind_speed_10m,wind_direction_10m&wind_speed_unit=mph&forecast_days=3&timezone=auto")
      .then(r => r.json())
      .then(d => {
        if (!live || !d?.hourly) return;
        const now = hourKey(new Date());
        setHours(parseHourly(d.hourly).filter(h => h.time.slice(0, 13) >= now).slice(0, 48));
      })
      .catch(() => { if (live) setHours(null); });
    load();
    const timer = setInterval(load, 15 * 60 * 1000);
    return () => { live = false; clearInterval(timer); };
  }, [farmLat, farmLng]);

  const hour = hours?.length ? hours[Math.min(at, hours.length - 1)] : null;
  const wind = hour ? hour.dir : handWind;
  const speedOk = !hour || (hour.mph >= SPRAY_MPH.min && hour.mph <= SPRAY_MPH.max);

  const mapped  = useMemo(() => fields.filter(f => f.boundary_geojson), [fields]);
  const groups  = useMemo(() => boundaryGroups(mapped), [mapped]);
  const pins    = useMemo(() => pinGroups(hazards), [hazards]);
  const byField = useMemo(() => {
    const m = new Map();
    for (const h of hazards) { if (!m.has(h.field_id)) m.set(h.field_id, []); m.get(h.field_id).push(h); }
    return m;
  }, [hazards]);
  const holdIds = useMemo(() => new Set(fields.filter(f => hazardsAtRisk(byField.get(f.id), wind).length).map(f => f.id)), [fields, byField, wind]);
  const unmapped = fields.filter(f => !f.boundary_geojson && byField.has(f.id));

  const near    = useMemo(() => draft ? fieldsNearPin(draft.lat, draft.lng, mapped) : [], [draft, mapped]);
  const ticked  = (n) => skip[n.field.id] ?? n.ft <= NEAR_FT;
  const chosen  = near.filter(ticked);
  const picked  = fields.find(f => f.id === pickedId) || null;
  const pin     = pins.find(p => p.key === pinKey) || null;
  const nameOf  = (id) => fields.find(f => f.id === id)?.name || "Field";

  const closeAll = () => { setPlacing(false); setDraft(null); setPickedId(null); setPinKey(null); };
  const startPin = () => { closeAll(); setKind("houses"); setTraits([]); setNote(""); setSkip({}); setPlacing(true); };
  useEffect(() => {
    clickRef.current = {
      map:   (ll) => { if (placing) { setDraft({ lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6) }); setPlacing(false); } },
      field: (id) => { if (!placing && !draft) { setPinKey(null); setPickedId(id); } },
      pin:   (key) => { if (!placing && !draft) { setPickedId(null); setPinKey(key); } },
    };
  });

  useEffect(() => {
    const map = L.map(containerRef.current, { zoomControl: !isMobile, preferCanvas: true });
    L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { attribution: "Tiles © Esri", maxZoom: 19 }
    ).addTo(map);
    map.setView([farmLat || 26.4, farmLng || -97.8], 12);
    // The shading sits under the field outlines so it never hides one.
    map.createPane("shade").style.zIndex = 350;
    map.on("click", e => clickRef.current.map(e.latlng));
    mapRef.current = map;
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => map.invalidateSize()) : null;
    ro?.observe(containerRef.current);
    return () => { ro?.disconnect(); map.remove(); mapRef.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const outlineKey = groups.map(g => g.fields.map(f => f.id).join("+") + g.key.length).join(",");
  useEffect(() => {
    const map = mapRef.current;
    fieldLayers.current.forEach(x => x.layer.remove());
    fieldLayers.current = [];
    const bounds = L.latLngBounds([]);
    for (const { key, fields: group } of groups) {
      let gj; try { gj = JSON.parse(key); } catch { continue; }
      const layer = L.geoJSON(gj, { style: PLAIN_STYLE });
      if (!isMobile) layer.bindTooltip(outlineTooltip(group, { acres: false }), { sticky: true });
      layer.on("click", () => clickRef.current.field(group[0].id));
      layer.addTo(map);
      fieldLayers.current.push({ layer, fields: group });
      bounds.extend(layer.getBounds());
    }
    if (bounds.isValid()) { map.invalidateSize(); map.fitBounds(bounds, { padding: [30, 30] }); }
  }, [outlineKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Color the fields for this wind and shade the ground downwind of the ones to hold.
  useEffect(() => {
    const map = mapRef.current;
    const shade = L.layerGroup().addTo(map);
    const renderer = L.canvas({ pane: "shade" });
    for (const { layer, fields: group } of fieldLayers.current) {
      const hold = group.some(f => holdIds.has(f.id));
      const risks = group.some(f => byField.has(f.id));
      layer.setStyle({ ...(hold ? HOLD_STYLE : risks && wind ? OK_STYLE : PLAIN_STYLE),
        ...(group.some(f => f.id === pickedId) ? { weight: 5 } : {}), dashArray: group.length > 1 ? "7 5" : null });
      if (hold || (wind && group.some(f => f.id === pickedId))) {
        downwindShapes(group[0], wind).forEach(s => L.polygon(s, { ...SHADE_STYLE, renderer, pane: "shade" }).addTo(shade));
      }
    }
    return () => { shade.remove(); renderer.remove(); };
  }, [holdIds, byField, wind, pickedId, outlineKey]);

  useEffect(() => {
    const layer = L.layerGroup().addTo(mapRef.current);
    for (const p of pins) {
      L.marker([p.lat, p.lng], { icon: pinIcon(p.kind, hazardsAtRisk(p.rows, wind).length > 0), title: kindLabel(p.kind), alt: kindLabel(p.kind) })
        .on("click", () => clickRef.current.pin(p.key)).addTo(layer);
    }
    return () => layer.remove();
  }, [pins, wind]);

  // The pin being placed can be dragged until it's saved.
  useEffect(() => {
    if (!draft) return;
    const m = L.marker([draft.lat, draft.lng], { icon: pinIcon(kind, false), draggable: true, zIndexOffset: 1000 }).addTo(mapRef.current);
    m.on("dragend", () => { const ll = m.getLatLng(); setDraft({ lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6) }); });
    return () => m.remove();
  }, [draft, kind]);

  // On a phone the panel covers the lower half, so slide a pin dropped there up into view.
  useEffect(() => {
    if (!draft || !isMobile) return;
    const map = mapRef.current, h = map.getSize().y;
    const y = map.latLngToContainerPoint([draft.lat, draft.lng]).y;
    if (y > h * 0.4) map.panBy([0, y - h * 0.35]);
  }, [draft, isMobile]);

  const save = async () => {
    if (!chosen.length || busy) return;
    setBusy(true);
    const err = await addPin({ orgId, ...draft, near: chosen, kind, traits, note: note.trim() }, hazards, onHazardsChange);
    setBusy(false);
    if (err) { showToast(err); return; }
    showToast(`${kindLabel(kind)} pinned beside ${chosen.length} field${chosen.length > 1 ? "s" : ""}`, "success");
    closeAll();
  };
  const remove = async (rows) => {
    const err = await removePin(rows, hazards, onHazardsChange);
    if (err) showToast(err);
  };

  const card = { background: theme.card, color: theme.ink, borderRadius: 14, boxShadow: "0 2px 10px rgba(0,0,0,0.25)" };
  const mainBtn = (on) => ({ padding: "13px 18px", borderRadius: 12, border: "none", fontSize: 14.5, fontWeight: 800, fontFamily: "inherit",
    cursor: on ? "pointer" : "default", background: on ? theme.header : theme.fill, color: on ? "#fff" : theme.mut });

  const panel = (title, sub, body, footer) => (
    <div style={{ position: "absolute", zIndex: 1100, background: theme.card, display: "flex", flexDirection: "column", boxShadow: "0 -10px 34px rgba(0,0,0,0.28)",
      ...(isMobile ? { left: 0, right: 0, bottom: 0, maxHeight: "56%", borderRadius: "22px 22px 0 0" } : { top: 14, right: 14, maxHeight: "calc(100% - 28px)", width: 380, borderRadius: 18 }) }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "14px 16px 8px" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 18, fontWeight: 800, color: theme.ink }}>{title}</div>
          {sub && <div style={{ fontSize: 13, color: theme.ink2, marginTop: 2 }}>{sub}</div>}
        </div>
        <button type="button" onClick={closeAll} aria-label="Close" style={{ flexShrink: 0, width: 38, height: 38, borderRadius: "50%", border: `1px solid ${theme.line}`,
          background: theme.card, color: theme.ink2, fontSize: 22, lineHeight: 1, cursor: "pointer" }}>×</button>
      </div>
      <div style={{ overflowY: "auto", padding: "4px 16px 14px" }}>{body}</div>
      {footer && <div style={{ padding: "10px 16px 14px", borderTop: `1px solid ${theme.divider}` }}>{footer}</div>}
    </div>
  );

  const draftPanel = draft && panel("What's here?", "Drag the pin to move it.", (
    <>
      <DriftKind kind={kind} onKind={setKind} traits={traits} onTraits={setTraits} theme={theme} />
      <div style={{ fontSize: 12.5, fontWeight: 700, color: theme.ink2, margin: "4px 0 6px" }}>Fields it matters for</div>
      {!near.length && <div style={{ fontSize: 13.5, color: theme.amber, fontWeight: 700 }}>No field outline within ½ mile. Drag the pin closer.</div>}
      {near.map(n => (
        <label key={n.field.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 0", borderTop: `1px solid ${theme.divider}`, cursor: "pointer" }}>
          <input type="checkbox" checked={ticked(n)} onChange={() => setSkip(s => ({ ...s, [n.field.id]: !ticked(n) }))} style={{ width: 20, height: 20, accentColor: theme.green }} />
          <span style={{ flex: 1, minWidth: 0, fontSize: 14.5, fontWeight: 700, color: theme.ink }}>{n.field.name}
            <span style={{ display: "block", fontSize: 12.5, fontWeight: 500, color: theme.ink2 }}>
              {n.winds.length === DIRS.length ? "Inside this field · no wind is clear" : `Avoid ${windList(n.winds)} wind`}
            </span>
          </span>
          <span style={{ fontSize: 14, fontWeight: 700, color: theme.ink, whiteSpace: "nowrap" }}>{fmtFeet(n.ft)}</span>
        </label>
      ))}
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="Note (optional), like whose place it is"
        style={{ width: "100%", boxSizing: "border-box", marginTop: 8, padding: "10px 11px", borderRadius: 10, border: `1.5px solid ${theme.inputLine}`,
          background: theme.input, color: theme.ink, fontSize: 16, fontFamily: "inherit" }} />
    </>
  ), (
    <button type="button" onClick={save} disabled={!chosen.length || busy} style={{ ...mainBtn(chosen.length && !busy), width: "100%" }}>
      {busy ? "Saving…" : `Save for ${chosen.length} field${chosen.length === 1 ? "" : "s"}`}
    </button>
  ));

  const pinPanel = pin && panel(kindLabel(pin.kind), pin.rows[0].note, (
    <>
      {pin.rows.map(h => {
        const risk = hazardsAtRisk([h], wind).length > 0;
        return (
          <div key={h.id} style={{ padding: "9px 0", borderTop: `1px solid ${theme.divider}`, fontSize: 13.5, color: theme.ink2 }}>
            <b style={{ color: theme.ink, fontSize: 14.5 }}>{nameOf(h.field_id)}</b> · {fmtFeet(h.distance_ft ?? 0)} away
            <div style={{ color: risk ? theme.red : theme.ink2, fontWeight: risk ? 800 : 500 }}>
              {risk ? `${wind} wind blows toward it` : `Avoid ${windList(avoidWinds([h]))} wind`}
            </div>
          </div>
        );
      })}
      <button type="button" onClick={() => remove(pin.rows)} style={{ marginTop: 8, padding: "10px 14px", borderRadius: 10, border: `1.5px solid ${theme.line}`,
        background: theme.card, color: theme.red, fontSize: 13.5, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>Remove pin</button>
    </>
  ));

  const pickedRisks = picked ? byField.get(picked.id) || [] : [];
  const sharing = picked ? groups.find(g => g.fields.some(f => f.id === picked.id))?.fields || [] : [];
  const ok = goodWinds(pickedRisks);
  const pickedPanel = picked && panel(picked.name,
    !pickedRisks.length ? "No drift risks noted" : ok.length ? `Clear in ${windList(ok)} wind` : "No wind is clear of every risk", (
    <>
      {sharing.length > 1 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
          {sharing.map(f => (
            <button key={f.id} type="button" onClick={() => setPickedId(f.id)} style={{ padding: "7px 12px", borderRadius: 999, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
              border: `1.5px solid ${f.id === picked.id ? theme.green : theme.line}`, background: f.id === picked.id ? theme.tintGreen : theme.card, color: theme.ink }}>{f.name}</button>
          ))}
        </div>
      )}
      <DriftList hazards={pickedRisks} theme={theme} onRemove={(h) => remove([h])} />
      {wind && pickedRisks.length > 0 && (
        <div style={{ marginTop: 10, fontSize: 13.5, fontWeight: 800, color: holdIds.has(picked.id) ? theme.red : theme.onGreen }}>
          {holdIds.has(picked.id) ? `Hold: ${wind} wind blows toward ${hazardsAtRisk(pickedRisks, wind).map(hazardLabel).join(", ")}` : `${wind} wind blows clear of these`}
        </div>
      )}
      {pickedRisks.some(h => h.kind === "crop") && (
        <div style={{ marginTop: 8, fontSize: 12.5, color: theme.ink2 }}>A neighbor's crop shows as a risk here for any spray. The ticket checks it against the mix.</div>
      )}
    </>
  ));

  const open = draftPanel || pinPanel || pickedPanel;
  const held = [...holdIds].length;

  return (
    <div style={{ position: "relative", isolation: "isolate", height: "100%", width: "100%", overflow: "hidden" }}>
      <div ref={containerRef} style={{ position: "absolute", inset: 0, cursor: placing ? "crosshair" : undefined }} />

      <div style={{ position: "absolute", top: 12, left: isMobile ? 12 : 58, right: isMobile ? 12 : (open ? 408 : 12), maxWidth: 420, zIndex: 1050 }}>
        {topSlot}
        <div style={{ ...card, padding: "10px 14px 12px", marginTop: 8 }}>
          {hour ? (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                {/* Points the way the wind is blowing */}
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke={theme.ink} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
                  style={{ flexShrink: 0, transform: `rotate(${DIRS.indexOf(wind) * 45 + 180}deg)` }}><path d="M12 21V3M5 10l7-7 7 7" /></svg>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 800 }}>{hourLabel(hour.time, Math.min(at, hours.length - 1))} · {wind} {hour.mph} mph</div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: held ? theme.red : theme.ink2 }}>
                    {held ? `${held} field${held > 1 ? "s" : ""} to hold` : "No noted risk downwind"}
                    {!speedOk && <span style={{ color: theme.amber }}> · outside {SPRAY_MPH.min}–{SPRAY_MPH.max} mph</span>}
                  </div>
                </div>
              </div>
              <input type="range" min={0} max={hours.length - 1} value={Math.min(at, hours.length - 1)} onChange={e => setAt(Number(e.target.value))}
                aria-label="Forecast hour" aria-valuetext={hourLabel(hour.time, at)} style={{ width: "100%", margin: "8px 0 0", height: 28, accentColor: theme.green }} />
            </>
          ) : (
            <>
              <div style={{ fontSize: 13, fontWeight: 700, color: theme.ink2, marginBottom: 7 }}>
                {farmLat ? "No forecast right now." : "Set the farm's location to see the forecast."} Tap the wind:
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: 4 }}>
                {DIRS.map(d => (
                  <button key={d} type="button" onClick={() => setHandWind(d)} style={{ padding: "10px 0", borderRadius: 8, border: "none", fontSize: 13, fontWeight: 800, cursor: "pointer", fontFamily: "inherit",
                    background: wind === d ? theme.header : theme.fill, color: wind === d ? "#fff" : theme.ink2 }}>{d}</button>
                ))}
              </div>
              {wind && <div style={{ marginTop: 7, fontSize: 13, fontWeight: 700, color: held ? theme.red : theme.ink2 }}>{held ? `${held} field${held > 1 ? "s" : ""} to hold` : "No noted risk downwind"}</div>}
            </>
          )}
          {unmapped.length > 0 && (
            <div style={{ marginTop: 6, fontSize: 12.5, fontWeight: 700, color: theme.amber }}>
              Not on the map (no outline): {unmapped.map(f => f.name + (holdIds.has(f.id) ? " (hold)" : "")).join(", ")}
            </div>
          )}
        </div>
      </div>

      {!open && (
        <div style={{ position: "absolute", left: 12, right: 12, bottom: 22, zIndex: 1050, display: "flex", flexDirection: "column", alignItems: "center", gap: 8, pointerEvents: "none" }}>
          {placing ? (
            <button type="button" onClick={closeAll} style={{ ...mainBtn(true), pointerEvents: "auto", boxShadow: "0 2px 10px rgba(0,0,0,0.35)" }}>Tap the spot on the map · Cancel</button>
          ) : (
            <>
              <button type="button" onClick={startPin} style={{ ...mainBtn(true), pointerEvents: "auto", boxShadow: "0 2px 10px rgba(0,0,0,0.35)" }}>+ Pin a drift risk</button>
              {held > 0 && (
                <div style={{ background: "rgba(20,24,22,0.82)", color: "#fff", fontSize: 12.5, fontWeight: 600, padding: "7px 12px", borderRadius: 12, textAlign: "center" }}>
                  Shading is ¼ mile downwind. It shows direction, not how far spray will drift.
                </div>
              )}
            </>
          )}
        </div>
      )}
      {open}
    </div>
  );
}
