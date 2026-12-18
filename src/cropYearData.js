// Crop years: what each field grew, or is planned to grow, each season (field_crops).
//
// fields.crop stays the crop a field counts as right now on tickets. A new year's crop
// is kept here as Planned until it is marked Planted; only then does fields.crop change.
// Until then the field keeps last year's crop, and counts as Fallow on new tickets if
// last year's crop was marked harvested when the year was started.
// Saved tickets keep the crop they were sprayed under: nothing here touches tickets.

import { isResidual } from "./residualHerbicides.js";

export const STATUS_LABEL = { planned: "Planned", planted: "Planted", harvested: "Harvested" };

const byYearSeq = (a, b) => a.crop_year - b.crop_year || a.seq - b.seq;

// Everything the app needs to read from the rows, worked out once per change.
export function cropYearIndex(rows) {
  const byField = new Map();
  let currentYear = null;
  for (const r of rows || []) {
    if (!byField.has(r.field_id)) byField.set(r.field_id, []);
    byField.get(r.field_id).push(r);
    if (currentYear == null || r.crop_year > currentYear) currentYear = r.crop_year;
  }
  for (const list of byField.values()) list.sort(byYearSeq);
  const prevYear = currentYear == null ? null : currentYear - 1;
  const hasPrevYear = (rows || []).some(r => r.crop_year === prevYear);

  const rowsIn = (fieldId, year) => (byField.get(fieldId) || []).filter(r => r.crop_year === year);
  // The crop a year ended on for this field: its double crop when it has one.
  const cropIn = (fieldId, year) => {
    const list = rowsIn(fieldId, year).filter(r => r.crop);
    return list.length ? list[list.length - 1].crop : "";
  };
  // This year's row being planned/worked: the 2nd crop once it exists, else the 1st.
  const currentRow = (fieldId) => {
    const list = rowsIn(fieldId, currentYear);
    return list.length ? list[list.length - 1] : null;
  };
  // Harvested and nothing planted since: the field counts as Fallow on new tickets.
  const fallowNow = (fieldId) => {
    const list = (byField.get(fieldId) || []).filter(r => r.status !== "planned");
    return list.length > 0 && list[list.length - 1].status === "harvested";
  };

  // The crop the field is in the ground with (or was, last): what fields.crop should say.
  // null when no row says (fields.crop is left as it is).
  const inGroundCrop = (fieldId) => {
    const list = (byField.get(fieldId) || []).filter(r => r.status !== "planned" && r.crop);
    return list.length ? list[list.length - 1].crop : null;
  };

  return {
    currentYear, prevYear, hasPrevYear, rowsIn, cropIn, currentRow, fallowNow, inGroundCrop,
    prevCrop: (fieldId) => (prevYear == null ? "" : cropIn(fieldId, prevYear)),
    started: currentYear != null,
  };
}

// ── Writes ─────────────────────────────────────────────────────────────────────
// Every write is scoped to the org (the table is multi-org; RLS also checks).

// Start a crop year. Every field gets a row for `year` (Not planned, or last year's crop
// as Planned when carry is on). Fields with no row for last year get one from
// fields.crop first, so their previous crop isn't lost. Last year's rows whose crop is
// in `harvestedCrops` are marked harvested.
export async function startCropYear(supabase, { orgId, year, fields, idx, carry, harvestedCrops }) {
  const prev = year - 1;
  const fill = fields
    .filter(f => !idx.rowsIn(f.id, prev).length && (f.crop || "").trim())
    .map(f => ({ org_id: orgId, field_id: f.id, crop_year: prev, seq: 1, crop: f.crop.trim(), status: "planted" }));
  if (fill.length) {
    const { error } = await supabase.from("field_crops").upsert(fill, { onConflict: "field_id,crop_year,seq", ignoreDuplicates: true });
    if (error) throw error;
  }
  const prevCropOf = (f) => idx.cropIn(f.id, prev) || (f.crop || "").trim();
  const rows = fields.map(f => ({
    org_id: orgId, field_id: f.id, crop_year: year, seq: 1,
    crop: carry ? (prevCropOf(f) || null) : null, status: "planned",
  }));
  const { error } = await supabase.from("field_crops").upsert(rows, { onConflict: "field_id,crop_year,seq", ignoreDuplicates: true });
  if (error) throw error;
  const crops = [...(harvestedCrops || [])];
  if (crops.length) {
    const { error: e2 } = await supabase.from("field_crops").update({ status: "harvested" })
      .eq("org_id", orgId).eq("crop_year", prev).eq("status", "planted").in("crop", crops);
    if (e2) throw e2;
  }
}

