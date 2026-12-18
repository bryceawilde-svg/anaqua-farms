// Reads whatever a farm-management system exports into one shape the field
// importer works with:
//
//   { kind: "boundaries", items: [{ props, geometry, path, source }], notes }
//   { kind: "table",      headers, rows: [{ header: value }], notes }
//
// Boundaries: shapefiles (alone or zipped, many per zip, zips inside zips, any
// projection the .prj names), KML / KMZ, GeoJSON and ISOXML (TASKDATA.XML, the
// format John Deere, Case IH, Ag Leader and most displays share).
// Tables: CSV / TXT and Excel .xlsx.
import JSZip from "jszip";
import * as shapefile from "shapefile";
import proj4 from "proj4";
import { parseCSV } from "../utils/csv";

const ext = (name) => (name.toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || "";
const base = (name) => name.split("/").pop().replace(/\.[^.]+$/, "");

export async function readImportFile(file) {
  const e = ext(file.name);
  if (e === "csv" || e === "txt") return tableFromRows(parseCSV(await file.text()), file.name);
  if (e === "xlsx") return tableFromRows(await readXlsx(await file.arrayBuffer()), file.name);
  if (e === "xls") throw new Error("Old .xls files can't be read. In Excel, Save As → .xlsx or .csv and drop that.");
  if (e === "kml") return boundaries(readKml(await file.text(), file.name));
  if (e === "geojson" || e === "json") return boundaries(readGeoJson(await file.text(), file.name));
  if (e === "xml") return boundaries(readIsoXml({ [file.name]: await file.text() }));
  if (e === "shp") {
    return boundaries(await readShapefile({ shp: await file.arrayBuffer() }, file.name, []));
  }
  if (e === "zip" || e === "kmz") {
    const zip = await JSZip.loadAsync(file);
    const notes = [];
    const items = await readZip(zip, "", notes, 0);
    if (items.kind === "table") return items;
    if (!items.length) throw new Error("Nothing to import was found in that zip. It needs field boundaries (shapefile, KML, ISOXML) or a CSV.");
    return { kind: "boundaries", items, notes };
  }
  throw new Error("That kind of file can't be imported. Use a boundary export (.zip, .shp, .kml, .kmz, .geojson, TASKDATA.XML) or a spreadsheet (.csv, .xlsx).");
}

function boundaries(items) {
  if (!items.length) throw new Error("No field boundaries were found in that file.");
  return { kind: "boundaries", items, notes: [] };
}

function tableFromRows(rows, name) {
  const all = rows.map(r => r.map(c => String(c ?? "").trim()));
  // Some exports put a report title, date or grower line above the header
  // ("Climate FieldView - Field Report, Exported 12/18/2026"). The header is the
  // first row about as wide as the widest of the top rows.
  const filled = (r) => r.filter(Boolean).length;
  const widest = Math.max(0, ...all.slice(0, 20).map(filled));
  const hi = all.findIndex(r => filled(r) >= Math.max(2, Math.ceil(widest * 0.6)));
  if (hi < 0 || hi === all.length - 1) throw new Error(`${name} needs a header row and at least one row of data.`);
  const raw = all[hi];
  const seen = {};
  const headers = raw.map((h, i) => {
    let k = h || `Column ${i + 1}`;
    if (seen[k]) k = `${k} (${++seen[k]})`; else seen[k] = 1;
    return k;
  });
  const out = all.slice(hi + 1)
    .filter(r => r.some(Boolean))
    .map(r => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ""])));
  return { kind: "table", headers, rows: out, notes: [] };
}

