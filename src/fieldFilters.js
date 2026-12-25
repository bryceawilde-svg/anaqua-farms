// Field picker filters: what each choice means, and the test a field has to pass.
import { isResidual } from "./residualHerbicides.js";

// Within a group the choices are "any of"; across groups a field must match every group in use.

export const EMPTY_FIELD_FILTERS = { farms: [], crops: [], prevCrops: [], seasons: [], products: [], residual: "", productWindow: "year", planned: "", notSprayedDays: "" };

export const SEASONS = [
  { key: "pre_season",   label: "Pre-Season" },
  { key: "in_season",    label: "In Season" },
  { key: "post_harvest", label: "Post-Harvest" },
];
export const WINDOWS = [
  { key: "30",   label: "Last 30 days" },
  { key: "60",   label: "60 days" },
  { key: "90",   label: "90 days" },
  { key: "year", label: "This year" },
  { key: "any",  label: "Any time" },
];
export const NOT_SPRAYED = [7, 14, 21, 30, 60];

export const PLANNED = [
  { key: "yes", label: "On an open ticket" },
  { key: "no",  label: "Not on an open ticket" },
];

export const countFieldFilters = (fl) =>
  (fl.farms || []).length + (fl.prevCrops || []).length + fl.crops.length + fl.seasons.length + fl.products.length + (fl.residual ? 1 : 0) + (fl.planned ? 1 : 0) + (fl.notSprayedDays ? 1 : 0);

const ticketFieldIds = (t) => (t.selectedFields || []).map(f => f.id);
export const ticketProducts = (t) => (t.chemicals || []).map(c => c.name).filter(Boolean);

function inWindow(dateStr, win) {
  if (win === "any") return true;
  if (!dateStr) return false;
  const d = new Date(dateStr + "T00:00:00");
  const now = new Date();
  if (win === "year") return d.getFullYear() === now.getFullYear();
  return (now - d) / 86400000 <= (parseInt(win, 10) || 30);
}

const daysAgo = (dateStr) => Math.floor((Date.now() - new Date(dateStr + "T00:00:00")) / 86400000);

// Most recent date each field was actually sprayed. A field on a cab ticket counts once it
// has a stop time (on its stop date if recorded); a ticket that never went to the cab, or
// is completed, is a spray record for all its fields on the ticket date. Future dates don't count.
function todayYMD() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// The date a field on a ticket was sprayed, or null if it hasn't been (yet). This is
// the one rule for what counts as an application: the field picker filters and the
// TDA report / CSV both use it.
export function sprayRecordDate(t, fs, today = todayYMD()) {
  const record = !t.team_view || t.queue_status === "completed";
  const date = fs?.actualTimeEnd ? (fs.actualDateEnd || t.date) : record ? t.date : null;
  return date && date <= today ? date : null;
}

// Each (ticket, field) that has actually been sprayed, with its date.
function sprayEvents(tickets) {
  const today = todayYMD();
  const out = [];
  for (const t of tickets) {
    for (const id of ticketFieldIds(t)) {
      const fs = (t.fieldSchedule || []).find(x => x.id === id);
      const date = sprayRecordDate(t, fs, today);
      if (date) out.push({ t, id, date });
    }
  }
  return out;
}

export function lastSprayedByField(tickets) {
  const last = {};
  for (const { id, date } of sprayEvents(tickets)) {
    if (!last[id] || date > last[id]) last[id] = date;
  }
  return last;
}

// residual: "yes" = got a residual herbicide in the window, "no" = didn't.
const productMatch = (filters) => (c) =>
  filters.products.includes(c.name) || (filters.residual === "yes" && isResidual(c));

// Latest application per field of a product the filter asks for: { id: { names, date } }.
export function lastProductByField(tickets, filters) {
  const last = {};
  const match = productMatch(filters);
  for (const { t, id, date } of sprayEvents(tickets)) {
    if (!inWindow(date, filters.productWindow)) continue;
    const names = (t.chemicals || []).filter(c => c.name && match(c)).map(c => c.name);
    if (!names.length) continue;
    if (!last[id] || date > last[id].date) last[id] = { names, date };
  }
  return last;
}

export const sprayedDaysAgo = (lastByField, id) => lastByField[id] ? daysAgo(lastByField[id]) : null;
export { daysAgo, isResidual };

// Open = sent to the cab and not finished; a field on it counts as planned until it has a stop time.
function plannedFieldIds(tickets) {
  const ids = new Set();
  for (const t of tickets) {
    if (!t.team_view || t.queue_status === "completed") continue;
    for (const id of ticketFieldIds(t)) {
      const done = (t.fieldSchedule || []).find(fs => fs.id === id)?.actualTimeEnd;
      if (!done) ids.add(id);
    }
  }
  return ids;
}

// prevCrop(fieldId): the field's crop last crop year (crop years), "" when not known.
export function makeFieldFilter(filters, { tickets, cropSeasons, prevCrop = () => "" }) {
  if (!countFieldFilters(filters)) return () => true;
  const planned = filters.planned ? plannedFieldIds(tickets) : null;
  const sprayed = filters.products.length || filters.residual === "yes" ? lastProductByField(tickets, filters) : null;
  const hadResidual = filters.residual === "no"
    ? lastProductByField(tickets, { ...filters, products: [], residual: "yes" }) : null;
  const lastSprayed = filters.notSprayedDays ? lastSprayedByField(tickets) : null;
  const minDays = parseInt(filters.notSprayedDays, 10) || 0;
  return (f) =>
    (!filters.farms?.length  || filters.farms.includes(f.farm || "")) &&
    (!filters.prevCrops?.length || filters.prevCrops.includes(prevCrop(f.id))) &&
    (!filters.crops.length   || filters.crops.includes(f.crop || "")) &&
    (!filters.seasons.length || (f.crop && filters.seasons.includes(cropSeasons[f.crop] || "in_season"))) &&
    (!sprayed || !!sprayed[f.id]) &&
    (!hadResidual || !hadResidual[f.id]) &&
    (!planned || (filters.planned === "yes" ? planned.has(f.id) : !planned.has(f.id))) &&
    (!lastSprayed || !lastSprayed[f.id] || daysAgo(lastSprayed[f.id]) >= minDays);
}
