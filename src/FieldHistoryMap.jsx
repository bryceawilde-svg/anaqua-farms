import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { boundaryGroups, outlineTooltip } from "./utils/sharedBoundary";

// Same look as the cab's queue map: library fields in magenta, the picked one in yellow.
const FIELD_STYLE = { color: "#e000e0", weight: 2,   fillColor: "#e67be6", fillOpacity: 0.30, opacity: 1 };
const HAS_STYLE   = { color: "#1e6fd9", weight: 2.5, fillColor: "#3d8bff", fillOpacity: 0.40, opacity: 1 };
const PICK_STYLE  = { color: "#fff",    weight: 3,   fillColor: "#FFE600", fillOpacity: 0.65, opacity: 1 };

const mono = "'Space Grotesk',monospace";

// One application of one ticket on one field. The field's own row in the schedule
// carries the day it was actually sprayed; until then it's the ticket's planned date.
function applicationsFor(field, tickets) {
  const out = [];
  for (const t of tickets) {
    const sf = (t.selectedFields || []).find(f => f.id === field.id || (f.name && f.name === field.name));
    if (!sf) continue;
    const fs = (t.fieldSchedule || []).find(x => x.id === sf.id) || {};
    const sprayed = !!(fs.actualDateEnd || fs.actualTimeEnd) || t.queue_status === "completed";
    const date = fs.actualDateEnd || fs.actualDateStart || t.date || (t.created_at || "").slice(0, 10);
    out.push({
      key: `${t.id}-${sf.id}`,
      ticket: t,
      acres: parseFloat(sf.acres || field.acres || 0) || 0,
      date,
      time: fs.actualTimeEnd || fs.actualTimeStart || t.timeStart || "",
      sprayed,
    });
  }
  return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

const fmtDate = (d) => {
  if (!d) return "—";
  const dt = new Date(`${d}T12:00:00`);
  return isNaN(dt) ? d : dt.toLocaleDateString(undefined, { month: "long", day: "2-digit" });
};
const fmtTime = (t) => {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  if (isNaN(h)) return t;
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

export default function FieldHistoryMap({ fields, tickets, theme, isMobile, onOpenTicket, bottomInset = 0, topSlot = null }) {
  const containerRef = useRef(null);
  const mapRef       = useRef(null);
  const layersRef    = useRef({});
  const [pickedId, setPickedId] = useState(null);
  const [season, setSeason]     = useState("All");
  const [openKey, setOpenKey]   = useState(null);
  const [query, setQuery]       = useState("");
  const [tall, setTall]         = useState(false);  // phone: sheet pulled up over most of the map
  const rowRefs = useRef({});

  const mapped = useMemo(() => fields.filter(f => f.boundary_geojson), [fields]);
  // One outline per boundary; fields that share one are picked from the sheet.
  const groups = useMemo(() => boundaryGroups(mapped), [mapped]);
  const withHistory = useMemo(() => {
    const ids = new Set();
    for (const t of tickets) for (const f of (t.selectedFields || [])) ids.add(f.id);
    return ids;
  }, [tickets]);

  const picked = fields.find(f => f.id === pickedId) || null;
  const sharing = picked ? (groups.find(g => g.fields.some(f => f.id === picked.id))?.fields || []) : [];
  const apps = useMemo(() => picked ? applicationsFor(picked, tickets) : [], [picked, tickets]);
  const seasons = useMemo(() => [...new Set(apps.map(a => String(a.date).slice(0, 4)).filter(Boolean))], [apps]);
  const shown = season === "All" ? apps : apps.filter(a => String(a.date).startsWith(season));
  const grouped = useMemo(() => {
    const g = [];
    for (const a of shown) {
      const y = String(a.date).slice(0, 4) || "Undated";
      let grp = g.find(x => x.year === y);
      if (!grp) g.push(grp = { year: y, items: [] });
      grp.items.push(a);
    }
    return g;
  }, [shown]);

  const sheetH = tall ? "calc(100% - 72px)" : "62%";
  const pick = (id) => { setPickedId(id); setOpenKey(null); setSeason("All"); setTall(false); };
  const toggleRow = (key) => {
    const next = openKey === key ? null : key;
    setOpenKey(next);
    if (next) setTimeout(() => rowRefs.current[next]?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 30);
  };

  useEffect(() => {
    const map = L.map(containerRef.current, { zoomControl: !isMobile, preferCanvas: true, attributionControl: true });
    L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { attribution: "Tiles © Esri", maxZoom: 19 }
    ).addTo(map);
    mapRef.current = map;
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => map.invalidateSize()) : null;
    ro?.observe(containerRef.current);
    return () => { ro?.disconnect(); map.remove(); mapRef.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const fieldKey = mapped.map(f => f.id).join(",");
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    new Set(Object.values(layersRef.current)).forEach(l => l.remove());
    layersRef.current = {};
    const bounds = [];
    for (const { key, fields: group } of groups) {
      let gj; try { gj = JSON.parse(key); } catch { continue; }
      const dash = group.length > 1 ? { dashArray: "7 5" } : {};
      const layer = L.geoJSON(gj, { style: { ...(group.some(f => withHistory.has(f.id)) ? HAS_STYLE : FIELD_STYLE), ...dash } });
      // No standing labels: with a whole farm on screen they pile into an unreadable mat.
      // Desktop gets the name on hover; on a phone the sheet names the field you tap.
      if (!isMobile) layer.bindTooltip(outlineTooltip(group, { acres: false }), { sticky: true, className: "bl-field-label", opacity: 1 });
      // A shared outline opens its first field; the sheet switches between them.
      layer.on("click", () => pick(group[0].id));
      layer.addTo(map);
      group.forEach(f => { layersRef.current[f.id] = layer; });
      try { bounds.push(layer.getBounds()); } catch { /* no-op */ }
    }
    if (bounds.length) {
      map.invalidateSize();
      map.fitBounds(bounds.reduce((a, b) => a.extend(b), L.latLngBounds(bounds[0])), { padding: [30, 30] });
    }
  }, [fieldKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    for (const { fields: group } of groups) {
      const layer = layersRef.current[group[0].id];
      if (!layer) continue;
      const dash = { dashArray: group.length > 1 ? "7 5" : null };
      layer.setStyle({ ...(group.some(f => f.id === pickedId) ? PICK_STYLE : group.some(f => withHistory.has(f.id)) ? HAS_STYLE : FIELD_STYLE), ...dash });
    }
    // Tapping a field leaves the map exactly where it is: highlight only, no zoom.
  }, [pickedId]); // eslint-disable-line react-hooks/exhaustive-deps

  // A field picked from search may be off screen: slide it into the open part of
  // the map at the current zoom (never zoom in).
  const panToField = (id) => {
    const layer = layersRef.current[id];
    const map = mapRef.current;
    if (!layer || !map) return;
    try {
      const size = map.getSize();
      const target = L.point(isMobile ? size.x / 2 : (size.x - 440) / 2, isMobile ? size.y * 0.38 / 2 + 30 : size.y / 2);
      const shift = map.latLngToContainerPoint(layer.getBounds().getCenter()).subtract(target);
      map.panBy(shift, { duration: 0.5 });
    } catch { /* no-op */ }
  };

  const matches = query.trim()
    ? fields.filter(f => f.name.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 6)
    : [];

  const chip = (label, active, onClick) => (
    <button key={label} onClick={onClick} style={{
      flexShrink: 0, padding: "6px 14px", borderRadius: 999, cursor: "pointer", fontFamily: "inherit",
      fontSize: 13.5, fontWeight: 600, border: `1.5px solid ${active ? theme.green : theme.inputLine}`,
      background: active ? theme.green : theme.card, color: active ? "#fff" : theme.onGreen,
    }}>{label}</button>
  );

  const sheet = picked && (
    <div style={{
      position: "absolute", zIndex: 1100, background: theme.card, display: "flex", flexDirection: "column",
      boxShadow: "0 -10px 34px rgba(0,0,0,0.28)",
      ...(isMobile
        ? { left: 0, right: 0, bottom: 0, height: sheetH, borderRadius: "24px 24px 0 0" }
        : { top: 14, right: 14, bottom: 14, width: 420, borderRadius: 18 }),
    }}>
      {isMobile && (
        <button onClick={() => setTall(v => !v)} aria-label={tall ? "Show more map" : "Show more history"}
          style={{ alignSelf: "stretch", background: "none", border: "none", padding: "9px 0 2px", cursor: "pointer" }}>
          <div style={{ width: 40, height: 4, borderRadius: 999, background: theme.dash, margin: "0 auto" }} />
        </button>
      )}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", padding: isMobile ? "6px 18px 2px" : "16px 18px 4px" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: isMobile ? 20 : 22, fontWeight: 800, color: theme.ink, lineHeight: 1.2 }}>{picked.name}</div>
          <div style={{ fontSize: 13.5, color: theme.mut, marginTop: 2 }}>
            {(parseFloat(picked.acres) || 0).toFixed(1)} ac{picked.crop ? ` · ${picked.crop}` : ""} · {apps.length} application{apps.length !== 1 ? "s" : ""}
          </div>
          {sharing.length > 1 && (
            <div style={{ marginTop: 8 }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: theme.mut, marginBottom: 5 }}>Shared boundary · {sharing.length} fields</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {sharing.map(f => chip(`${f.name}${f.crop ? ` · ${f.crop}` : ""}`, f.id === picked.id, () => pick(f.id)))}
              </div>
            </div>
          )}
        </div>
        <button onClick={() => setPickedId(null)} aria-label="Close" style={{
          flexShrink: 0, width: 38, height: 38, borderRadius: "50%", border: `1px solid ${theme.line}`,
          background: theme.card, color: theme.ink2, fontSize: 22, lineHeight: 1, cursor: "pointer",
          boxShadow: "0 1px 4px rgba(0,0,0,0.12)",
        }}>×</button>
      </div>

      {seasons.length > 0 && (
        <div style={{ display: "flex", gap: 8, overflowX: "auto", padding: "8px 18px 10px", borderBottom: `1px solid ${theme.divider}` }}>
          {chip("All", season === "All", () => setSeason("All"))}
          {seasons.map(y => chip(`${y} Season`, season === y, () => setSeason(y)))}
        </div>
      )}

      <div style={{ flex: 1, overflowY: "auto", paddingBottom: isMobile ? bottomInset + 12 : 12 }}>
        {!apps.length && (
          <div style={{ padding: "26px 18px", color: theme.mut, fontSize: 14, lineHeight: 1.5 }}>
            No tickets have included this field yet.
          </div>
        )}
        {grouped.map(g => (
          <div key={g.year}>
            <div style={{ padding: "12px 18px 6px", fontSize: 18, fontWeight: 800, color: theme.ink, borderBottom: `1px solid ${theme.divider}` }}>
              {g.year} Season
            </div>
            {g.items.map(a => {
              const t = a.ticket;
              const open = openKey === a.key;
              const names = (t.chemicals || []).map(c => c.name).filter(Boolean);
              const title = names.length ? names.slice(0, 2).join(" + ") + (names.length > 2 ? ` +${names.length - 2}` : "") : "No products";
              return (
                <div key={a.key} ref={el => { rowRefs.current[a.key] = el; }} style={{ borderBottom: `1px solid ${theme.divider}` }}>
                  <button onClick={() => toggleRow(a.key)} style={{
                    width: "100%", display: "flex", alignItems: "center", gap: 14, padding: "13px 18px",
                    background: open ? theme.fill : "transparent", border: "none", cursor: "pointer", textAlign: "left", fontFamily: "inherit",
                  }}>
                    <div style={{
                      flexShrink: 0, width: 26, height: 34, borderRadius: 4, transform: "skewX(-6deg)",
                      background: a.sprayed ? "#d7ecfb" : "transparent",
                      border: `2px ${a.sprayed ? "solid" : "dashed"} ${a.sprayed ? "#5aaee8" : theme.dash}`,
                    }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 16.5, fontWeight: 700, color: theme.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        Application: {title}
                      </div>
                      <div style={{ fontSize: 14, color: theme.mut, marginTop: 2 }}>
                        {fmtDate(a.date)}{a.time ? ` | ${fmtTime(a.time)}` : ""}
                      </div>
                      <div style={{ fontSize: 14, color: theme.mut, marginTop: 1, display: "flex", gap: 8, alignItems: "center" }}>
                        <span>{a.acres.toFixed(1)} ac</span>
                        <span>· Ticket #{t.ticketNumber || "—"}</span>
                        {!a.sprayed && <span style={{ fontSize: 11, fontWeight: 800, color: theme.amber, background: theme.tintAmber, padding: "1px 7px", borderRadius: 999 }}>NOT SPRAYED</span>}
                      </div>
                    </div>
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={theme.ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
                      style={{ flexShrink: 0, transform: open ? "rotate(180deg)" : "none", transition: "transform .15s" }}><path d="M6 9l6 6 6-6" /></svg>
                  </button>

                  {open && (
                    <div style={{ padding: "2px 18px 16px 58px", background: theme.fill }}>
                      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto auto", columnGap: 14, rowGap: 0, alignItems: "baseline" }}>
                        {["PRODUCT", "RATE", "TOTAL"].map((h, i) => (
                          <div key={h} style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.08em", color: theme.mut, padding: "8px 0 4px", textAlign: i ? "right" : "left" }}>{h}</div>
                        ))}
                        {(t.chemicals || []).map((c, i) => {
                          const rate = parseFloat(c.ratePerAcre);
                          const line = { padding: "7px 0", borderTop: `1px solid ${theme.divider}` };
                          return [
                            <div key={`n${i}`} style={{ ...line, fontSize: 14, fontWeight: 600, color: theme.ink, minWidth: 0 }}>
                              {c.name}{c.epa && c.epa !== "NA" ? <div style={{ fontSize: 11.5, fontWeight: 500, color: theme.mut }}>EPA {c.epa}</div> : null}
                            </div>,
                            <div key={`r${i}`} style={{ ...line, textAlign: "right", whiteSpace: "nowrap" }}>
                              <span style={{ fontFamily: mono, fontSize: 14, fontWeight: 700, color: theme.ink }}>{isNaN(rate) ? "—" : rate.toFixed(2)}</span>
                              <span style={{ fontSize: 11.5, color: theme.mut, marginLeft: 3 }}>{c.unit}/ac</span>
                            </div>,
                            <div key={`t${i}`} style={{ ...line, textAlign: "right", whiteSpace: "nowrap", fontFamily: mono, fontSize: 13, color: theme.ink2 }}>
                              {isNaN(rate) ? "—" : `${(rate * a.acres).toFixed(1)} ${c.unit}`}
                            </div>,
                          ];
                        })}
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", marginTop: 10, fontSize: 12.5, color: theme.ink2 }}>
                        {t.galPerAcre && <span>Carrier <b>{t.galPerAcre} gal/ac</b></span>}
                        {t.crop && <span>Crop <b>{t.crop}</b></span>}
                        {t.targetPest?.length > 0 && <span>Target <b>{t.targetPest.join(", ")}</b></span>}
                        {(t.licensedApplicant || t.nonLicensedApplicant) && <span>Applicator <b>{t.licensedApplicant || t.nonLicensedApplicant}</b></span>}
                      </div>
                      {onOpenTicket && (
                        <button onClick={() => onOpenTicket(t)} style={{
                          marginTop: 12, padding: "8px 14px", borderRadius: 10, border: `1.5px solid ${theme.inputLine}`,
                          background: theme.card, color: theme.onGreen, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                        }}>Open ticket #{t.ticketNumber || ""} →</button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div style={{ position: "relative", isolation: "isolate", height: "100%", width: "100%", overflow: "hidden" }}>
      <div ref={containerRef} style={{ position: "absolute", inset: 0 }} />
      <style>{`.bl-field-label{background:rgba(0,0,0,.55);border:none;box-shadow:none;color:#fff;font-weight:700;font-size:11px;padding:2px 6px;border-radius:5px}.bl-field-label:before{display:none}`}</style>

      {/* Find a field */}
      <div style={{ position: "absolute", top: 12, left: isMobile ? 12 : 58, right: isMobile ? 12 : (picked ? 450 : 12), maxWidth: 420, zIndex: 1050 }}>
        {topSlot && <div style={{ marginBottom: 8 }}>{topSlot}</div>}
        <div style={{ display: "flex", alignItems: "center", gap: 8, background: theme.card, borderRadius: 14, padding: "0 12px",
          boxShadow: "0 2px 10px rgba(0,0,0,0.25)" }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={theme.mut} strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a field"
            style={{ flex: 1, border: "none", outline: "none", background: "transparent", padding: "12px 0", fontSize: 16, color: theme.ink, fontFamily: "inherit" }} />
        </div>
        {matches.length > 0 && (
          <div style={{ marginTop: 6, background: theme.card, borderRadius: 12, overflow: "hidden", boxShadow: "0 4px 16px rgba(0,0,0,0.25)" }}>
            {matches.map(f => (
              <div key={f.id} onClick={() => { pick(f.id); setQuery(""); panToField(f.id); }}
                style={{ padding: "11px 14px", borderBottom: `1px solid ${theme.divider}`, cursor: "pointer", fontSize: 15, color: theme.ink, display: "flex", justifyContent: "space-between" }}>
                <span style={{ fontWeight: 600 }}>{f.name}</span>
                <span style={{ color: theme.mut, fontSize: 13 }}>{(parseFloat(f.acres) || 0).toFixed(1)} ac</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {!picked && (
        <div style={{ position: "absolute", left: "50%", transform: "translateX(-50%)", bottom: (isMobile ? bottomInset : 0) + 18, zIndex: 1050,
          background: "rgba(20,24,22,0.82)", color: "#fff", fontSize: 14, fontWeight: 600, padding: "10px 16px", borderRadius: 999, whiteSpace: "nowrap" }}>
          Tap a field to see what's been sprayed on it
        </div>
      )}

      {sheet}
    </div>
  );
}
