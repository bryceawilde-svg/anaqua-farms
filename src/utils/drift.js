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

// The winds to avoid for one risk. A pinned one carries its own list, worked out from
// where it sits against the boundary; one noted by side uses the three toward that side.
const windsFor = (h) => h.avoid_winds?.length ? h.avoid_winds : avoidWindsFor(h.direction);

// Every wind to avoid for a set of risks, in compass order.
export const avoidWinds = (hazards) => {
  const s = new Set((hazards || []).flatMap(windsFor));
  return DIRS.filter(d => s.has(d));
};

// The risks a given wind would carry spray toward.
export const hazardsAtRisk = (hazards, wind) =>
  DIRS.includes(wind) ? (hazards || []).filter(h => windsFor(h).includes(wind)) : [];

// A pin every wind can reach sits inside the field's outline, so it has no side.
export const isInside = (h) => h.avoid_winds?.length === DIRS.length;
export const fmtFeet = (ft) => ft < 1000 ? `${ft} ft` : `${(Math.floor(ft / 528) / 10).toFixed(1)} mi`;

// "Houses to the N", or for a pin "Houses 320 ft to the N"
export const hazardLabel = (h) => {
  const t = traitsLabel(h);
  const name = `${KIND_LABEL[h.kind] || "Risk"}${t ? ` (${t})` : ""}`;
  if (isInside(h)) return `${name} inside the field${h.distance_ft ? `, ${fmtFeet(h.distance_ft)} from the edge` : ""}`;
  return `${name}${h.distance_ft != null ? ` ${fmtFeet(h.distance_ft)}` : ""} to the ${h.direction}`;
};
export const kindLabel = (k) => KIND_LABEL[k] || "Risk";

// ── Neighbor's crop traits ──────────────────────────────────────────────────
// A sensitive crop (usually a neighbor's cotton) can be tagged with its herbicide
// traits. A product it tolerates is no drift worry; one it doesn't is called out.
// Tapping more than one trait (not sure which variety) keeps only what all of them
// tolerate.
export const NEIGHBOR_TRAITS = [
  { key: "enlist",       label: "Enlist",        tolerant: ["24d", "glufosinate", "glyphosate"] },
  { key: "xtendflex",    label: "XtendFlex",     tolerant: ["dicamba", "glufosinate", "glyphosate"] },
  { key: "liberty",      label: "Liberty Link",  tolerant: ["glufosinate"] },
  { key: "rr",           label: "Roundup Ready", tolerant: ["glyphosate"] },
  { key: "conventional", label: "Conventional",  tolerant: [] },
  { key: "unknown",      label: "Don't know",    tolerant: [] },
];
const TRAIT = Object.fromEntries(NEIGHBOR_TRAITS.map(t => [t.key, t]));

// The herbicides traits are bred for, matched on active ingredient or product name.
export const TRAIT_HERBICIDES = [
  { key: "24d",         label: "2,4-D",      re: /2\s*,?\s*4\s*-?\s*d\b|2,4-dichlorophenoxy|enlist one|enlist duo|weedar|weedone|\bunison\b/i },
  { key: "dicamba",     label: "dicamba",    re: /dicamba|engenia|xtendimax|tavium|fexapan|clarity|banvel|\bstatus\b|diflexx/i },
  { key: "glufosinate", label: "Liberty",    re: /glufosinate|liberty|interline|cheetah|\bfinale\b/i },
  { key: "glyphosate",  label: "glyphosate", re: /glyphosate|roundup|durango|enlist duo|touchdown|buccaneer|\bcornerstone\b|powermax/i },
];

// Which of those groups a product contains (Enlist Duo is both 2,4-D and glyphosate).
export const herbicideGroups = (chem) => {
  const text = `${chem?.activeIngredient || ""} ${chem?.name || ""}`;
  return TRAIT_HERBICIDES.filter(g => g.re.test(text)).map(g => g.key);
};

// What a hazard's crop tolerates, or null when it isn't a tagged crop.
export const toleratedBy = (h) => {
  const traits = (h?.traits || []).filter(k => TRAIT[k]);
  if (h?.kind !== "crop" || !traits.length) return null;
  return traits.map(k => TRAIT[k].tolerant).reduce((a, b) => a.filter(x => b.includes(x)));
};

// Products in the mix this crop can't take: [{ name, groups: ["dicamba"] }].
export const productConflicts = (h, chems) => {
  const ok = toleratedBy(h);
  if (!ok) return [];
  return (chems || []).map(c => ({ name: c.name, groups: herbicideGroups(c).filter(g => !ok.includes(g)) }))
    .filter(c => c.groups.length);
};

// True when the crop is tagged and every trait herbicide in the mix is one it tolerates
// (and the mix has at least one). Drift onto it is no worry then.
export const isTolerant = (h, chems) => {
  const ok = toleratedBy(h);
  if (!ok) return false;
  const groups = (chems || []).flatMap(herbicideGroups);
  return groups.length > 0 && groups.every(g => ok.includes(g));
};

// Risks the wind carries spray toward, leaving out crops tolerant of this mix.
export const hazardsAtRiskFor = (hazards, wind, chems) =>
  hazardsAtRisk(hazards, wind).filter(h => !isTolerant(h, chems));

export const traitsLabel = (h) => (h?.traits || []).filter(k => TRAIT[k]).map(k => TRAIT[k].label).join("/");
const groupLabel = (g) => TRAIT_HERBICIDES.find(x => x.key === g)?.label || g;

// One line for a hazard on a ticket: "Sensitive crop (Enlist) to the W · Engenia: not dicamba-tolerant"
export const hazardLine = (h, chems) => {
  const base = hazardLabel(h);
  if (isTolerant(h, chems)) return `${base} · tolerant of this mix`;
  const bad = productConflicts(h, chems);
  return bad.length ? `${base} · ${bad.map(b => `${b.name}: not ${b.groups.map(groupLabel).join("/")}-tolerant`).join("; ")}` : base;
};