// ── Zip: walk every entry, nested zips included ────────────────────────────────
async function readZip(zip, prefix, notes, depth) {
  const files = Object.values(zip.files).filter(f => !f.dir && !/(^|\/)(__MACOSX|\.)/.test(f.name));
  const items = [];

  // Shapefiles: group the side files by path without extension.
  const shp = {};
  for (const f of files) {
    const e = ext(f.name);
    if (["shp", "dbf", "prj", "cpg"].includes(e)) {
      const key = f.name.replace(/\.[^.]+$/, "");
      (shp[key] ||= {})[e] = f;
    }
  }
  for (const [key, parts] of Object.entries(shp)) {
    if (!parts.shp) continue;
    const buf = {
      shp: await parts.shp.async("arraybuffer"),
      dbf: parts.dbf ? await parts.dbf.async("arraybuffer") : null,
      prj: parts.prj ? await parts.prj.async("string") : null,
      cpg: parts.cpg ? (await parts.cpg.async("string")).trim() : null,
    };
    const path = (prefix + key).split("/").filter(Boolean);
    items.push(...await readShapefile(buf, key, path, notes));
  }

  for (const f of files) {
    const e = ext(f.name);
    const path = (prefix + f.name.replace(/\.[^.]+$/, "")).split("/").filter(Boolean);
    if (e === "kml") items.push(...readKml(await f.async("string"), f.name, path.slice(0, -1)));
    else if (e === "geojson") items.push(...readGeoJson(await f.async("string"), f.name, path));
    else if ((e === "zip" || e === "kmz") && depth < 4) {
      const inner = await JSZip.loadAsync(await f.async("arraybuffer"));
      const got = await readZip(inner, prefix + f.name.replace(/\.[^.]+$/, "") + "/", notes, depth + 1);
      if (Array.isArray(got)) items.push(...got);
    }
  }

  // ISOXML: every .XML in the folder that holds TASKDATA.XML (external files
  // such as PFD00001.XML sit beside it).
  const taskdata = files.filter(f => /(^|\/)taskdata\.xml$/i.test(f.name));
  for (const td of taskdata) {
    const dir = td.name.slice(0, td.name.length - "taskdata.xml".length);
    const xmls = {};
    for (const f of files) {
      if (f.name.startsWith(dir) && !f.name.slice(dir.length).includes("/") && ext(f.name) === "xml")
        xmls[f.name] = await f.async("string");
    }
    items.push(...readIsoXml(xmls));
  }

  // A zip of spreadsheets only: import the first one as a table.
  if (!items.length && depth === 0) {
    const sheet = files.find(f => ["csv", "txt"].includes(ext(f.name))) || files.find(f => ext(f.name) === "xlsx");
    if (sheet) {
      const rows = ext(sheet.name) === "xlsx"
        ? await readXlsx(await sheet.async("arraybuffer"))
        : parseCSV(await sheet.async("string"));
      return tableFromRows(rows, sheet.name);
    }
  }
  return items;
}

// ── Shapefile ──────────────────────────────────────────────────────────────────
async function readShapefile({ shp, dbf, prj, cpg }, name, path, notes = []) {
  const encoding = cpg && /utf-?8/i.test(cpg) ? "utf-8" : cpg ? cpg.toLowerCase() : "utf-8";
  let source;
  try { source = await shapefile.open(shp, dbf || undefined, { encoding }); }
  catch { source = await shapefile.open(shp, dbf || undefined); }
  const feats = [];
  for (let r = await source.read(); !r.done; r = await source.read()) feats.push(r.value);

  let project = null;
  if (prj && !isWgs84(prj)) {
    try { project = proj4(prj, "WGS84").forward; }
    catch { throw new Error(`${base(name)}: its map projection couldn't be read, so the boundaries can't be placed.`); }
  }
  const out = [];
  let skippedOther = 0;
  for (const f of feats) {
    if (!f.geometry || !/Polygon$/.test(f.geometry.type)) { skippedOther++; continue; }
    let g = f.geometry;
    if (project) g = mapCoords(g, ([x, y]) => project([x, y]));
    out.push({ props: f.properties || {}, geometry: g, path, source: "shapefile" });
  }
  if (out.length && !prj && !looksLikeLngLat(out[0].geometry))
    throw new Error(`${base(name)}: the .prj file is missing, and the coordinates aren't latitude/longitude, so the boundaries can't be placed. Export again with the .prj included.`);
  if (out.length && !looksLikeLngLat(out[0].geometry))
    throw new Error(`${base(name)}: the boundaries came out somewhere off the map. The projection in its .prj may be wrong.`);
  if (skippedOther && !out.length) notes.push(`${base(name)}: skipped — lines or points, not field boundaries.`);
  return out;
}

