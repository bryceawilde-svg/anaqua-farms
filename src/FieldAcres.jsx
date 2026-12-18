// Field acres: the number tickets use, the boundary's mapped area beside it,
// and a mark when someone set the acres by hand.
import { fmt1, sameAcres, fieldAcresEdited } from "./acresEdit.js";

const editedTitle = (f) => {
  const when = f.acres_edited_at ? new Date(f.acres_edited_at).toLocaleDateString() : "";
  const was = f.acres_before_edit != null ? `was ${fmt1(f.acres_before_edit)} ac` : "";
  const map = f.boundary_acres != null ? `boundary ${fmt1(f.boundary_acres)} ac` : "";
  return `Acres set by hand${when ? ` on ${when}` : ""}${[was, map].filter(Boolean).length ? ` (${[was, map].filter(Boolean).join(", ")})` : ""}`;
};

// Small "edited" tag beside a field's acres.
export function AcresEditedTag({ field, theme }) {
  if (!fieldAcresEdited(field)) return null;
  return (
    <span title={editedTitle(field)} style={{ background: theme.tintAmber, color: theme.amber, borderRadius:5, padding:"1px 6px",
      fontSize:10, fontWeight:800, marginLeft:5, whiteSpace:"nowrap", fontFamily:"inherit", verticalAlign:"middle" }}>edited</span>
  );
}

// Acres input for the field editor, with the boundary's area and the earlier value.
export function AcresInput({ field, draft, setDraft, inp, labelT, theme, compact }) {
  const map = field?.boundary_acres;
  const was = field?.acres_edited_at ? field.acres_before_edit : null;
  const differs = map != null && !sameAcres(map, draft.acres);
  const link = { background:"none", border:"none", padding:0, cursor:"pointer", color: theme.blue, fontWeight:700, fontSize:11, fontFamily:"inherit" };
  return (
    <div>
      <label style={{ ...labelT, fontSize:10 }}>Acres{fieldAcresEdited(field) && <AcresEditedTag field={field} theme={theme} />}</label>
      <input type="number" value={draft.acres ?? ""} onChange={e => setDraft(d => ({ ...d, acres: e.target.value }))}
        style={compact ? { ...inp, fontSize:12, padding:"3px 6px", width:80 } : inp} min="0" step="0.1" />
      <div style={{ fontSize:11, color: theme.mut, marginTop:3, lineHeight:1.4 }}>
        {map != null
          ? <>Boundary: {fmt1(map)} ac{differs && <> · <button type="button" style={link} onClick={() => setDraft(d => ({ ...d, acres: String(map) }))}>Use {fmt1(map)}</button></>}</>
          : "No boundary"}
        {was != null && !sameAcres(was, draft.acres) && <> · was {fmt1(was)} · <button type="button" style={link} onClick={() => setDraft(d => ({ ...d, acres: String(was) }))}>Undo edit</button></>}
      </div>
    </div>
  );
}
