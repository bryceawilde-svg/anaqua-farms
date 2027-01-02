// Turns what readers.js found into field records, and matches them to the
// library. No React here, so it can be checked on its own.

// What each column can hold, by its header with case, spaces and punctuation
// removed. Exact names win over "contains".
const ROLES = {
  name:   { exact: ["fieldname", "field", "fldnm", "fieldnm", "fieldnam", "fieldnme", "fldname", "name", "fname", "fieldlabel", "label", "boundaryname", "bndname", "fieldtitle", "title", "description", "parcel", "parcelname"],
            contains: ["fieldname", "fldnm", "fieldnm", "field"], avoid: ["id", "farm", "client", "grower", "crop", "acre", "area", "type", "year", "season", "lat", "lon"] },
  farm:   { exact: ["farm", "farmname", "farmnm", "farmnam", "farmnme", "ranch", "ranchname", "operation", "location"],
            contains: ["farmname", "farmnm", "farm", "ranch"], avoid: ["id", "number", "nbr", "num", "client", "grower"] },
  client: { exact: ["client", "clientname", "clientnam", "clientnm", "grower", "growername", "growernam", "customer", "customername", "owner", "ownername", "producer"],
            contains: ["client", "grower", "customer"], avoid: ["id", "number", "nbr"] },
  id:     { exact: ["fieldid", "fldfmid", "fmid", "fldid", "guid", "fieldguid", "uuid", "globalid", "boundaryid", "externalid", "uniqueid", "id"],
            contains: ["fieldid", "fieldguid", "fldid", "guid", "uuid"], avoid: ["farm", "client", "grower", "crop", "org"] },
  crop:   { exact: ["crop", "cropname", "croptype", "commodity", "cropcommodity", "plantedcrop", "currentcrop", "crop1"],
            contains: ["cropname", "croptype", "commodity", "crop"], avoid: ["id", "year", "cycle", "season", "zone", "acre", "area"] },
  acres:  { exact: ["acres", "acre", "ac", "acreage", "areaac", "areaacres", "calcacres", "calcacre", "gisacres", "gisacre", "totalacres", "fieldacres", "tillableacres", "farmableacres", "plantedacres", "workableacres", "deededacres", "boundaryacres", "area"],
            contains: ["acres", "acreage", "acre"], avoid: ["id", "price", "cost", "rate"] },
  lat:    { exact: ["latitude", "lat", "centroidlat", "ycoord", "y"], contains: ["latitude"], avoid: [] },
  lng:    { exact: ["longitude", "lng", "lon", "long", "centroidlng", "centroidlon", "xcoord", "x"], contains: ["longitude"], avoid: [] },
  coord:  { exact: ["coordinates", "coords", "coord", "location", "gps", "latlong", "latlng", "latlon", "centroid", "point"], contains: ["latlong", "latlng", "coordinate"], avoid: [] },
};
export const ROLE_LABELS = {
  name: "Field name", farm: "Farm", client: "Grower / client", id: "Field ID", crop: "Crop",
  acres: "Acres", lat: "Latitude", lng: "Longitude", coord: "Lat, long (one column)",
};

const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

// Pick a column for each role. `sample` is a few rows, to skip empty columns
// and ones whose values don't fit (an "Area" that's text, a "Location" that's
// a town rather than coordinates).
export function detectColumns(headers, sample, { boundaries = false } = {}) {
  const used = new Set();
  const map = {};
  const filled = (h) => sample.some(r => clean(r[h]) !== "");
  const numeric = (h) => sample.filter(r => clean(r[h]) !== "").every(r => !isNaN(parseFloat(String(r[h]).replace(/[,$]/g, ""))));
  // A column of coordinates, not just a field called "40 80 North" among names.
  const coords = (h) => { const v = sample.filter(r => clean(r[h]) !== ""); return v.length > 0 && v.filter(r => parseCoord(r[h])).length > v.length / 2; };
  const order = ["name", "farm", "client", "id", "crop", "acres", "lat", "lng", "coord"];
  for (const role of order) {
    if (boundaries && ["lat", "lng", "coord"].includes(role)) continue;
    const def = ROLES[role];
    const ok = (h) => !used.has(h) && filled(h)
      && (!["acres", "lat", "lng"].includes(role) || numeric(h))
      && (!["name", "farm", "client", "crop"].includes(role) || !coords(h))
      && (role !== "coord" || coords(h));
    const exact = headers.find(h => ok(h) && def.exact.includes(norm(h)));
    const contains = exact ? null : headers.find(h => ok(h) && def.contains.some(c => norm(h).includes(c)) && !def.avoid.some(a => norm(h).includes(a)));
    const pick = exact || contains;
    if (pick) { map[role] = pick; used.add(pick); }
  }
  // A lone "x" / "y" pair only means coordinates in a table.
  if (map.lat && !map.lng) delete map.lat;
  if (map.lng && !map.lat) delete map.lng;
  return map;
}

