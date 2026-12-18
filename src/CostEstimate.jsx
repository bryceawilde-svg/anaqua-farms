import { useEffect, useRef, useState } from "react";
import { AC_TO_HA } from "./utils/units";

const POP_W = 268;
const money = (n) => "$" + n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// A small "$" chip that opens a cost estimate for a tank mix. `lines` are
// { name, costPerAcre } with costPerAcre null for products that have no library
// price, at the rate on the ticket. Costs are per acre underneath; metric only
// changes the label.
//
// Spot spray (`spotLessPct` set, the ticket's "% less than broadcast"): a tank is
// mixed with rate x acres-per-load at the reduced gal/ac, so at the ticket's own
// coverage (100 - spotLessPct) a field acre costs the full rate x price. How much
// of the field actually gets sprayed depends on weed pressure, so per acre and
// total scale by sprayed% / (100 - spotLessPct), from a "% of field sprayed" the
// user can change here. It starts at the ticket's estimate and is never saved.
// Per load stays the cost of what the ticket puts in a tank.
export default function CostButton({ theme, lines, acresPerLoad, totalAcres, isMetric, spotLessPct }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const spot = spotLessPct > 0 && spotLessPct < 100;
  // null until the user types, so clearing the box leaves it empty instead of
  // snapping back to the ticket's estimate.
  const [sprayedPct, setSprayedPct] = useState(null);
  const ref = useRef(null);

  // Fixed to the window so a card's overflow can't clip it; follows the chip on
  // scroll and stays on screen.
  const place = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, document.documentElement.clientWidth - POP_W - 8)) });
  };

  useEffect(() => {
    if (!open) return;
    // Close on a tap outside, not on the start of a touch: a drag to scroll
    // moves the finger (or is cancelled by the browser) and leaves it open.
    let down = null;
    const start = (e) => { down = ref.current && !ref.current.contains(e.target) ? { x: e.clientX, y: e.clientY } : null; };
    const end = (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 10) setOpen(false);
      down = null;
    };
    const cancel = () => { down = null; };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", start);
    document.addEventListener("pointerup", end);
    document.addEventListener("pointercancel", cancel);
    document.addEventListener("keydown", esc);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("pointerdown", start); document.removeEventListener("pointerup", end);
      document.removeEventListener("pointercancel", cancel); document.removeEventListener("keydown", esc);
      window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  if (!lines.length) return null;

  const priced   = lines.filter(l => l.costPerAcre != null);
  const missing  = lines.length - priced.length;
  const pctNum   = sprayedPct == null ? 100 - spotLessPct : parseFloat(sprayedPct);
  const coverage = spot ? (pctNum >= 0 && pctNum <= 100 ? pctNum / (100 - spotLessPct) : null) : 1;
  const mixPerAcre = priced.reduce((s, l) => s + l.costPerAcre, 0);
  const perAcre  = coverage == null ? null : mixPerAcre * coverage;
  const perArea  = (v) => isMetric ? v / AC_TO_HA : v;
  const areaUnit = isMetric ? "ha" : "ac";
  const perLoad  = acresPerLoad > 0 ? mixPerAcre * acresPerLoad : null;
  const total    = totalAcres > 0 && perAcre != null ? perAcre * totalAcres : null;

  const mono = { fontFamily: "'Space Grotesk',monospace", fontWeight: 700, color: theme.ink };
  const stat = (label, value) => (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: theme.mut }}>{label}</div>
      <div style={{ ...mono, fontSize: 16 }}>{value == null ? "—" : money(value)}</div>
    </div>
  );

  return (
    <span ref={ref} style={{ position: "relative", display: "inline-flex", verticalAlign: "middle" }}>
      <button type="button" onClick={() => { place(); setOpen(o => !o); }} aria-expanded={open} aria-label="Cost estimate" title="Cost estimate"
        style={{ width: 22, height: 22, borderRadius: "50%", border: "none", cursor: "pointer", padding: 0,
          background: open ? theme.green : theme.fill, color: open ? "#fff" : theme.ink2,
          fontSize: 12, fontWeight: 800, lineHeight: "22px", fontFamily: "inherit" }}>$</button>
      {open && (
        <div role="dialog" aria-label="Cost estimate"
          style={{ position: "fixed", top: pos?.top ?? 0, left: pos?.left ?? 0, zIndex: 300, width: POP_W, boxSizing: "border-box", maxWidth: "calc(100vw - 16px)",
            background: theme.card, border: `1px solid ${theme.line}`, borderRadius: 12,
            boxShadow: "0 12px 30px -10px rgba(20,40,26,0.35)", padding: "11px 13px", textAlign: "left",
            letterSpacing: "normal", textTransform: "none", fontWeight: 400 }}>
          {priced.length === 0 ? (
            <div style={{ fontSize: 12.5, color: theme.ink2, lineHeight: 1.45 }}>
              No prices yet. Add a price to each product in the Library to see a cost estimate here.
            </div>
          ) : (
            <>
              {spot && (
                <label style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 9, fontSize: 12, color: theme.ink2 }}>
                  Spot spray:
                  {/* 16px font: iOS zooms the page into any smaller input on focus. */}
                  <input type="text" inputMode="decimal" enterKeyHint="done" maxLength={5}
                    value={sprayedPct == null ? String(+(100 - spotLessPct).toFixed(1)) : sprayedPct}
                    onChange={e => setSprayedPct(e.target.value.replace(/[^0-9.]/g, ""))}
                    onFocus={e => e.target.select()}
                    onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                    style={{ width: 58, padding: "3px 6px", fontSize: 16, borderRadius: 7, border: `1.5px solid ${theme.line}`,
                      background: theme.card, color: theme.ink, fontFamily: "'Space Grotesk',monospace", fontWeight: 700 }} />
                  % of field sprayed
                </label>
              )}
              <div style={{ display: "flex", gap: 10, marginBottom: 9 }}>
                {stat(`Per ${areaUnit}`, perAcre == null ? null : perArea(perAcre))}
                {stat("Per load", perLoad)}
                {stat("Total", total)}
              </div>
              {lines.map((l, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "4px 0", borderTop: `1px solid ${theme.divider}`, fontSize: 12 }}>
                  <span style={{ color: theme.ink2, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.name}</span>
                  {l.costPerAcre == null
                    ? <span style={{ color: theme.amber, fontWeight: 600, flexShrink: 0 }}>no price</span>
                    : <span style={{ ...mono, fontSize: 12, flexShrink: 0 }}>{coverage == null ? "—" : `${money(perArea(l.costPerAcre * coverage))}/${areaUnit}`}</span>}
                </div>
              ))}
              <div style={{ fontSize: 10.5, color: theme.mut, marginTop: 6, lineHeight: 1.4 }}>
                Estimate from library prices{spot ? ", per field acre at the % sprayed" : ""}{missing ? `; ${missing} product${missing > 1 ? "s" : ""} not counted` : ""}.
              </div>
            </>
          )}
        </div>
      )}
    </span>
  );
}