// ── Grouping fields by wind ─────────────────────────────────────────────────
// Winds a field can be sprayed in: none blow toward a risk (crops tolerant of the
// mix don't count).
export const goodWinds = (hazards, chems) => DIRS.filter(w => hazardsAtRiskFor(hazards, w, chems).length === 0);

// Split fields into those fine in this wind and those to hold:
//   { ok: [field], hold: [{ field, risk: [hazard], good: [wind] }] }
export const splitByWind = (fields, hazards, wind, chems) => {
  const ok = [], hold = [];
  for (const f of fields || []) {
    const hz = (hazards || []).filter(h => h.field_id === f.id);
    const risk = hazardsAtRiskFor(hz, wind, chems);
    if (risk.length) hold.push({ field: f, risk, good: goodWinds(hz, chems) });
    else ok.push(f);
  }
  return { ok, hold };
};

// Group held fields so each group shares at least one good wind:
//   [{ winds: ["N","W"], items: [held…] }]. Fields with the fewest good winds are
// placed first, so the tight ones set the group. A field with no good wind at all
// gets a group of its own with winds [].
export const groupByWind = (held) => {
  const groups = [];
  const sorted = [...(held || [])].sort((a, b) => a.good.length - b.good.length);
  for (const item of sorted) {
    if (!item.good.length) { groups.push({ winds: [], items: [item] }); continue; }
    let best = null, bestShared = [];
    for (const g of groups) {
      if (!g.winds.length) continue;
      const shared = g.winds.filter(w => item.good.includes(w));
      if (shared.length > bestShared.length) { best = g; bestShared = shared; }
    }
    if (best) { best.winds = bestShared; best.items.push(item); }
    else groups.push({ winds: [...item.good], items: [item] });
  }
  return groups;
};

// "N, NE or W"
export const windList = (winds) => winds.length <= 1 ? (winds[0] || "") : `${winds.slice(0, -1).join(", ")} or ${winds[winds.length - 1]}`;

// ── Spray windows from an hourly wind forecast ──────────────────────────────
// Sprayable speed. Most labels want some wind (no temperature-inversion calm) and
// no more than about 10 mph; a stricter label still governs.
export const SPRAY_MPH = { min: 2, max: 10 };
// Hours counted as spray hours, farm time.
export const SPRAY_HOURS = { from: 6, to: 20 };

export const compass = (deg) => DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

// Open-Meteo hourly payload → [{ time: "2026-12-17T07:00", dir: "NE", mph: 6 }]
export const parseHourly = (hourly) => {
  const t = hourly?.time || [], d = hourly?.wind_direction_10m || [], s = hourly?.wind_speed_10m || [];
  return t.map((time, i) => ({ time, dir: d[i] == null ? null : compass(d[i]), mph: s[i] == null ? null : Math.round(s[i]) }))
    .filter(h => h.dir && h.mph != null);
};

// Runs of spray hours (from now on) whose wind comes from one of `winds` at a
// sprayable speed: [{ start, end, dirs: ["N","NE"], lo, hi }], at most `limit`.
// `end` is the hour after the last good one.
export const sprayWindows = (hours, winds, { limit = 3, now = new Date() } = {}) => {
  const ok = (h) => {
    const hr = Number(h.time.slice(11, 13));
    return winds.includes(h.dir) && h.mph >= SPRAY_MPH.min && h.mph <= SPRAY_MPH.max
      && hr >= SPRAY_HOURS.from && hr < SPRAY_HOURS.to;
  };
  const nowKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}T${String(now.getHours()).padStart(2, "0")}`;
  const out = [];
  let cur = null;
  for (const h of hours || []) {
    if (h.time.slice(0, 13) < nowKey) continue;
    const contiguous = cur && Number(h.time.slice(11, 13)) === Number(cur.last.slice(11, 13)) + 1 && h.time.slice(0, 10) === cur.last.slice(0, 10);
    if (ok(h)) {
      if (cur && contiguous) { cur.last = h.time; cur.dirs.add(h.dir); cur.lo = Math.min(cur.lo, h.mph); cur.hi = Math.max(cur.hi, h.mph); }
      else { if (cur) out.push(cur); cur = { start: h.time, last: h.time, dirs: new Set([h.dir]), lo: h.mph, hi: h.mph }; }
    } else if (cur) { out.push(cur); cur = null; }
    if (out.length >= limit) break;
  }
  if (cur && out.length < limit) out.push(cur);
  return out.slice(0, limit).map(w => {
    const endHr = Number(w.last.slice(11, 13)) + 1;
    return { start: w.start, end: `${w.last.slice(0, 11)}${String(endHr).padStart(2, "0")}:00`,
      dirs: DIRS.filter(d => w.dirs.has(d)), lo: w.lo, hi: w.hi };
  });
};

// "Thu 7am–1pm · NE 4–8 mph" (Today / Tomorrow for the next two days).
export const windowLabel = (w, now = new Date()) => {
  const day = new Date(`${w.start.slice(0, 10)}T12:00`);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const diff = Math.round((day - today) / 86400000);
  const dayLabel = diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : day.toLocaleDateString(undefined, { weekday: "short" });
  const hr = (t) => { const h = Number(t.slice(11, 13)) % 24; return `${h % 12 || 12}${h < 12 ? "am" : "pm"}`; };
  const mph = w.lo === w.hi ? `${w.lo}` : `${w.lo}–${w.hi}`;
  return `${dayLabel} ${hr(w.start)}–${hr(w.end)} · ${w.dirs.join("/")} ${mph} mph`;
};