// An ID is only worth matching on later if it's the system's own (a GUID or
// similar). Row numbers like 1, 2, 3 repeat between files and would pair the
// wrong fields.
function stableId(v) {
  const s = clean(v);
  return s && !/^\d{1,6}$/.test(s) && s.length >= 4 ? s : null;
}

export function parseNum(s) {
  const n = parseFloat(String(s ?? "").replace(/[$,%\s]/g, ""));
  return isNaN(n) ? null : n;
}

// "28.5, -97.4", but also the way maps and GPS units write it: "28.51°N, 97.42°W"
// or degrees-minutes-seconds "28°30'00.0"N 97°24'00.0"W". A hemisphere letter
// sets the sign (S and W are negative) and says which number is which. Anything
// that can't be read exactly gives null: no location beats a wrong one.
export function parseCoord(val) {
  const s = String(val ?? "").toUpperCase()
    .replace(/[()[\]]/g, " ").replace(/[−–]/g, "-")
    .replace(/[º˚]/g, "°").replace(/[′’‘]/g, "'").replace(/[″”“]|''/g, '"');
  const TOKEN = /\s*(?:(-?\d+(?:\.\d+)?)\s*([°'"])?|([NSEW])|([,;/|]))/y;
  const tokens = [];
  for (TOKEN.lastIndex = 0; TOKEN.lastIndex < s.length;) {
    const at = TOKEN.lastIndex;
    const m = TOKEN.exec(s);
    if (!m) { if (/^\s*$/.test(s.slice(at))) break; return null; }
    tokens.push(m[1] != null ? { num: parseFloat(m[1]), neg: m[1].startsWith("-"), mark: m[2] || "°" } : m[3] ? { hemi: m[3] } : { sep: true });
  }
  // Letters come either before every number ("N28.5 W97.4") or after it.
  const first = tokens.find(t => !t.sep);
  const prefix = !!first?.hemi;
  const comps = [];
  let cur = null;
  const open = () => { cur = { deg: null, min: null, sec: null, neg: false, hemi: null, closed: false }; comps.push(cur); };
  for (const t of tokens) {
    if (t.sep) { cur = null; continue; }
    if (t.hemi) {
      if (prefix) { open(); cur.hemi = t.hemi; }
      else if (cur && cur.deg != null && !cur.hemi) { cur.hemi = t.hemi; cur.closed = true; }
      else return null;
      continue;
    }
    if (t.mark === "°") {
      if (!cur || cur.closed || cur.deg != null) open();
      cur.deg = t.num; cur.neg = t.neg;
    } else {
      const k = t.mark === "'" ? "min" : "sec";
      if (!cur || cur.closed || cur.deg == null || cur[k] != null || t.neg || t.num >= 60) return null;
      if (k === "min" && cur.sec != null) return null;
      cur[k] = t.num;
    }
  }
  if (comps.length !== 2 || comps.some(c => c.deg == null)) return null;
  const value = (c) => {
    if ((c.min != null || c.sec != null) && !Number.isInteger(c.deg)) return null;
    const v = Math.abs(c.deg) + (c.min || 0) / 60 + (c.sec || 0) / 3600;
    if (c.hemi && c.neg) return null; // "-97°W": which did they mean?
    return c.neg || c.hemi === "S" || c.hemi === "W" ? -v : v;
  };
  const axis = (c) => c.hemi === "N" || c.hemi === "S" ? "lat" : c.hemi ? "lng" : null;
  const [a, b] = comps;
  const swap = axis(a) === "lng" || axis(b) === "lat";
  if (axis(a) && axis(a) === axis(b)) return null;
  const [la, ln] = swap ? [b, a] : [a, b];
  const lat = value(la), lng = value(ln);
  if (lat == null || lng == null) return null;
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0) ? { lat, lng } : null;
}

// Names that mean "this file is the boundary", not which field it is.
const GENERIC = /^(boundary|boundaries|field ?boundary|fieldboundary|bnd|perimeter|outline|polygon|shape|layer|export|fields?)$/i;
const tidyFileName = (s) => clean(String(s).replace(/[_]+/g, " ").replace(/\s*[-_ ]?(boundary|boundaries|bnd|perimeter)$/i, ""));

// Field records from a boundaries read. Deere, Case and Ag Leader exports often
// put each field in its own Client/Farm/Field folder with no names inside the
// file, so the folder path fills in whatever the columns don't.
export function recordsFromBoundaries(items, cols) {
  return items.map((it, i) => {
    const p = it.props || {};
    const path = (it.path || []).map(tidyFileName).filter(s => s && !GENERIC.test(s));
    const fsa = fsaRecord(p);
    let name = clean(cols.name ? p[cols.name] : "") || fsa?.name || path.at(-1) || `Field ${i + 1}`;
    // KML folders name the farm even when the placemark carries its own name.
    const folders = (it.folders || []).map(tidyFileName).filter(s => s && !GENERIC.test(s));
    let farm = clean(cols.farm ? p[cols.farm] : "") || fsa?.farm || folders.at(-1) || (cols.name ? "" : path.at(-2) || "");
    const client = clean(cols.client ? p[cols.client] : "") || folders.at(-2) || (cols.name ? "" : path.at(-3) || "");
    if (farm && norm(farm) === norm(name)) farm = "";
    return {
      key: `b${i}`,
      name, farm, client,
      extId: stableId(cols.id ? p[cols.id] : ""),
      crop:  clean(cols.crop ? p[cols.crop] : ""),
      acres: cols.acres ? parseNum(p[cols.acres]) : fsa?.acres ?? null,
      geometry: it.geometry,
      areaAcres: geoAcres(it.geometry),
      lat: null, lng: null,
    };
  });
}

// FSA Common Land Unit files: farm, tract and field numbers instead of names.
function fsaRecord(p) {
  const get = (...ks) => { for (const k of Object.keys(p)) if (ks.includes(norm(k))) return clean(p[k]); return ""; };
  const tract = get("tractnbr", "tractnumber", "tract"), clu = get("clunbr", "clunumber", "fieldnbr");
  if (!tract || !clu) return null;
  const farmNbr = get("farmnbr", "farmnumber");
  return { name: `T${tract} F${clu}`, farm: farmNbr ? `FSA Farm ${farmNbr}` : "", acres: parseNum(get("calcacres", "clucalcula", "gisacres")) };
}

export function recordsFromTable(rows, cols) {
  return rows.map((r, i) => {
    let lat = null, lng = null;
    if (cols.coord) { const c = parseCoord(r[cols.coord]); lat = c?.lat ?? null; lng = c?.lng ?? null; }
    else if (cols.lat && cols.lng) {
      lat = parseNum(r[cols.lat]); lng = parseNum(r[cols.lng]);
      if (lat == null || lng == null || Math.abs(lat) > 90 || Math.abs(lng) > 180) lat = lng = null;
    }
    return {
      key: `t${i}`,
      name: clean(cols.name ? r[cols.name] : ""),
      farm: clean(cols.farm ? r[cols.farm] : ""),
      client: clean(cols.client ? r[cols.client] : ""),
      extId: stableId(cols.id ? r[cols.id] : ""),
      crop: clean(cols.crop ? r[cols.crop] : ""),
      acres: cols.acres ? parseNum(r[cols.acres]) : null,
      geometry: null, areaAcres: null, lat, lng,
    };
  }).filter(r => r.name);
}

// One field drawn as several pieces (or listed once per piece) becomes one
// record with every piece in its boundary.
export function combinePieces(records) {
  const groups = new Map();
  for (const r of records) {
    const k = `${norm(r.client)}|${norm(r.farm)}|${norm(r.name)}|${r.extId || ""}`;
    if (!groups.has(k)) { groups.set(k, { ...r, pieces: 1, pieceAcres: r.acres != null ? [r.acres] : [] }); continue; }
    const g = groups.get(k);
    g.pieces++;
    if (g.geometry && r.geometry) {
      g.geometry = { type: "MultiPolygon", coordinates: [...polys(g.geometry), ...polys(r.geometry)] };
      g.areaAcres = (g.areaAcres || 0) + (r.areaAcres || 0);
    }
    if (r.acres != null) g.pieceAcres.push(r.acres);
    g.crop ||= r.crop; g.extId ||= r.extId;
  }
  return [...groups.values()].map(({ pieceAcres, ...g }) => {
    // Acres given per piece add up; the same number on every piece is the
    // field's total, repeated.
    if (pieceAcres.length > 1)
      g.acres = pieceAcres.every(a => a === pieceAcres[0]) ? pieceAcres[0] : Math.round(pieceAcres.reduce((t, a) => t + a, 0) * 1e4) / 1e4;
    return g;
  });
}
const polys = (g) => g.type === "Polygon" ? [g.coordinates] : g.coordinates;

// Acres inside a lng/lat polygon (spherical excess, close enough to show
// beside the number in the file; the database computes the stored value).
export function geoAcres(g) {
  if (!g) return null;
  const R = 6378137, rad = Math.PI / 180;
  const ringArea = (ring) => {
    let s = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      const [x1, y1] = ring[i], [x2, y2] = ring[i + 1];
      s += (x2 - x1) * rad * (2 + Math.sin(y1 * rad) + Math.sin(y2 * rad));
    }
    return Math.abs(s * R * R / 2);
  };
  const m2 = polys(g).reduce((t, p) => t + ringArea(p[0]) - p.slice(1).reduce((h, r) => h + ringArea(r), 0), 0);
  return Math.round(m2 / 4046.8564224 * 100) / 100;
}

// ── Matching ───────────────────────────────────────────────────────────────────
function levenshtein(a, b) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length];
}
const similar = (a, b) => { const x = norm(a), y = norm(b); const m = Math.max(x.length, y.length); return m ? (m - levenshtein(x, y)) / m : 1; };

