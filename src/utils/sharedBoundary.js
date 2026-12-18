// Fields that share one boundary: a field kept as two (say grain on one part,
// cotton on the other) that both carry the whole outline. Maps draw that
// outline once and name every field on it, instead of stacking two shapes.
// Fields share a boundary when their boundary geometry is identical.

// [{ key, fields: [...] }] for every field with a boundary, one entry per outline,
// in the order the fields first appear.
export function boundaryGroups(fields) {
  const byKey = new Map();
  for (const f of fields || []) {
    const key = f?.boundary_geojson;
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, { key, fields: [] });
    byKey.get(key).fields.push(f);
  }
  return [...byKey.values()];
}

// id → the other fields on the same outline (only fields that share one are listed).
export function sharedBoundaryIndex(fields) {
  const idx = new Map();
  for (const g of boundaryGroups(fields)) {
    if (g.fields.length < 2) continue;
    for (const f of g.fields) idx.set(f.id, g.fields.filter(o => o.id !== f.id));
  }
  return idx;
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ac = (f) => `${(Math.round((parseFloat(f.acres) || 0) * 10) / 10).toFixed(1)} ac`;

// Tooltip HTML for one outline: the field, or every field that shares it.
export function outlineTooltip(fields, { acres = true } = {}) {
  if (fields.length === 1) {
    const f = fields[0];
    return `<strong style="font-size:13px">${esc(f.name)}</strong>${acres ? `<br/>${ac(f)}${f.crop ? ` · ${esc(f.crop)}` : ""}` : ""}`;
  }
  return `<div style="font-size:11px;opacity:.8;margin-bottom:2px">Shared boundary · ${fields.length} fields</div>`
    + fields.map(f => `<strong style="font-size:13px">${esc(f.name)}</strong>${acres ? ` ${ac(f)}${f.crop ? ` · ${esc(f.crop)}` : ""}` : ""}`).join("<br/>");
}