// Set this year's crop on many fields. seq 2 adds or changes a double crop.
// A row already Planted changes fields.crop too (it's a correction of what's in the ground).
export async function setPlannedCrop(supabase, { orgId, year, fieldIds, crop, seq = 1, idx }) {
  const rows = fieldIds.map(id => {
    const existing = idx.rowsIn(id, year).find(r => r.seq === seq);
    return {
      org_id: orgId, field_id: id, crop_year: year, seq,
      crop: crop || null,
      status: !crop ? "planned" : existing?.status || "planned",
      planted_on: crop ? existing?.planted_on ?? null : null,
    };
  });
  const { error } = await supabase.from("field_crops").upsert(rows, { onConflict: "field_id,crop_year,seq" });
  if (error) throw error;
  return rows.filter(r => r.status === "planted").map(r => r.field_id);
}

// Mark rows Planted (or Harvested, or back to Planned). Returns the rows changed.
export async function setCropStatus(supabase, { orgId, year, fieldIds, status, plantedOn, idx }) {
  // Planted: the row being planned (the 2nd crop once there is one).
  // Harvested / back to Planned: the latest row that is in the ground.
  const lastPlanted = (id) => idx.rowsIn(id, year).filter(r => r.status === "planted").pop();
  const targets = fieldIds
    .map(id => status === "planted" ? idx.currentRow(id) : status === "harvested" ? lastPlanted(id)
      : idx.rowsIn(id, year).filter(r => r.status !== "planned").pop())
    .filter(r => r && r.crop_year === year && r.crop && r.status !== status);
  if (!targets.length) return [];
  const patch = { status };
  if (status === "planted") patch.planted_on = plantedOn || null;
  if (status === "planned") patch.planted_on = null;
  const { error } = await supabase.from("field_crops").update(patch)
    .eq("org_id", orgId).in("id", targets.map(r => r.id));
  if (error) throw error;
  return targets.map(r => ({ ...r, ...patch }));
}

// After a write: fields.crop follows the crop that is in the ground (last planted or
// harvested row). Herbicide tolerances belong to the old crop, so a field whose crop
// changes gets `traitsFor(crop)` (the same defaults as a newly added field).
// Returns { [fieldId]: { crop, traits } } for the fields that changed.
export async function syncFieldCrops(supabase, { orgId, fields, idx, fieldIds, traitsFor }) {
  const changed = {};
  for (const id of fieldIds) {
    const f = fields.find(x => x.id === id);
    const crop = idx.inGroundCrop(id);
    if (!f || crop == null || crop === (f.crop || "")) continue;
    changed[id] = { crop, traits: traitsFor(crop) };
  }
  const groups = {};
  for (const [id, v] of Object.entries(changed)) (groups[v.crop] ||= []).push(Number(id));
  for (const [crop, ids] of Object.entries(groups)) {
    const { error } = await supabase.from("fields").update({ crop, traits: traitsFor(crop) })
      .eq("org_id", orgId).in("id", ids);
    if (error) throw error;
  }
  return changed;
}

export async function deleteSecondCrop(supabase, { orgId, year, fieldIds }) {
  const { error } = await supabase.from("field_crops").delete()
    .eq("org_id", orgId).eq("crop_year", year).eq("seq", 2).in("field_id", fieldIds);
  if (error) throw error;
}

export async function loadFieldCrops(supabase, orgId) {
  let q = supabase.from("field_crops").select("*");
  if (orgId) q = q.eq("org_id", orgId);
  const { data, error } = await q;
  return error ? { rows: [], error } : { rows: data || [], error: null };
}

// ── Residual carry-over ───────────────────────────────────────────────────────
// Residual herbicides (residualHerbicides.js) sprayed on a field in the previous crop
// year, for fields with a crop Planned this year. Only a reminder to check the label:
// BoomLog has no plant-back intervals and doesn't guess them.
export function residualCarryover(tickets, idx) {
  if (!idx.started || !idx.hasPrevYear) return {};
  const from = `${idx.prevYear}-01-01`, to = `${idx.prevYear}-12-31`;
  const out = {};
  for (const t of tickets || []) {
    const record = !t.team_view || t.queue_status === "completed";
    const residuals = (t.chemicals || []).filter(c => c.name && isResidual(c));
    if (!residuals.length) continue;
    for (const sf of t.selectedFields || []) {
      const fs = (t.fieldSchedule || []).find(x => x.id === sf.id);
      const date = fs?.actualTimeEnd ? (fs.actualDateEnd || t.date) : record ? t.date : null;
      if (!date || date < from || date > to) continue;
      const row = idx.currentRow(sf.id);
      if (!row || !row.crop || row.status !== "planned") continue;
      const list = out[sf.id] ||= [];
      for (const c of residuals) {
        const hit = list.find(x => x.name === c.name);
        if (!hit) list.push({ name: c.name, date });
        else if (date > hit.date) hit.date = date;
      }
    }
  }
  return out;
}

export const fmtShortDate = (ymd) => {
  if (!ymd) return "";
  const d = new Date(ymd + "T00:00:00");
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};
