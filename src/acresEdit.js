// Hand-edited field acres: helpers shared by the Fields screen.

export const fmt1 = (n) => (Math.round((parseFloat(n) || 0) * 10) / 10).toFixed(1);
export const sameAcres = (a, b) => Math.abs((parseFloat(a) || 0) - (parseFloat(b) || 0)) < 0.05;

export const fieldAcresEdited = (f) => !!f?.acres_edited_at;

// What saving `draft` over `before` writes to the edit mark.
// The first hand edit remembers the acres it replaced; setting the acres back
// to that number clears the mark.
export function acresEditMark(before, draft) {
  const next = parseFloat(draft.acres);
  if (!before || sameAcres(before.acres, next))
    return { acres_edited_at: before?.acres_edited_at ?? null, acres_before_edit: before?.acres_before_edit ?? null };
  const original = before.acres_edited_at ? before.acres_before_edit : before.acres;
  if (original != null && sameAcres(original, next)) return { acres_edited_at: null, acres_before_edit: null };
  return { acres_edited_at: new Date().toISOString(), acres_before_edit: original ?? null };
}