// The names a record could go by in a library: "Dos Lagunas" on its own, and
// with its farm in front the way people often name fields by hand.
export const nameVariants = (r) => [r.name, ...(r.farm ? [`${r.farm} - ${r.name}`, `${r.farm} ${r.name}`, `${r.name} - ${r.farm}`, `${r.farm}-${r.name}`] : [])];

// For each record: { fieldId, how } where how is "id" | "name" | "suggested" | "new".
// A library field is matched to at most one record; a second claim on it is
// demoted to a suggestion so a person decides.
export function matchRecords(records, library) {
  const byExt = new Map(library.filter(f => f.fmid).map(f => [String(f.fmid), f]));
  const byName = new Map();
  for (const f of library) {
    const k = norm(f.name);
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(f);
  }
  const claimed = new Map();
  const result = {};
  for (const r of records) {
    let m = null;
    if (r.extId && byExt.has(r.extId)) m = { fieldId: byExt.get(r.extId).id, how: "id" };
    if (!m) {
      for (const v of nameVariants(r)) {
        const hits = (byName.get(norm(v)) || []).filter(f => !f.farm || !r.farm || norm(f.farm) === norm(r.farm) || v !== r.name);
        if (hits.length === 1) { m = { fieldId: hits[0].id, how: "name" }; break; }
      }
    }
    if (!m) {
      let best = null, score = 0;
      for (const f of library) {
        for (const v of nameVariants(r)) {
          const s = similar(v, f.name);
          if (s > score) { score = s; best = f; }
        }
      }
      m = best && score >= 0.8 ? { fieldId: best.id, how: "suggested" } : { fieldId: null, how: "new" };
    }
    if (m.fieldId != null) {
      if (claimed.has(m.fieldId)) m = { ...m, how: "suggested" };
      else claimed.set(m.fieldId, r.key);
    }
    result[r.key] = m;
  }
  return result;
}

