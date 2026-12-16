import { supabase } from "../supabaseClient";

// Saving and removing drift risks (the drift_hazards table). Each returns or reports a
// readable error and hands the updated list back through onHazardsChange.

const failMsg = (error) => (typeof navigator !== "undefined" && navigator.onLine === false)
  ? "No signal — not saved. Try again when you have signal." : "Couldn't save: " + error.message;

export async function removeHazard(h, hazards, onHazardsChange, showToast) {
  const { error } = await supabase.from("drift_hazards").delete().eq("id", h.id);
  if (error) { showToast?.(failMsg(error)); return; }
  onHazardsChange?.(hazards.filter(x => x.id !== h.id));
}

export async function addHazards({ orgId, fieldId, sides, kind, traits, note }, hazards, onHazardsChange) {
  const rows = sides.map(direction => ({ org_id: orgId, field_id: fieldId, direction, kind, traits: kind === "crop" ? (traits || []) : [], note: note || null }));
  const res = await supabase.from("drift_hazards").insert(rows).select();
  if (res.error) return failMsg(res.error);
  onHazardsChange?.([...hazards, ...(res.data || [])]);
  return null;
}
