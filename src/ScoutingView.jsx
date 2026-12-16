import { useEffect, useMemo, useState } from "react";
import { supabase } from "./supabaseClient";
import ScoutingForm from "./ScoutingForm";
import { AttachmentStrip } from "./Attachments";
import { attachmentList } from "./utils/attachments";
import { PRESSURES } from "./utils/scouting";

// Heaviest first. "At threshold" is the action point, so it outranks "heavy".
const RANK = { at_threshold: 4, heavy: 3, moderate: 2, light: 1 };
const LABEL = Object.fromEntries(PRESSURES.map(p => [p.key, p.label]));

const when = (ts) => {
  if (!ts) return "";
  const d = new Date(ts);
  return isNaN(d) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " " +
    d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
};
const who = (o, me) => o.user_id && o.user_id === me ? "you" : (o.logged_by || "a team member");

// The running scouting list: open problems grouped by field, a collapsed "Sprayed"
// section, dismiss with a reason, and "Make ticket" from a selection.
export default function ScoutingView({ fields, pests, onAddPest, tickets, orgId, userId, canEdit, theme, isMobile, styles, showToast, onMakeTicket, onOpenTicket, hazards, onHazardsChange }) {
  const { cardT, inp, softBtnT, addBtnT } = styles;
  const [rows, setRows]               = useState(null);   // null = loading
  const [formOpen, setFormOpen]       = useState(false);
  const [picked, setPicked]           = useState(() => new Set());
  const [dismissing, setDismissing]   = useState(null);   // observation id
  const [reason, setReason]           = useState("");
  const [showSprayed, setShowSprayed] = useState(false);

  // Fetched each time the page opens, so anything the database crossed off since
  // (a field finished in the cab) is already moved to "Sprayed".
  useEffect(() => {
    let live = true;
    supabase.from("scouting_observations")
      .select("*")
      .in("status", ["open", "sprayed"])
      .order("observed_at", { ascending: true })
      .limit(1000)
      .then(({ data, error }) => {
        if (!live) return;
        if (error) { showToast("Couldn't load scouting: " + error.message); setRows([]); return; }
        setRows(data || []);
      });
    return () => { live = false; };
  }, [orgId]); // eslint-disable-line react-hooks/exhaustive-deps

  const fieldById = useMemo(() => new Map(fields.map(f => [f.id, f])), [fields]);
  const open    = (rows || []).filter(o => o.status === "open");
  const sprayed = (rows || []).filter(o => o.status === "sprayed")
    .sort((a, b) => String(b.closed_at).localeCompare(String(a.closed_at)));

  const groups = useMemo(() => {
    const byField = new Map();
    for (const o of open) {
      if (!byField.has(o.field_id)) byField.set(o.field_id, []);
      byField.get(o.field_id).push(o);
    }
    const cmp = (a, b) => (RANK[b.pressure] || 0) - (RANK[a.pressure] || 0) || String(a.observed_at).localeCompare(String(b.observed_at));
    return [...byField.entries()]
      .map(([fieldId, items]) => ({ fieldId, field: fieldById.get(fieldId), items: items.sort(cmp) }))
      .sort((a, b) => cmp(a.items[0], b.items[0]));
  }, [open, fieldById]);

  const toggle = (id) => setPicked(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const dismiss = async (o) => {
    const why = reason.trim();
    if (!why) return;
    const { error } = await supabase.from("scouting_observations")
      .update({ status: "dismissed", dismiss_reason: why, closed_at: new Date().toISOString() })
      .eq("id", o.id);
    if (error) { showToast("Couldn't dismiss: " + error.message); return; }
    setRows(r => r.filter(x => x.id !== o.id));
    setPicked(s => { const n = new Set(s); n.delete(o.id); return n; });
    setDismissing(null); setReason("");
  };

  const makeTicket = () => {
    const chosen = open.filter(o => picked.has(o.id));
    if (chosen.length) onMakeTicket(chosen);
  };

  const pressureBadge = (p) => {
    const [bg, fg] = p === "at_threshold" ? [theme.red, "#fff"]
      : p === "heavy" ? [theme.tintRed, theme.red]
      : p === "moderate" ? [theme.tintAmber, theme.amber]
      : [theme.fill, theme.ink2];
    return <span style={{ background: bg, color: fg, borderRadius: 6, padding: "2px 8px", fontSize: 11, fontWeight: 800, whiteSpace: "nowrap" }}>{LABEL[p] || p}</span>;
  };

  const ticketLabel = (id) => {
    const t = tickets.find(x => x.id === id);
    return t ? `Ticket #${String(t.ticketNumber || "?").padStart(3, "0")}` : "Ticket";
  };

  return (
    <div style={{ paddingBottom: picked.size ? 76 : 0 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
        <div style={{ fontSize: 13, color: theme.ink2 }}>
          {rows === null ? "Loading…" : `${open.length} open problem${open.length !== 1 ? "s" : ""} in ${groups.length} field${groups.length !== 1 ? "s" : ""}`}
        </div>
        <button onClick={() => setFormOpen(true)} style={{ ...addBtnT(), minHeight: 40, padding: "0 16px" }}>+ Log scouting</button>
      </div>

      {rows !== null && open.length === 0 && (
        <div style={{ ...cardT, color: theme.ink2, fontSize: 14, lineHeight: 1.5 }}>
          No open scouting problems. Log what you find in a field and it shows up here until that field is sprayed for it.
        </div>
      )}

      {groups.map(g => (
        <div key={g.fieldId} style={{ ...cardT, padding: 0, overflow: "hidden", marginBottom: 12 }}>
          <div style={{ padding: "12px 15px", borderBottom: `1px solid ${theme.divider}`, display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: theme.ink }}>{g.field?.name || `Field ${g.fieldId}`}</div>
            <div style={{ fontSize: 12.5, color: theme.mut, whiteSpace: "nowrap" }}>
              {g.field ? `${(parseFloat(g.field.acres) || 0).toFixed(1)} ac${g.field.crop ? ` · ${g.field.crop}` : ""}` : ""}
            </div>
          </div>
          {g.items.map(o => (
            <div key={o.id} style={{ padding: "11px 15px", borderBottom: `1px solid ${theme.divider}`, background: picked.has(o.id) ? theme.fieldTint : "transparent" }}>
              <div style={{ display: "flex", gap: 11, alignItems: "flex-start" }}>
                {canEdit && (
                  <input type="checkbox" checked={picked.has(o.id)} onChange={() => toggle(o.id)} aria-label={`Select ${o.pest}`}
                    style={{ width: 20, height: 20, marginTop: 2, accentColor: theme.green, flexShrink: 0, cursor: "pointer" }} />
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 15, fontWeight: 700, color: theme.ink }}>{o.pest}</span>
                    {pressureBadge(o.pressure)}
                  </div>
                  {o.notes && <div style={{ fontSize: 13.5, color: theme.ink2, marginTop: 4, lineHeight: 1.4 }}>{o.notes}</div>}
                  <AttachmentStrip items={attachmentList(o.attachments)} theme={theme} size={60} />
                  <div style={{ fontSize: 12, color: theme.mut, marginTop: 4 }}>Logged by {who(o, userId)} · {when(o.observed_at)}</div>
                </div>
                {canEdit && dismissing !== o.id && (
                  <button onClick={() => { setDismissing(o.id); setReason(""); }} style={{ ...softBtnT, padding: "6px 11px", fontSize: 12.5 }}>Dismiss</button>
                )}
              </div>
              {dismissing === o.id && (
                <div style={{ display: "flex", gap: 7, marginTop: 9, marginLeft: canEdit ? 31 : 0, flexWrap: isMobile ? "wrap" : "nowrap" }}>
                  <input autoFocus value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason, e.g. didn't reach threshold"
                    onKeyDown={e => { if (e.key === "Enter") dismiss(o); if (e.key === "Escape") setDismissing(null); }}
                    style={{ ...inp, flex: 1, minWidth: 0, fontSize: isMobile ? 16 : 14 }} />
                  <div style={{ display: "flex", gap: 7 }}>
                    <button onClick={() => setDismissing(null)} style={{ ...softBtnT }}>Cancel</button>
                    <button onClick={() => dismiss(o)} disabled={!reason.trim()} style={{ ...addBtnT(!!reason.trim()), minHeight: 38 }}>Dismiss</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      ))}

      {sprayed.length > 0 && (
        <div style={{ ...cardT, padding: 0, overflow: "hidden" }}>
          <button onClick={() => setShowSprayed(v => !v)} style={{
            width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 15px",
            background: "none", border: "none", cursor: "pointer", fontFamily: "inherit", textAlign: "left",
          }}>
            <span style={{ fontSize: 15, fontWeight: 800, color: theme.ink }}>Sprayed ({sprayed.length})</span>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={theme.ink2} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
              style={{ transform: showSprayed ? "rotate(180deg)" : "none", transition: "transform .15s" }}><path d="M6 9l6 6 6-6" /></svg>
          </button>
          {showSprayed && sprayed.map(o => (
            <div key={o.id} style={{ padding: "10px 15px", borderTop: `1px solid ${theme.divider}`, display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: theme.ink2, textDecoration: "line-through" }}>
                  {o.pest} <span style={{ fontWeight: 600, color: theme.mut }}>· {fieldById.get(o.field_id)?.name || `Field ${o.field_id}`}</span>
                </div>
                <div style={{ fontSize: 12, color: theme.mut, marginTop: 2 }}>
                  {LABEL[o.pressure] || o.pressure} · logged {when(o.observed_at)} by {who(o, userId)} · sprayed {when(o.closed_at)}
                </div>
              </div>
              {o.ticket_id ? (
                <button onClick={() => onOpenTicket(o.ticket_id)} style={{ ...softBtnT, color: theme.onGreen, padding: "6px 11px", fontSize: 12.5 }}>
                  {ticketLabel(o.ticket_id)} →
                </button>
              ) : (
                <span style={{ fontSize: 12, color: theme.mut }}>Ticket deleted</span>
              )}
            </div>
          ))}
        </div>
      )}

      {canEdit && picked.size > 0 && (
        <div style={{
          position: "fixed", left: "50%", transform: "translateX(-50%)", zIndex: 950,
          bottom: isMobile ? "calc(70px + max(22px, env(safe-area-inset-bottom)))" : 24,
          display: "flex", alignItems: "center", gap: 10, background: theme.btnDark, color: "#fff",
          borderRadius: 16, padding: "9px 9px 9px 16px", boxShadow: "0 10px 30px rgba(0,0,0,0.3)", whiteSpace: "nowrap",
        }}>
          <span style={{ fontSize: 14, fontWeight: 700 }}>{picked.size} selected</span>
          <button onClick={() => setPicked(new Set())} style={{ background: "rgba(255,255,255,0.14)", border: "none", color: "#fff", borderRadius: 10, padding: "9px 12px", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Clear</button>
          <button onClick={makeTicket} style={{ background: theme.green, border: "none", color: "#fff", borderRadius: 10, padding: "9px 14px", fontSize: 14, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>Make ticket</button>
        </div>
      )}

      {formOpen && (
        <ScoutingForm fields={fields} pests={pests} onAddPest={onAddPest} orgId={orgId} theme={theme} isMobile={isMobile} styles={styles}
          showToast={showToast} onClose={() => setFormOpen(false)} hazards={hazards} onHazardsChange={onHazardsChange}
          onSaved={o => setRows(r => [...(r || []), o])} />
      )}
    </div>
  );
}