// What importing this record onto `field` would change.
export function plannedChanges(r, field, opts) {
  if (!field) return null;
  const ch = [];
  if (r.geometry) {
    if (!field.boundary_geojson && !field.boundary) ch.push({ what: "boundary", label: "Add boundary" });
    else if (!opts.fillMissingOnly) ch.push({ what: "boundary", label: "Replace boundary" });
  }
  // A boundary never changes an existing field's acres unless asked: those
  // acres are what tickets and records use, and may be planted, not mapped.
  const newAcres = !r.geometry ? r.acres
    : !opts.updateAcres ? null
    : opts.acresFromBoundary || r.acres == null ? r.areaAcres : r.acres;
  if (newAcres != null && Math.abs((parseFloat(field.acres) || 0) - newAcres) >= 0.05)
    ch.push({ what: "acres", label: `Acres ${fmt(field.acres)} → ${fmt(newAcres)}${field.acres_edited_at ? " (replaces acres set by hand)" : ""}`, value: newAcres });
  // With crop years started, a crop goes to this year's plan; the field's crop only
  // changes when the crop is already marked Planted (then it's a correction).
  const cy = opts.cropYear;
  const row = cy ? cy.rowOf(field.id) : null;
  const toPlan = cy && row?.status !== "planted";
  if (r.crop && toPlan) {
    const seq = row?.status === "harvested" ? 2 : row?.seq || 1;
    const current = row?.status === "harvested" ? "" : row?.crop || "";
    if (!(row?.status === "harvested" && row.seq === 2) && opts.cropOf(r.crop) !== current)
      ch.push({ what: "plannedCrop", label: `${cy.year}${seq === 2 ? " 2nd" : ""} crop ${current || "not planned"} → ${opts.cropOf(r.crop)} (planned)`, value: opts.cropOf(r.crop), seq });
  } else if (r.crop && opts.cropOf(r.crop) !== (field.crop || ""))
    ch.push({ what: "crop", label: `Crop ${field.crop || "none"} → ${opts.cropOf(r.crop)}`, value: opts.cropOf(r.crop), seq: row?.seq });
  if (r.farm && clean(r.farm) !== clean(field.farm))
    ch.push({ what: "farm", label: field.farm ? `Farm ${field.farm} → ${r.farm}` : `Farm: ${r.farm}`, value: r.farm });
  if (r.lat != null && !r.geometry && (Math.abs((field.centroid_lat ?? 999) - r.lat) > 1e-5 || Math.abs((field.centroid_lng ?? 999) - r.lng) > 1e-5))
    ch.push({ what: "location", label: "Set location" });
  return ch;
}
const fmt = (n) => n == null || n === "" ? "—" : (Math.round(parseFloat(n) * 10) / 10).toString();

