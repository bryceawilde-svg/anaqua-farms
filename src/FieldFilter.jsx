import { useState } from "react";
import { EMPTY_FIELD_FILTERS, SEASONS, WINDOWS, PLANNED, NOT_SPRAYED, countFieldFilters, isResidual } from "./fieldFilters";

// One Filter button for the ticket field picker; the panel it opens holds every filter.

// prevCrop / prevYear: crop years, so last year's Cotton can be picked for stalk or volunteer sprays.
export default function FieldFilter({ value, onChange, fields, tickets, matchCount, onShow, theme, isMobile, prevCrop, prevYear }) {
  const [open, setOpen] = useState(false);
  const active = countFieldFilters(value);

  const crops = [...new Set(fields.map(f => f.crop).filter(Boolean))].sort();
  const farms = [...new Set(fields.map(f => f.farm).filter(Boolean))].sort();
  const prevCrops = prevCrop ? [...new Set(fields.map(f => prevCrop(f.id)).filter(Boolean))].sort() : [];
  // Products from ticket history, most used first
  // Residual (pre-emerge) herbicides first, then most used
  const useCount = {};
  const residual = {};
  tickets.forEach(t => (t.chemicals || []).forEach(c => {
    if (!c.name) return;
    useCount[c.name] = (useCount[c.name] || 0) + 1;
    if (isResidual(c)) residual[c.name] = true;
  }));
  const products = Object.keys(useCount).sort((a, b) =>
    (!!residual[b] - !!residual[a]) || useCount[b] - useCount[a] || a.localeCompare(b));
  const [allProducts, setAllProducts] = useState(false);
  const shownProducts = allProducts ? products : products.slice(0, 12);

  const toggle = (key, item) => onChange({
    ...value,
    [key]: (value[key] || []).includes(item) ? value[key].filter(x => x !== item) : [...(value[key] || []), item],
  });

  const chip = (on, label, onClick, key) => (
    <button key={key ?? label} type="button" onClick={onClick}
      style={{
        padding: isMobile ? "8px 12px" : "6px 11px", borderRadius: 999, fontSize: 12.5, fontWeight: 700,
        cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
        border: `1.5px solid ${on ? theme.green : theme.line}`,
        background: on ? theme.tintGreen : theme.card, color: on ? theme.onGreen : theme.ink2,
      }}
    >{on ? "✓ " : ""}{label}</button>
  );
  const group = (title, children) => (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase", color: theme.mut, marginBottom: 6 }}>{title}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{children}</div>
    </div>
  );

  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <button type="button" onClick={() => setOpen(o => !o)}
          style={{
            display: "flex", alignItems: "center", gap: 6, padding: isMobile ? "8px 13px" : "6px 12px",
            borderRadius: 10, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
            border: `1.5px solid ${active ? theme.green : theme.line}`,
            background: active ? theme.tintGreen : theme.card, color: active ? theme.onGreen : theme.ink2,
          }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 5h18l-7 8.5V19l-4 2v-7.5z" />
          </svg>
          Filter
          {active > 0 && (
            <span style={{ background: theme.green, color: "#fff", borderRadius: 999, minWidth: 18, height: 18, fontSize: 11, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "0 5px" }}>{active}</span>
          )}
          <span style={{ fontSize: 10, opacity: 0.7 }}>{open ? "▲" : "▼"}</span>
        </button>
        {active > 0 && (
          <>
            <span style={{ fontSize: 12, color: theme.mut }}>{matchCount} field{matchCount !== 1 ? "s" : ""}</span>
            <button type="button" onClick={() => onChange(EMPTY_FIELD_FILTERS)}
              style={{ marginLeft: "auto", background: "none", border: "none", color: theme.mut, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", padding: 4 }}
            >Clear</button>
          </>
        )}
      </div>

      {open && (
        <div style={{ marginTop: 8, border: `1px solid ${theme.line}`, borderRadius: 12, padding: "12px 12px 10px", background: theme.fill }}>
          {farms.length > 1 && group("Farm", farms.map(c => chip((value.farms || []).includes(c), c, () => toggle("farms", c), `farm-${c}`)))}
          {crops.length > 0 && group("Crop (field library)", crops.map(c => chip(value.crops.includes(c), c, () => toggle("crops", c))))}
          {prevCrops.length > 0 && group(`Previous crop (${prevYear})`, prevCrops.map(c => chip((value.prevCrops || []).includes(c), c, () => toggle("prevCrops", c), `prev-${c}`)))}
          {group("Season", SEASONS.map(s => chip(value.seasons.includes(s.key), s.label, () => toggle("seasons", s.key), s.key)))}
          {group("Not sprayed in the last", <>
            {NOT_SPRAYED.map(d => chip(String(value.notSprayedDays) === String(d), d % 7 === 0 && d < 30 ? `${d / 7} week${d > 7 ? "s" : ""}` : `${d} days`,
              () => onChange({ ...value, notSprayedDays: String(value.notSprayedDays) === String(d) ? "" : String(d) }), d))}
            <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12.5, color: theme.ink2, fontWeight: 700 }}>
              <input type="number" inputMode="numeric" min="1" placeholder="#"
                value={NOT_SPRAYED.map(String).includes(String(value.notSprayedDays)) ? "" : value.notSprayedDays}
                onChange={e => onChange({ ...value, notSprayedDays: e.target.value.replace(/\D/g, "") })}
                style={{ width: 52, padding: isMobile ? "7px 8px" : "5px 8px", borderRadius: 999, border: `1.5px solid ${theme.line}`, background: theme.card, color: theme.ink,
                  fontSize: isMobile ? 16 : 12.5, fontFamily: "inherit", textAlign: "center", outline: "none" }} />
              days
            </label>
          </>)}
          {group("Planned", PLANNED.map(p => chip(value.planned === p.key, p.label, () => onChange({ ...value, planned: value.planned === p.key ? "" : p.key }), p.key)))}
          {products.length > 0 && group("Sprayed with", <>
            {chip(value.residual === "yes", "Any residual / pre-emerge", () => onChange({ ...value, residual: value.residual === "yes" ? "" : "yes" }), "__residual")}
            {chip(value.residual === "no", "No residual", () => onChange({ ...value, residual: value.residual === "no" ? "" : "no" }), "__noresidual")}
            {shownProducts.map(p => chip(value.products.includes(p), residual[p] ? <>{p}<span style={{ fontWeight: 500, opacity: 0.7 }}> · residual</span></> : p, () => toggle("products", p), p))}
            {products.length > 12 && (
              <button type="button" onClick={() => setAllProducts(a => !a)}
                style={{ background: "none", border: "none", color: theme.onGreen, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", padding: "6px 4px" }}
              >{allProducts ? "Fewer" : `All ${products.length}…`}</button>
            )}
          </>)}
          {(value.products.length > 0 || value.residual) && group("Within", WINDOWS.map(w => chip(value.productWindow === w.key, w.label, () => onChange({ ...value, productWindow: w.key }), w.key)))}

          <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
            {active > 0 && (
              <button type="button" onClick={() => onChange(EMPTY_FIELD_FILTERS)}
                style={{ flex: "0 0 auto", padding: "10px 14px", borderRadius: 10, border: `1px solid ${theme.line}`, background: theme.card, color: theme.ink2, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}
              >Clear</button>
            )}
            <button type="button" onClick={() => { setOpen(false); onShow?.(); }}
              style={{ flex: 1, padding: "10px 14px", borderRadius: 10, border: "none", background: theme.green, color: "#fff", fontSize: 13.5, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}
            >Show {matchCount} field{matchCount !== 1 ? "s" : ""}</button>
          </div>
        </div>
      )}
    </div>
  );
}
