import { useState } from "react";
import { HAZARD_KINDS, NEIGHBOR_TRAITS, avoidWinds, hazardLabel, isInside, traitsLabel } from "./utils/drift";
import { addHazards, removeHazard } from "./utils/driftStore";

// Drift risks beside a field (houses, a sensitive crop, water…): which side, what it is,
// and the winds that would carry spray onto it. Shared by the scouting form and the
// Fields tab so both work the same way.
//   <DriftList>    — the field's saved risks, with × to remove
//   <DriftCompass> — tap the side(s) and what it is (controlled)
//   <DriftKind>    — just what it is, for a pin on the drift map
//   <DriftEditor>  — list + compass + its own Save, for the Fields tab

export function DriftList({ hazards, theme, onRemove }) {
  if (!hazards.length) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
      {hazards.map(h => (
        <div key={h.id} style={{ display: "flex", alignItems: "center", gap: 8, background: theme.tintAmber || theme.fill, borderRadius: 10, padding: "7px 10px", fontSize: 13 }}>
          <span style={{ flex: 1, color: theme.ink }}>
            <b>{hazardLabel(h)}</b>
            <span style={{ color: theme.ink2 }}> · no {avoidWinds([h]).join("/")} wind</span>
            {h.note && <span style={{ color: theme.mut }}> · {h.note}</span>}
          </span>
          {onRemove && (
            <button type="button" onClick={() => onRemove(h)} aria-label={`Remove ${hazardLabel(h)}`}
              style={{ background: "none", border: "none", color: theme.mut, fontSize: 18, lineHeight: 1, cursor: "pointer", padding: 2 }}>×</button>
          )}
        </div>
      ))}
    </div>
  );
}