// Remembered column choices, keyed by the set of headers a system exports.
const MAP_KEY = "boomlog_import_columns";
export const headerSignature = (headers) => headers.map(norm).sort().join("|");
export function savedColumns(sig) {
  try { return JSON.parse(localStorage.getItem(MAP_KEY) || "{}")[sig] || null; } catch { return null; }
}
export function saveColumns(sig, cols) {
  try {
    const all = JSON.parse(localStorage.getItem(MAP_KEY) || "{}");
    all[sig] = cols;
    localStorage.setItem(MAP_KEY, JSON.stringify(all));
  } catch { /* private mode: just don't remember */ }
}

// Where the file came from, when it's recognizable — shown so people can see
// the importer understood it.
export function describeSource(read, headers) {
  const n = new Set(headers.map(norm));
  if (read.kind === "table") return "Spreadsheet";
  const src = read.items[0]?.source;
  if (src === "isoxml") return "ISOXML (John Deere, Case IH, Ag Leader & other displays)";
  if (src === "kml") return "Google Earth / KML";
  if (src === "geojson") return "GeoJSON";
  if (n.has("fldfmid")) return "FarmMobile shapefile";
  if (n.has("tractnbr") && n.has("clunbr")) return "FSA field (CLU) shapefile";
  return "Shapefile";
}