const isWgs84 = (wkt) => /^GEOGCS\[/i.test(wkt.trim()) && /WGS[_ ]?(19)?84|D_WGS_1984|NAD[_ ]?(19)?83/i.test(wkt);

function looksLikeLngLat(g) {
  let ok = true;
  mapCoords(g, ([x, y]) => { if (!(Math.abs(x) <= 180 && Math.abs(y) <= 90)) ok = false; return [x, y]; });
  return ok;
}

export function mapCoords(g, fn) {
  const ring = (r) => r.map(p => { const [x, y] = fn(p); return [x, y]; });
  if (g.type === "Polygon") return { type: "Polygon", coordinates: g.coordinates.map(ring) };
  if (g.type === "MultiPolygon") return { type: "MultiPolygon", coordinates: g.coordinates.map(p => p.map(ring)) };
  return g;
}

// ── KML / KMZ ──────────────────────────────────────────────────────────────────
function readKml(text, name, path = []) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const out = [];
  const byTag = (el, tag) => Array.from(el.getElementsByTagName(tag));
  const child = (el, tag) => Array.from(el.children).find(c => c.localName === tag);
  for (const pm of byTag(doc, "Placemark")) {
    const polys = byTag(pm, "Polygon").map(p => {
      const ringOf = (wrap) => {
        const c = wrap && byTag(wrap, "coordinates")[0];
        if (!c) return null;
        return c.textContent.trim().split(/\s+/).map(t => t.split(",").map(Number)).filter(a => a.length >= 2 && !isNaN(a[0]) && !isNaN(a[1])).map(([x, y]) => [x, y]);
      };
      const outer = ringOf(byTag(p, "outerBoundaryIs")[0]);
      const holes = byTag(p, "innerBoundaryIs").map(ringOf).filter(Boolean);
      return outer && outer.length >= 4 ? [outer, ...holes] : null;
    }).filter(Boolean);
    if (!polys.length) continue;
    const props = {};
    const nm = child(pm, "name");
    if (nm) props.Name = nm.textContent.trim();
    for (const d of byTag(pm, "Data")) props[d.getAttribute("name")] = byTag(d, "value")[0]?.textContent.trim() ?? "";
    for (const d of byTag(pm, "SimpleData")) props[d.getAttribute("name")] = d.textContent.trim();
    // The folders a placemark sits in usually name the grower and farm.
    const folders = [];
    for (let p = pm.parentElement; p; p = p.parentElement) {
      if (p.localName === "Folder") { const n = child(p, "name"); if (n) folders.unshift(n.textContent.trim()); }
    }
    out.push({
      props, path: [...path, ...folders, props.Name || base(name)], source: "kml", folders,
      geometry: polys.length === 1 ? { type: "Polygon", coordinates: polys[0] } : { type: "MultiPolygon", coordinates: polys },
    });
  }
  return out;
}

// ── GeoJSON ────────────────────────────────────────────────────────────────────
function readGeoJson(text, name, path = []) {
  const j = JSON.parse(text);
  const feats = j.type === "FeatureCollection" ? j.features : j.type === "Feature" ? [j] : [{ type: "Feature", properties: {}, geometry: j }];
  return feats
    .filter(f => f?.geometry && /Polygon$/.test(f.geometry.type))
    .map(f => ({ props: f.properties || {}, geometry: f.geometry, path: path.length ? path : [base(name)], source: "geojson" }));
}

