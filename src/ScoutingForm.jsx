import { useState } from "react";
import { supabase } from "./supabaseClient";
import { PRESSURES } from "./utils/scouting";
import { AttachmentPicker } from "./Attachments";
import { DriftList, DriftCompass } from "./DriftRisks";
import { addHazards, removeHazard } from "./utils/driftStore";
import { fieldsNear, fmtMiles, currentLocation } from "./utils/nearby";


// "Log scouting": field, pest (from the pest library, or a new one added to it), pressure, note, photos, and
// optionally a drift risk beside the field (which side, what it is). A drift risk alone
// is enough to save; it's kept on the field, not on the observation.
// As a sheet by default; `inline` renders it as a page (the + button's Scouting tab),
// where saving clears the pest, pressure and note but keeps the field, ready for the next.
// Writes straight to Supabase like every other write in the app — there is no offline
// queue, so with no signal it says so and keeps what was typed for a retry.
export default function ScoutingForm({ fields, pests, onAddPest, orgId, theme, isMobile, styles, onClose, onSaved, showToast, inline = false,
  hazards = [], onHazardsChange }) {
  const { inp, sel, labelT } = styles;
  const [fieldId, setFieldId]   = useState(null);
  const [fieldQ, setFieldQ]     = useState("");
  const [near, setNear]         = useState(null);   // null · "loading" · { list } · { error }
  const [pest, setPest]         = useState("");
  const [pressure, setPressure] = useState("");
  const [notes, setNotes]       = useState("");
  const [saving, setSaving]     = useState(false);
  const [newPestOpen, setNewPestOpen] = useState(false);
  const [newPest, setNewPest]         = useState("");
  const [addingPest, setAddingPest]   = useState(false);
  const [attachments, setAttachments] = useState([]);
  const [uploading, setUploading]     = useState(false);
  const [driftOpen, setDriftOpen]     = useState(false);
  const [driftSides, setDriftSides]   = useState([]);       // sides of the field picked
  const [driftKind, setDriftKind]     = useState("houses");
  const [driftTraits, setDriftTraits] = useState([]);       // neighbor crop's herbicide traits

  const field = fields.find(f => f.id === fieldId) || null;
  const q = fieldQ.trim().toLowerCase();
  const fieldMatches = q ? fields.filter(f => (f.name || "").toLowerCase().includes(q)).slice(0, 8) : [];
  // Fields around where you're standing, the one you're in first.
  const findNear = async () => {
    setNear("loading");
    try {
      const { lat, lng } = await currentLocation();
      const list = fieldsNear(lat, lng, fields, 8);
      setNear(list.length ? { list } : { error: "No fields with a map location yet. Add boundaries in Library." });
    } catch (e) { setNear({ error: e.message }); }
  };
  const fieldHazards = field ? hazards.filter(h => h.field_id === field.id) : [];
  const hasObservation = !!pest && !!pressure;
  const hasDrift = driftSides.length > 0;
  // Either a pest with its pressure, or a drift risk on its own (a half-filled pest blocks it).
  const ready = !!field && (hasObservation || (hasDrift && !pest && !pressure)) && !saving && !uploading && !addingPest;

  const addPest = async () => {
    const name = newPest.trim();
    if (!name || addingPest || !onAddPest) return;
    setAddingPest(true);
    const rec = await onAddPest(name);
    setAddingPest(false);
    if (!rec) return;
    setPest(rec.name);
    setNewPest("");
    setNewPestOpen(false);
  };

  const failed = (error) => {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    showToast(offline ? "No signal — not saved. Try again when you have signal." : "Couldn't save: " + error.message);
  };

  const save = async () => {
    if (!ready) return;
    setSaving(true);
    let data = null;
    if (hasObservation) {
      const res = await supabase.from("scouting_observations")
        .insert({ org_id: orgId, field_id: field.id, pest, pressure, notes: notes.trim() || null, attachments })
        .select()
        .single();
      if (res.error) { setSaving(false); failed(res.error); return; }
      data = res.data;
    }
    if (hasDrift) {
      const err = await addHazards({ orgId, fieldId: field.id, sides: driftSides, kind: driftKind, traits: driftTraits,
        note: !hasObservation && notes.trim() ? notes.trim() : null }, hazards, onHazardsChange);
      if (err) { setSaving(false); showToast(err); return; }
    }
    setSaving(false);
    showToast(hasObservation
      ? `Logged ${pest} on ${field.name}${hasDrift ? " + drift risk" : ""}`
      : `Drift risk saved on ${field.name}`, "success");
    if (data) onSaved?.(data);
    if (inline) {
      setPest(""); setPressure(""); setNotes(""); setAttachments([]);
      setDriftSides([]); setDriftTraits([]); setDriftOpen(false);
      return;
    }
    onClose();
  };



  const label = (text) => <label style={{ ...labelT, marginBottom: 6 }}>{text}</label>;

  const sheet = (body) => inline ? (
    <div style={{ ...styles.cardT, padding: isMobile ? "14px 14px 16px" : "20px 22px", maxWidth: 560, width: "100%", boxSizing: "border-box" }}>{body}</div>
  ) : (
    <div style={{ position: "fixed", inset: 0, zIndex: 1200, display: "flex", flexDirection: "column", justifyContent: isMobile ? "flex-end" : "center", alignItems: "center" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(10,20,14,0.45)" }} />
      <div style={{
        position: "relative", width: isMobile ? "100%" : 480, maxHeight: isMobile ? "90vh" : "86vh", overflowY: "auto", boxSizing: "border-box",
        background: theme.canvas, borderRadius: isMobile ? "24px 24px 0 0" : 18, padding: isMobile ? "14px 16px max(22px, env(safe-area-inset-bottom))" : "20px 22px",
        boxShadow: "0 -12px 40px rgba(0,0,0,0.28)",
      }}>
        {isMobile && <div style={{ width: 40, height: 4, borderRadius: 999, background: theme.dash, margin: "0 auto 12px" }} />}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
          <div style={{ fontSize: 19, fontWeight: 800, color: theme.ink }}>Log scouting</div>
          <button onClick={onClose} aria-label="Close" style={{ background: theme.fill, border: "none", width: 34, height: 34, borderRadius: 10, color: theme.ink2, fontSize: 20, lineHeight: 1, cursor: "pointer" }}>×</button>
        </div>
        {body}
      </div>
    </div>
  );

  return sheet(
      <>
        <div style={{ marginBottom: 16 }}>
          {label("Field")}
          {field ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10, background: theme.card, border: `1.5px solid ${theme.green}`, borderRadius: 12, padding: "11px 13px" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: theme.ink }}>{field.name}</div>
                <div style={{ fontSize: 12.5, color: theme.mut }}>{(parseFloat(field.acres) || 0).toFixed(1)} ac{field.crop ? ` · ${field.crop}` : ""}</div>
              </div>
              <button onClick={() => { setFieldId(null); setFieldQ(""); }} style={{ background: theme.fill, border: "none", borderRadius: 9, padding: "7px 12px", color: theme.ink2, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Change</button>
            </div>
          ) : (
            <>
              <div style={{ display: "flex", gap: 8 }}>
                <input value={fieldQ} onChange={e => setFieldQ(e.target.value)} placeholder="Search fields…" style={{ ...inp, fontSize: 16, flex: 1, minWidth: 0 }} />
                <button type="button" onClick={findNear} disabled={near === "loading"}
                  style={{ flexShrink: 0, padding: "0 13px", borderRadius: 11, border: `1.5px solid ${theme.green}`, background: theme.tintGreen, color: theme.onGreen,
                    fontSize: 13.5, fontWeight: 800, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" }}>
                  {near === "loading" ? "Locating…" : "📍 Near me"}
                </button>
              </div>
              {!q && near?.error && <div style={{ fontSize: 13, color: theme.red, marginTop: 6 }}>{near.error}</div>}
              {!q && near?.list && (
                <div style={{ marginTop: 6, background: theme.card, borderRadius: 12, border: `1px solid ${theme.line}`, overflow: "hidden" }}>
                  {near.list.map(({ field: f, miles, inside }) => (
                    <div key={f.id} onClick={() => setFieldId(f.id)} style={{ padding: "12px 13px", borderBottom: `1px solid ${theme.divider}`, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10,
                      background: inside ? theme.tintGreen : theme.card }}>
                      <span style={{ minWidth: 0 }}>
                        <span style={{ fontSize: 15, fontWeight: 700, color: theme.ink }}>{f.name}</span>
                        <span style={{ fontSize: 12.5, color: theme.mut }}> · {(parseFloat(f.acres) || 0).toFixed(1)} ac{f.crop ? ` · ${f.crop}` : ""}</span>
                      </span>
                      <span style={{ fontSize: 13, fontWeight: inside ? 800 : 600, color: inside ? theme.onGreen : theme.mut, whiteSpace: "nowrap" }}>
                        {inside ? "You're in it" : fmtMiles(miles)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {fieldMatches.length > 0 && (
                <div style={{ marginTop: 6, background: theme.card, borderRadius: 12, border: `1px solid ${theme.line}`, overflow: "hidden" }}>
                  {fieldMatches.map(f => (
                    <div key={f.id} onClick={() => setFieldId(f.id)} style={{ padding: "12px 13px", borderBottom: `1px solid ${theme.divider}`, cursor: "pointer", display: "flex", justifyContent: "space-between", gap: 10 }}>
                      <span style={{ fontSize: 15, fontWeight: 600, color: theme.ink }}>{f.name}</span>
                      <span style={{ fontSize: 13, color: theme.mut, whiteSpace: "nowrap" }}>{(parseFloat(f.acres) || 0).toFixed(1)} ac</span>
                    </div>
                  ))}
                </div>
              )}
              {q && fieldMatches.length === 0 && <div style={{ fontSize: 13, color: theme.mut, marginTop: 6 }}>No field matches “{fieldQ.trim()}”.</div>}
            </>
          )}
        </div>

        <div style={{ marginBottom: 16 }}>
          {label("Wind / drift risk")}
          {fieldHazards.length > 0 && (
            <div style={{ marginBottom: 8 }}>
              <DriftList hazards={fieldHazards} theme={theme} onRemove={(h) => removeHazard(h, hazards, onHazardsChange, showToast)} />
            </div>
          )}
          {!driftOpen ? (
            <button type="button" onClick={() => setDriftOpen(true)} disabled={!field}
              style={{ width: "100%", padding: "11px 12px", borderRadius: 11, border: `1.5px dashed ${theme.inputLine}`, background: theme.card,
                color: field ? theme.onGreen : theme.mut, fontSize: 13.5, fontWeight: 700, cursor: field ? "pointer" : "default", fontFamily: "inherit" }}>
              {field ? "+ Which winds to avoid (houses, crops, water…)" : "Pick a field first"}
            </button>
          ) : (
            <div style={{ background: theme.card, border: `1px solid ${theme.line}`, borderRadius: 12, padding: 12 }}>
              <DriftCompass sides={driftSides} onSides={setDriftSides} kind={driftKind} onKind={setDriftKind} traits={driftTraits} onTraits={setDriftTraits} theme={theme} />
              <button type="button" onClick={() => { setDriftOpen(false); setDriftSides([]); }}
                style={{ marginTop: 8, background: "none", border: "none", color: theme.mut, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", padding: 0 }}>Cancel drift risk</button>
            </div>
          )}
        </div>

        <div style={{ marginBottom: 16 }}>
          {label("Pest / weed / disease")}
          {(newPestOpen || !pests.length) && onAddPest ? (
            <>
              <div style={{ display: "flex", gap: 8 }}>
                <input value={newPest} onChange={e => setNewPest(e.target.value)} autoFocus={newPestOpen}
                  onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addPest(); } }}
                  placeholder="New pest, weed or disease…" style={{ ...inp, fontSize: 16, flex: 1, minWidth: 0 }} />
                <button type="button" onClick={addPest} disabled={!newPest.trim() || addingPest} style={{
                  padding: "0 16px", borderRadius: 12, border: "none", fontSize: 14.5, fontWeight: 700, fontFamily: "inherit", whiteSpace: "nowrap",
                  cursor: newPest.trim() && !addingPest ? "pointer" : "default",
                  background: newPest.trim() && !addingPest ? theme.header : theme.fill, color: newPest.trim() && !addingPest ? "#fff" : theme.mut,
                }}>{addingPest ? "Adding…" : "Add"}</button>
              </div>
              {pests.length > 0 && (
                <button type="button" onClick={() => { setNewPestOpen(false); setNewPest(""); }} style={{ background: "none", border: "none", padding: "8px 0 0", color: theme.mut, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                  Back to the pest library
                </button>
              )}
              <div style={{ fontSize: 12.5, color: theme.mut, marginTop: 4 }}>Saved to the pest library for everyone in your farm.</div>
            </>
          ) : pests.length ? (
            <select value={pest} onChange={e => { if (e.target.value === "__new__") { setNewPestOpen(true); return; } setPest(e.target.value); }}
              style={{ ...sel, fontSize: 16, fontFamily: "inherit" }}>
              <option value="">Choose from the pest library…</option>
              {pests.map(p => <option key={p.id} value={p.name}>{p.name}</option>)}
              {onAddPest && <option value="__new__">+ Add a new pest…</option>}
            </select>
          ) : (
            <div style={{ fontSize: 13, color: theme.ink2, background: theme.fill, borderRadius: 10, padding: "10px 12px" }}>
              The pest library is empty. An owner adds pests under Library → Chems.
            </div>
          )}
        </div>

        <div style={{ marginBottom: 16 }}>
          {label("Pressure")}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {PRESSURES.map(p => {
              const on = pressure === p.key;
              return (
                <button key={p.key} type="button" onClick={() => setPressure(p.key)} style={{
                  padding: "12px 8px", borderRadius: 12, cursor: "pointer", fontFamily: "inherit", fontSize: 14.5, fontWeight: 700,
                  border: `2px solid ${on ? theme.green : "transparent"}`, background: on ? theme.tintGreen : theme.card, color: on ? theme.onGreen : theme.ink2,
                }}>{p.label}</button>
              );
            })}
          </div>
        </div>

        <div style={{ marginBottom: 16 }}>
          {label("Photos")}
          <AttachmentPicker value={attachments} onChange={setAttachments} orgId={orgId} kind="scouting"
            theme={theme} isMobile={isMobile} showToast={showToast} onBusyChange={setUploading} />
        </div>

        <div style={{ marginBottom: 18 }}>
          {label("Note")}
          <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} placeholder="Optional — where in the field, counts, stage…"
            style={{ ...inp, fontSize: 16, resize: "vertical", lineHeight: 1.4 }} />
        </div>

        <div style={{ display: "flex", gap: 9 }}>
          <button onClick={onClose} style={{ flex: 1, padding: 14, borderRadius: 13, border: `1.5px solid ${theme.inputLine}`, background: theme.card, color: theme.ink2, fontSize: 15, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Cancel</button>
          <button onClick={save} disabled={!ready} style={{
            flex: 1, padding: 14, borderRadius: 13, border: "none", fontSize: 15, fontWeight: 700, fontFamily: "inherit",
            cursor: ready ? "pointer" : "default", background: ready ? theme.header : theme.fill, color: ready ? "#fff" : theme.mut,
          }}>{saving ? "Saving…" : uploading ? "Uploading…" : "Save"}</button>
        </div>
      </>
  );
}
