// Field picker filters: what each choice means, and the test a field has to pass.
// Within a group the choices are "any of"; across groups a field must match every group in use.

export const EMPTY_FIELD_FILTERS = { crops: [], seasons: [], products: [], productWindow: "year", planned: "" };

export const SEASONS = [
  { key: "pre_season",   label: "Pre-Season" },
  { key: "in_season",    label: "In Season" },
  { key: "post_harvest", label: "Post-Harvest" },
];
export const WINDOWS = [
  { key: "30",   label: "Last 30 days" },
  { key: "year", label: "This year" },
  { key: "any",  label: "Any time" },
];
export const PLANNED = [
  { key: "yes", label: "On an open ticket" },
  { key: "no",  label: "Not on an open ticket" },
];

export const countFieldFilters = (fl) =>
  fl.crops.length + fl.seasons.length + fl.products.length + (fl.planned ? 1 : 0);

const ticketFieldIds = (t) => (t.selectedFields || []).map(f => f.id);
export const ticketProducts = (t) => (t.chemicals || []).map(c => c.name).filter(Boolean);

function inWindow(dateStr, win) {
  if (win === "any") return true;
  if (!dateStr) return false;
  const d = new Date(dateStr + "T00:00:00");
  const now = new Date();
  if (win === "year") return d.getFullYear() === now.getFullYear();
  return (now - d) / 86400000 <= 30;
}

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

export function makeFieldFilter(filters, { tickets, cropSeasons }) {
  if (!countFieldFilters(filters)) return () => true;
  const planned = filters.planned ? plannedFieldIds(tickets) : null;
  let sprayed = null;
  if (filters.products.length) {
    sprayed = new Set();
    for (const t of tickets) {
      if (!inWindow(t.date, filters.productWindow)) continue;
      if (!ticketProducts(t).some(p => filters.products.includes(p))) continue;
      ticketFieldIds(t).forEach(id => sprayed.add(id));
    }
  }
  return (f) =>
    (!filters.crops.length   || filters.crops.includes(f.crop || "")) &&
    (!filters.seasons.length || (f.crop && filters.seasons.includes(cropSeasons[f.crop] || "in_season"))) &&
    (!sprayed || sprayed.has(f.id)) &&
    (!planned || (filters.planned === "yes" ? planned.has(f.id) : !planned.has(f.id)));
}