// What the risk is, and a sensitive crop's traits.
export function DriftKind({ kind, onKind, traits = [], onTraits, theme }) {
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
        {HAZARD_KINDS.map(k => {
          const on = kind === k.key;
          return (
            <button key={k.key} type="button" onClick={() => onKind(k.key)}
              style={{ padding: "8px 12px", borderRadius: 999, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                border: `1.5px solid ${on ? theme.green : theme.line}`, background: on ? theme.tintGreen : theme.card, color: on ? theme.onGreen : theme.ink2 }}>{k.label}</button>
          );
        })}
      </div>
      {kind === "crop" && onTraits && (
        <div style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 12.5, color: theme.ink2, marginBottom: 6 }}>Neighbor's crop is <span style={{ color: theme.mut }}>(tap all that might be)</span></div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {NEIGHBOR_TRAITS.map(t => {
              const on = traits.includes(t.key);
              return (
                <button key={t.key} type="button" onClick={() => onTraits(on ? traits.filter(x => x !== t.key) : [...traits, t.key])}
                  style={{ padding: "7px 11px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                    border: `1.5px solid ${on ? theme.blue : theme.line}`, background: on ? theme.tintBlue : theme.card, color: on ? theme.blue : theme.ink2 }}>{t.label}</button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

export function DriftCompass({ sides, onSides, kind, onKind, traits = [], onTraits, theme }) {
  const any = sides.length > 0;
  return (
    <div>
      <div style={{ fontSize: 12.5, color: theme.ink2, marginBottom: 8 }}>Which side of the field is it on?</div>
      {/* The field in the middle; tap the sides it's on */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, maxWidth: 240, margin: "0 auto 12px" }}>
        {["NW", "N", "NE", "W", null, "E", "SW", "S", "SE"].map((d, i) => d ? (
          <button key={d} type="button" onClick={() => onSides(sides.includes(d) ? sides.filter(x => x !== d) : [...sides, d])}
            style={{ padding: "11px 0", borderRadius: 10, fontSize: 14, fontWeight: 800, cursor: "pointer", fontFamily: "inherit",
              border: `2px solid ${sides.includes(d) ? theme.amber || theme.green : "transparent"}`,
              background: sides.includes(d) ? (theme.tintAmber || theme.tintGreen) : theme.fill,
              color: sides.includes(d) ? (theme.amber || theme.onGreen) : theme.ink2 }}>{d}</button>
        ) : (
          <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 800, color: theme.mut,
            border: `1.5px dashed ${theme.line}`, borderRadius: 10 }}>FIELD</div>
        ))}
      </div>
      <DriftKind kind={kind} onKind={onKind} traits={traits} onTraits={onTraits} theme={theme} />
      <div style={{ fontSize: 13, color: any ? theme.ink : theme.mut, fontWeight: any ? 700 : 500 }}>
        {any
          ? <>Don't spray with a <span style={{ color: theme.amber || theme.ink }}>{avoidWinds(sides.map(direction => ({ direction }))).join(", ")}</span> wind</>
          : "Tap a side to see which winds to avoid."}
      </div>
    </div>
  );
}

// The Fields tab: a field's risks, and adding more with one Save.
export function DriftEditor({ field, orgId, hazards, onHazardsChange, theme, showToast, canRemove = true, onDone }) {
  const mine = hazards.filter(h => h.field_id === field.id);
  const [sides, setSides] = useState([]);
  const [kind, setKind]   = useState("houses");
  const [traits, setTraits] = useState([]);
  const [note, setNote]   = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!sides.length || saving) return;
    setSaving(true);
    const err = await addHazards({ orgId, fieldId: field.id, sides, kind, traits, note: note.trim() }, hazards, onHazardsChange);
    setSaving(false);
    if (err) { showToast?.(err); return; }
    showToast?.(`Drift risk saved on ${field.name}`, "success");
    setSides([]); setNote(""); setTraits([]);
  };

  return (
    <div style={{ background: theme.card, border: `1px solid ${theme.line}`, borderRadius: 12, padding: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <div style={{ fontSize: 13.5, fontWeight: 800, color: theme.ink }}>Drift risks · {field.name}</div>
        {onDone && <button type="button" onClick={onDone} style={{ background: theme.fill, border: "none", borderRadius: 8, padding: "5px 11px", color: theme.ink2, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Done</button>}
      </div>
      {mine.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <DriftList hazards={mine} theme={theme} onRemove={canRemove ? (h) => removeHazard(h, hazards, onHazardsChange, showToast) : null} />
        </div>
      )}
      <DriftCompass sides={sides} onSides={setSides} kind={kind} onKind={setKind} traits={traits} onTraits={setTraits} theme={theme} />
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="Note (optional) — e.g. neighbor's cotton, school"
        style={{ width: "100%", boxSizing: "border-box", marginTop: 10, padding: "9px 11px", borderRadius: 10, border: `1.5px solid ${theme.inputLine || theme.line}`,
          background: theme.input || theme.fill, color: theme.ink, fontSize: 16, fontFamily: "inherit", outline: "none" }} />
      <button type="button" onClick={save} disabled={!sides.length || saving}
        style={{ width: "100%", marginTop: 10, padding: 12, borderRadius: 11, border: "none", fontSize: 14, fontWeight: 800, fontFamily: "inherit",
          cursor: sides.length && !saving ? "pointer" : "default",
          background: sides.length ? theme.header || theme.green : theme.fill, color: sides.length ? "#fff" : theme.mut }}>
        {saving ? "Saving…" : "Save drift risk"}
      </button>
    </div>
  );
}

// A short badge for field lists: "⚠ Houses N, Water E".
export function DriftBadge({ hazards, theme }) {
  if (!hazards.length) return null;
  const short = hazards.map(h => `${HAZARD_KINDS.find(k => k.key === h.kind)?.label || "Risk"}${traitsLabel(h) ? ` (${traitsLabel(h)})` : ""} ${isInside(h) ? "inside" : h.direction}`).join(", ");
  return (
    <span style={{ background: theme.tintAmber, color: theme.amber, borderRadius: 6, padding: "3px 8px", fontSize: 10.5, fontWeight: 800, lineHeight: 1.5 }}>⚠ {short}</span>
  );
}