// ── ISOXML (ISO 11783-10) ──────────────────────────────────────────────────────
// CTR = customer (grower), FRM = farm, PFD = partfield (the field). A PFD's
// boundary is a PLN of type 1; its LSG line strings are type 1 (outer) and 2
// (holes), each a list of PNT with C = latitude, D = longitude.
function readIsoXml(xmls) {
  const els = { CTR: [], FRM: [], PFD: [] };
  for (const text of Object.values(xmls)) {
    const doc = new DOMParser().parseFromString(text, "application/xml");
    for (const tag of Object.keys(els)) els[tag].push(...Array.from(doc.getElementsByTagName(tag)));
  }
  const ctr = Object.fromEntries(els.CTR.map(e => [e.getAttribute("A"), e.getAttribute("B") || ""]));
  const frm = Object.fromEntries(els.FRM.map(e => [e.getAttribute("A"), { name: e.getAttribute("B") || "", ctr: e.getAttribute("I") }]));
  const out = [];
  for (const pfd of els.PFD) {
    const polys = [];
    for (const pln of Array.from(pfd.children).filter(c => c.tagName === "PLN" && c.getAttribute("A") === "1")) {
      const rings = Array.from(pln.children).filter(c => c.tagName === "LSG").map(lsg => ({
        type: lsg.getAttribute("A"),
        pts: Array.from(lsg.children).filter(c => c.tagName === "PNT")
          .map(p => [parseFloat(p.getAttribute("D")), parseFloat(p.getAttribute("C"))])
          .filter(([x, y]) => !isNaN(x) && !isNaN(y)),
      })).filter(r => r.pts.length >= 3);
      const close = (pts) => (pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) ? pts : [...pts, pts[0]];
      const outer = rings.filter(r => r.type === "1");
      const holes = rings.filter(r => r.type === "2");
      outer.forEach((o, i) => polys.push([close(o.pts), ...(i === 0 ? holes.map(h => close(h.pts)) : [])]));
    }
    if (!polys.length) continue;
    const farm = frm[pfd.getAttribute("F")];
    const props = {
      Field: pfd.getAttribute("C") || "",
      Farm: farm?.name || "",
      Client: ctr[pfd.getAttribute("E")] || ctr[farm?.ctr] || "",
      Acres: pfd.getAttribute("D") ? (parseFloat(pfd.getAttribute("D")) / 4046.8564224).toFixed(2) : "",
    };
    out.push({
      props, path: [props.Client, props.Farm, props.Field].filter(Boolean), source: "isoxml",
      geometry: polys.length === 1 ? { type: "Polygon", coordinates: polys[0] } : { type: "MultiPolygon", coordinates: polys },
    });
  }
  return out;
}

// ── Excel .xlsx (first sheet) ──────────────────────────────────────────────────
async function readXlsx(buf) {
  const zip = await JSZip.loadAsync(buf);
  const read = async (p) => zip.file(p) ? zip.file(p).async("string") : null;
  const parse = (t) => new DOMParser().parseFromString(t, "application/xml");
  const tags = (el, tag) => Array.from(el.getElementsByTagName(tag));

  let sheetPath = "xl/worksheets/sheet1.xml";
  const wb = await read("xl/workbook.xml");
  const rels = await read("xl/_rels/workbook.xml.rels");
  if (wb && rels) {
    const first = tags(parse(wb), "sheet")[0];
    const rid = first?.getAttribute("r:id") || first?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    const rel = tags(parse(rels), "Relationship").find(r => r.getAttribute("Id") === rid);
    if (rel) {
      const t = rel.getAttribute("Target").replace(/^\//, "");
      sheetPath = t.startsWith("xl/") ? t : "xl/" + t;
    }
  }
  const ssText = await read("xl/sharedStrings.xml");
  const shared = ssText ? tags(parse(ssText), "si").map(si => tags(si, "t").map(t => t.textContent).join("")) : [];
  const sheet = await read(sheetPath);
  if (!sheet) throw new Error("That Excel file has no sheet to read.");

  const colIdx = (ref) => {
    const letters = ref.replace(/\d+/g, "");
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };
  const rows = [];
  for (const row of tags(parse(sheet), "row")) {
    const r = [];
    for (const c of tags(row, "c")) {
      const t = c.getAttribute("t");
      const v = tags(c, "v")[0]?.textContent ?? "";
      let val;
      if (t === "s") val = shared[parseInt(v, 10)] ?? "";
      else if (t === "inlineStr") val = tags(c, "t").map(x => x.textContent).join("");
      else val = v;
      const ref = c.getAttribute("r");
      r[ref ? colIdx(ref) : r.length] = val;
    }
    rows.push(Array.from(r, v => v ?? ""));
  }
  return rows;
}

// A spreadsheet only (CSV, TXT or Excel), as raw rows of cells.
export async function readTableRows(file) {
  const e = ext(file.name);
  if (e === "xlsx") return readXlsx(await file.arrayBuffer());
  if (e === "xls") throw new Error("Old .xls files can't be read. In Excel, Save As → .xlsx or .csv and drop that.");
  return parseCSV(await file.text());
}
