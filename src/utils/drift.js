// Drift risks beside a field and the winds that would carry spray onto them.
// Wind is named for where it blows FROM (a "SE wind" blows toward the NW), the way
// tickets record it. A risk on the N side is reached by a S wind, and by the
// neighbouring SE and SW winds, so those three are the ones to avoid.

export const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export const HAZARD_KINDS = [
  { key: "houses",    label: "Houses" },
  { key: "crop",      label: "Sensitive crop" },
  { key: "water",     label: "Water" },
  { key: "bees",      label: "Bees" },
  { key: "livestock", label: "Livestock" },
  { key: "other",     label: "Other" },
];
const KIND_LABEL = Object.fromEntries(HAZARD_KINDS.map(k => [k.key, k.label]));

const rot = (dir, steps) => DIRS[(DIRS.indexOf(dir) + steps + 8) % 8];

// Winds that blow toward a risk on the given side of the field.
export const avoidWindsFor = (side) => DIRS.includes(side) ? [rot(side, 3), rot(side, 4), rot(side, 5)] : [];

// Every wind to avoid for a set of risks, in compass order.
export const avoidWinds = (hazards) => {
  const s = new Set((hazards || []).flatMap(h => avoidWindsFor(h.direction)));
  return DIRS.filter(d => s.has(d));
};

// The risks a given wind would carry spray toward.
export const hazardsAtRisk = (hazards, wind) =>
  DIRS.includes(wind) ? (hazards || []).filter(h => avoidWindsFor(h.direction).includes(wind)) : [];

export const hazardLabel = (h) => `${KIND_LABEL[h.kind] || "Risk"} to the ${h.direction}`;
export const kindLabel = (k) => KIND_LABEL[k] || "Risk";
