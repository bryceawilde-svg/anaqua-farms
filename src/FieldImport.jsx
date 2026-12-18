import { useImperativeHandle, useMemo, useRef, useState } from "react";
import BoundaryAssignMap from "./BoundaryAssignMap";
import { readImportFile } from "./import/readers";
import {
  ROLE_LABELS, detectColumns, recordsFromBoundaries, recordsFromTable, combinePieces,
  matchRecords, plannedChanges, headerSignature, savedColumns, saveColumns, describeSource,
} from "./import/fields";

const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const ACCEPT = ".zip,.kmz,.kml,.shp,.geojson,.json,.xml,.csv,.txt,.xlsx";

// One importer for every field file: boundaries or spreadsheets, from any system.
// Read → (columns, only if they couldn't be worked out) → review → import.
// Nothing is written until the review's Import button.
//
// `ref` gets { pickFile(), takeFile(file) } so other buttons (the phone's add
// sheet, the empty state) can start an import.
export default function FieldImport({
  ref, theme, isMobile, ui, fieldLibrary, setFieldLibrary, supabase, orgId, userId,
  orgCrops, saveOrgCrops, cropsList, showToast, showDrop = true,
  cropYear = null, // { year, rowOf(fieldId) } once crop years are started; onCropRows() reloads them
  onCropRows,
}) {
  const fileRef = useRef(null);
  const [stage, setStage] = useState("idle"); // idle | reading | review | importing | done
  const [error, setError] = useState("");
  const [read, setRead] = useState(null);      // readers.js result
  const [fileName, setFileName] = useState("");
  const [cols, setCols] = useState({});
  const [showCols, setShowCols] = useState(false);
  const [rowState, setRowState] = useState({}); // key → { action: new|update|skip, fieldId, confirmed }
  const [cropMap, setCropMap] = useState({});
  const [prefixFarm, setPrefixFarm] = useState(false);
  const [fillMissingOnly, setFillMissingOnly] = useState(false);
  const [acresFromBoundary, setAcresFromBoundary] = useState(true);
  const [updateAcres, setUpdateAcres] = useState(false);
  const [filter, setFilter] = useState("all");
  const [view, setView] = useState("list");
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);

  const { cardT, sectionTitleT, labelT, sel, noteT, softBtnT, badgeT, addBtnT, toggleCardT } = ui;

  const headers = useMemo(() => !read ? [] : read.kind === "table"
    ? read.headers
    : [...new Set(read.items.flatMap(i => Object.keys(i.props || {})))], [read]);

  const records = useMemo(() => {
    if (!read) return [];
    const recs = read.kind === "table" ? recordsFromTable(read.rows, cols) : recordsFromBoundaries(read.items, cols);
    return combinePieces(recs);
  }, [read, cols]);

  const libById = useMemo(() => new Map(fieldLibrary.map(f => [f.id, f])), [fieldLibrary]);
  const knownCrops = useMemo(() => [...new Set([...(orgCrops || []), ...(cropsList || [])])], [orgCrops, cropsList]);
  const cropOf = (raw) => {
    if (!raw) return "";
    if (cropMap[raw] !== undefined) return cropMap[raw];
    return knownCrops.find(c => c.toLowerCase() === raw.toLowerCase()) || raw;
  };
  const unknownCrops = [...new Set(records.map(r => r.crop).filter(Boolean))]
    .filter(c => !knownCrops.some(k => k.toLowerCase() === c.toLowerCase()));

  const start = (recs, library) => {
    const m = matchRecords(recs, library);
    const st = {};
    for (const r of recs) {
      const x = m[r.key];
      st[r.key] = x.fieldId == null
        ? { action: "new", fieldId: null, confirmed: true, how: "new" }
        : { action: "update", fieldId: x.fieldId, confirmed: x.how !== "suggested", how: x.how };
    }
    setRowState(st);
  };

  const takeFile = async (file) => {
    if (!file) return;
    setError(""); setStage("reading"); setFileName(file.name); setResult(null);
    try {
      const r = await readImportFile(file);
      const hs = r.kind === "table" ? r.headers : [...new Set(r.items.flatMap(i => Object.keys(i.props || {})))];
      const sample = (r.kind === "table" ? r.rows : r.items.map(i => i.props || {})).slice(0, 25);
      const remembered = savedColumns(headerSignature(hs));
      const c = remembered || detectColumns(hs, sample, { boundaries: r.kind !== "table" });
      const recs = combinePieces(r.kind === "table" ? recordsFromTable(r.rows, c) : recordsFromBoundaries(r.items, c));
      if (r.kind === "table" && !c.name) {
        setRead(r); setCols(c); setShowCols(true); setRowState({}); setStage("review");
        return;
      }
      if (!recs.length) throw new Error("No fields were found in that file.");
      setRead(r); setCols(c); setShowCols(false); setCropMap({}); setFilter("all"); setView("list");
      // Farm in front of new names when this library already names fields that
      // way, or when the file repeats a field name across farms.
      const dashed = fieldLibrary.filter(f => / - /.test(f.name)).length;
      const names = recs.map(x => norm(x.name));
      const repeats = new Set(names).size < names.length;
      setPrefixFarm(recs.some(x => x.farm) && (repeats || (fieldLibrary.length > 0 && dashed / fieldLibrary.length >= 0.3)));
      setFillMissingOnly(false);
      setAcresFromBoundary(!c.acres);
      setUpdateAcres(false);
      start(recs, fieldLibrary);
      setStage("review");
    } catch (e) {
      setError(e.message || String(e)); setStage("idle");
    }
  };

  useImperativeHandle(ref, () => ({ pickFile: () => fileRef.current?.click(), takeFile }));

  const setColumn = (role, header) => {
    const next = { ...cols };
    if (header) next[role] = header; else delete next[role];
    setCols(next);
    const recs = combinePieces(read.kind === "table" ? recordsFromTable(read.rows, next) : recordsFromBoundaries(read.items, next));
    start(recs, fieldLibrary);
  };

  const reset = () => {
    setStage("idle"); setRead(null); setRowState({}); setError(""); setResult(null); setProgress(null);
  };

  const opts = { fillMissingOnly, acresFromBoundary, updateAcres, cropOf, cropYear };
  const newName = (r) => prefixFarm && r.farm && !norm(r.name).startsWith(norm(r.farm)) ? `${r.farm} - ${r.name}` : r.name;

  // Per-row status for the review: what will happen and whether it needs a look.
  const rows = records.map(r => {
    const s = rowState[r.key] || { action: "skip" };
    const field = s.action === "update" ? libById.get(s.fieldId) : null;
    const changes = s.action === "update" ? plannedChanges(r, field, opts) : [];
    let status;
    if (s.action === "skip") status = "skip";
    else if (s.action === "new") status = "new";
    else if (!s.confirmed) status = "check";
    else status = changes.length ? "update" : "same";
    const clash = s.action === "new" && fieldLibrary.some(f => norm(f.name) === norm(newName(r)));
    return { r, s, field, changes, status, clash };
  });
  const count = (st) => rows.filter(x => x.status === st).length;
  const toCheck = count("check");
  const work = rows.filter(x => x.status === "new" || x.status === "update");

  const runImport = async () => {
    setStage("importing");
    const failed = [];
    let created = 0, updated = 0;
    const inserts = [];
    const cropRows = []; // this year's crop for each field (crop years)
    const cropRow = (fieldId, crop, seq, status) => cropYear && crop &&
      cropRows.push({ org_id: orgId, field_id: fieldId, crop_year: cropYear.year, seq: seq || 1, crop, status });
    const total = work.length;
    let done = 0;
    for (const { r, s, field, changes } of work) {
      setProgress({ done, total });
      try {
        const crop = cropOf(r.crop);
        if (s.action === "new") {
          const extra = {};
          if (r.farm) extra.farm = r.farm;
          if (crop) extra.crop = crop;
          if (r.geometry) {
            const { data: id, error } = await supabase.rpc("create_field_with_boundary", {
              p_fmid: r.extId, p_name: newName(r), p_geojson: JSON.stringify(r.geometry), p_org_id: orgId, p_user_id: userId,
            });
            if (error) throw error;
            if (!acresFromBoundary && r.acres != null) extra.acres = r.acres;
            if (Object.keys(extra).length) {
              const { error: e2 } = await supabase.from("fields").update(extra).eq("id", id).eq("org_id", orgId);
              if (e2) throw e2;
            }
            cropRow(id, crop, 1, "planted");
            created++;
          } else {
            inserts.push({
              name: newName(r), acres: r.acres ?? 0, crop, traits: [], fmid: r.extId, ...extra,
              ...(r.lat != null ? { centroid_lat: r.lat, centroid_lng: r.lng } : {}),
              org_id: orgId, user_id: userId,
            });
          }
        } else {
          const patch = {};
          const boundary = changes.find(c => c.what === "boundary");
          if (boundary) {
            const { error } = await supabase.rpc("update_field_boundary", {
              p_id: field.id, p_fmid: r.extId || field.fmid || null, p_geojson: JSON.stringify(r.geometry), p_org_id: orgId,
            });
            if (error) throw error;
          } else if (r.extId && !field.fmid) patch.fmid = r.extId;
          for (const c of changes) {
            if (c.what === "acres") { patch.acres = c.value; patch.acres_edited_at = null; patch.acres_before_edit = null; }
            if (c.what === "crop") { patch.crop = c.value; cropRow(field.id, c.value, c.seq, "planted"); }
            if (c.what === "plannedCrop") cropRow(field.id, c.value, c.seq, "planned");
            if (c.what === "farm") patch.farm = c.value;
            if (c.what === "location") { patch.centroid_lat = r.lat; patch.centroid_lng = r.lng; }
          }
          if (Object.keys(patch).length) {
            const { error } = await supabase.from("fields").update(patch).eq("id", field.id).eq("org_id", orgId);
            if (error) throw error;
          }
          updated++;
        }
      } catch (e) {
        failed.push(`${r.name}: ${e.message}`);
      }
      done++;
    }
    if (inserts.length) {
      setProgress({ done, total });
      const { data: added, error } = await supabase.from("fields").insert(inserts).select("id, crop");
      if (error) failed.push(`${inserts.length} field${inserts.length > 1 ? "s" : ""} without boundaries: ${error.message}`);
      else {
        created += inserts.length;
        for (const f of added || []) cropRow(f.id, f.crop, 1, "planted");
      }
    }
    if (cropRows.length) {
      const { error } = await supabase.from("field_crops").upsert(cropRows, { onConflict: "field_id,crop_year,seq" });
      if (error) failed.push(`${cropYear.year} crops: ${error.message}`);
    }
    if (cropYear) await onCropRows?.();
    const { data: refreshed } = await supabase.from("fields").select("*, boundary_geojson, boundary_acres").order("name");
    if (refreshed) setFieldLibrary(refreshed.map(x => ({ ...x, traits: x.traits || [] })));

    const newCrops = [...new Set(work.map(x => cropOf(x.r.crop)).filter(Boolean))]
      .filter(c => !(orgCrops || []).includes(c));
    if (newCrops.length && saveOrgCrops) await saveOrgCrops([...(orgCrops || []), ...newCrops]);
    saveColumns(headerSignature(headers), cols);

    setResult({ created, updated, unchanged: count("same"), skipped: count("skip"), failed, newCrops });
    setProgress(null);
    setStage("done");
    if (!failed.length) showToast?.(`✓ ${created} added, ${updated} updated.`, "success");
  };

  // ── Rendering ────────────────────────────────────────────────────────────────
  const STATUS = {
    new:    { label: "New",        bg: theme.tintBlue,  fg: theme.blue },
    update: { label: "Update",     bg: theme.tintGreen, fg: theme.onGreen },
    check:  { label: "Check match", bg: theme.tintAmber, fg: theme.amber },
    same:   { label: "No change",  bg: theme.fill,      fg: theme.mut },
    skip:   { label: "Skip",       bg: theme.fill,      fg: theme.mut },
  };
  const input = (
    <input ref={fileRef} type="file" accept={ACCEPT} style={{ display: "none" }}
      onChange={e => { takeFile(e.target.files[0]); e.target.value = ""; }} />
  );

  if (stage === "idle" || stage === "reading") {
    if (!showDrop && stage === "idle" && !error) return input;
    return (
      <div style={{ ...cardT, padding: isMobile ? "12px" : "18px 20px" }}>
        {input}
        <div style={sectionTitleT}>Import fields</div>
        <div
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); takeFile(e.dataTransfer.files[0]); }}
          onClick={() => stage === "idle" && fileRef.current?.click()}
          role="button" tabIndex={0}
          onKeyDown={e => { if (e.key === "Enter" || e.key === " ") fileRef.current?.click(); }}
          style={{ border: `2px dashed ${theme.dash}`, borderRadius: 14, padding: isMobile ? "22px 14px" : "28px 20px",
            textAlign: "center", background: theme.fieldTint, cursor: "pointer",
            display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
          {stage === "reading" ? (
            <span style={{ color: theme.onGreen, fontWeight: 700 }}>Reading {fileName}…</span>
          ) : (<>
            <div style={{ width: 52, height: 52, borderRadius: 16, background: theme.tintGreen, color: theme.onGreen, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 2 }}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4M8 8l4-4 4 4"/><path d="M4 14v4a2 2 0 002 2h12a2 2 0 002-2v-4"/></svg>
            </div>
            <div style={{ fontSize: 16, fontWeight: 800, color: theme.ink }}>{isMobile ? "Tap to choose a file" : "Drop a file here, or click to browse"}</div>
            <div style={{ fontSize: 13, color: theme.ink2, maxWidth: 470, lineHeight: 1.45 }}>
              Export your fields from John Deere Operations Center, Climate FieldView, Case IH, Ag Leader, FarmMobile or the FSA,
              and drop the file in as is. Boundaries, farm, crop and acres come across, and you'll see every change before anything is saved.
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: 4, flexWrap: "wrap", justifyContent: "center" }}>
              {["Shapefile .zip", "ISOXML", "KML / KMZ", "GeoJSON", "Excel", "CSV"].map(x => (
                <span key={x} style={{ background: theme.card, border: `1px solid ${theme.line}`, color: theme.ink2, borderRadius: 7, padding: "3px 9px", fontSize: 11, fontWeight: 700 }}>{x}</span>
              ))}
            </div>
          </>)}
        </div>
        {error && <div role="alert" style={{ color: theme.red, fontSize: 13, marginTop: 10, lineHeight: 1.4 }}>{error}</div>}
      </div>
    );
  }

  if (stage === "done" && result) {
    return (
      <div style={{ ...cardT, padding: isMobile ? "14px" : "18px 20px" }}>
        {input}
        <div style={sectionTitleT}>Import finished</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <span style={badgeT(theme.tintBlue, theme.blue)}>{result.created} added</span>
          <span style={badgeT(theme.tintGreen, theme.onGreen)}>{result.updated} updated</span>
          {result.unchanged > 0 && <span style={badgeT(theme.fill, theme.mut)}>{result.unchanged} already up to date</span>}
          {result.skipped > 0 && <span style={badgeT(theme.fill, theme.mut)}>{result.skipped} skipped</span>}
        </div>
        {result.newCrops.length > 0 && <div style={{ ...noteT, marginBottom: 10 }}>Added to your crop list: {result.newCrops.join(", ")}.</div>}
        {result.failed.length > 0 && (
          <div role="alert" style={{ background: theme.tintRed, color: theme.red, borderRadius: 10, padding: "10px 12px", fontSize: 12.5, marginBottom: 12, lineHeight: 1.45 }}>
            <strong>{result.failed.length} couldn't be saved:</strong>
            {result.failed.slice(0, 8).map((f, i) => <div key={i}>{f}</div>)}
            {result.failed.length > 8 && <div>…and {result.failed.length - 8} more.</div>}
          </div>
        )}
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={reset} style={{ ...addBtnT(), flex: 1, minHeight: 44, fontSize: 14 }}>Done</button>
          <button onClick={() => { reset(); setTimeout(() => fileRef.current?.click(), 0); }} style={{ ...softBtnT, minHeight: 44 }}>Import another file</button>
        </div>
      </div>
    );
  }

  // ── Review ───────────────────────────────────────────────────────────────────
  const setRow = (key, patch) => setRowState(p => ({ ...p, [key]: { ...p[key], ...patch } }));
  const chooseFor = (key, v) => {
    if (v === "__new__") setRow(key, { action: "new", fieldId: null, confirmed: true });
    else if (v === "__skip__") setRow(key, { action: "skip", confirmed: true });
    else setRow(key, { action: "update", fieldId: Number(v), confirmed: true });
  };
  const confirmAll = () => setRowState(p => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, { ...v, confirmed: true }])));
  const isBoundaries = read?.kind === "boundaries";
  const shown = rows
    .filter(x => filter === "all" || x.status === filter)
    .sort((a, b) => (a.status === "check" ? 0 : 1) - (b.status === "check" ? 0 : 1));
  const sortedLib = [...fieldLibrary].sort((a, b) => a.name.localeCompare(b.name));
  const roles = isBoundaries ? ["name", "farm", "client", "id", "crop", "acres"] : ["name", "farm", "client", "id", "crop", "acres", "coord", "lat", "lng"];

  const chip = (key, label, n) => (
    <button key={key} onClick={() => setFilter(key)} style={{
      border: "none", borderRadius: 999, padding: "6px 11px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
      background: filter === key ? theme.ink : theme.fill, color: filter === key ? theme.card : theme.ink2,
    }}>{label} {n}</button>
  );

  const mapFeatures = isBoundaries ? records.map(r => ({ type: "Feature", geometry: r.geometry, properties: { FLD_FMID: r.key, FLD_NM: r.name, FARM_NM: r.farm } })) : [];
  const mapMatches = Object.fromEntries(rows.map(({ r, s }) => [r.key, {
    status: s.action === "new" || s.action === "skip" ? "unmatched" : s.how === "suggested" ? "suggested" : "auto",
    fieldId: s.action === "new" ? "__new__" : s.fieldId, confirmed: s.confirmed,
  }]));

  return (
    <div style={{ ...cardT, padding: isMobile ? "12px" : "18px 20px" }}>
      {input}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10, marginBottom: 10 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ ...sectionTitleT, marginBottom: 2 }}>Review import</div>
          <div style={{ fontSize: 12.5, color: theme.mut, overflow: "hidden", textOverflow: "ellipsis" }}>
            {records.length} field{records.length === 1 ? "" : "s"} · {describeSource(read, headers)} · {fileName}
          </div>
        </div>
        <button onClick={reset} style={{ ...softBtnT, flexShrink: 0 }}>Cancel</button>
      </div>

      {(read.notes || []).map((n, i) => <div key={i} style={{ ...noteT, color: theme.mut, marginBottom: 6 }}>{n}</div>)}

      {/* Columns: worked out automatically; open to correct. */}
      <div style={{ background: theme.fill, borderRadius: 12, padding: "10px 12px", marginBottom: 12 }}>
        <button onClick={() => setShowCols(v => !v)} aria-expanded={showCols} style={{
          background: "none", border: "none", padding: 0, cursor: "pointer", width: "100%", display: "flex",
          justifyContent: "space-between", alignItems: "center", gap: 8, fontFamily: "inherit", textAlign: "left", color: theme.ink }}>
          <span style={{ fontSize: 13, minWidth: 0 }}>
            <strong>Columns read: </strong>
            <span style={{ color: theme.ink2 }}>
              {roles.filter(k => cols[k]).map(k => `${ROLE_LABELS[k]} ← ${cols[k]}`).join(" · ")
                || (isBoundaries ? "names taken from the file's folders" : "none yet — pick the field name column")}
            </span>
          </span>
          <span style={{ color: theme.mut, fontSize: 12, fontWeight: 700, flexShrink: 0 }}>{showCols ? "Done" : "Change"}</span>
        </button>
        {showCols && (
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr 1fr", gap: 10, marginTop: 10 }}>
            {roles.map(role => (
              <label key={role} style={{ display: "block" }}>
                <span style={labelT}>{ROLE_LABELS[role]}{role === "name" && !isBoundaries ? " *" : ""}</span>
                <select value={cols[role] || ""} onChange={e => setColumn(role, e.target.value)} style={{ ...sel, fontSize: 16 }}>
                  <option value="">{role === "name" && isBoundaries ? "— from folder / file names —" : "— not in this file —"}</option>
                  {headers.map(h => {
                    const ex = (read.kind === "table" ? read.rows[0]?.[h] : read.items[0]?.props?.[h]);
                    return <option key={h} value={h}>{h}{ex != null && ex !== "" ? ` (e.g. ${String(ex).slice(0, 24)})` : ""}</option>;
                  })}
                </select>
              </label>
            ))}
          </div>
        )}
      </div>

      {!records.length ? (
        <div style={{ ...noteT, marginBottom: 12 }}>Pick the column that holds the field names to see what will be imported.</div>
      ) : (<>
        {unknownCrops.length > 0 && (
          <div style={{ background: theme.tintAmber, borderRadius: 12, padding: "10px 12px", marginBottom: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: theme.amber, marginBottom: 8 }}>
              {unknownCrops.length === 1 ? "A crop name isn't in your list" : `${unknownCrops.length} crop names aren't in your list`} — match each one, or keep it as a new crop.
            </div>
            {unknownCrops.map(raw => (
              <div key={raw} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
                <span style={{ fontWeight: 700, color: theme.ink, fontSize: 13, minWidth: 90 }}>{raw}</span>
                <span style={{ color: theme.amber }}>→</span>
                <select value={cropMap[raw] ?? raw} onChange={e => setCropMap(m => ({ ...m, [raw]: e.target.value }))}
                  style={{ ...sel, fontSize: 16, flex: 1, minWidth: 180, padding: "6px 8px" }}>
                  <option value={raw}>Add "{raw}" as a new crop</option>
                  <option value="">Leave crop blank</option>
                  {knownCrops.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
          {records.some(r => r.farm) && (
            <label style={toggleCardT(prefixFarm, theme.green, theme.tintGreen, { fontSize: 13, fontWeight: 600, color: theme.ink, padding: "9px 12px" })}>
              <input type="checkbox" checked={prefixFarm} onChange={e => setPrefixFarm(e.target.checked)} style={{ width: 18, height: 18, margin: 0, accentColor: theme.green }} />
              <span>Put the farm in front of new field names <span style={{ color: theme.mut, fontWeight: 500 }}>(e.g. "{newNameExample(records)}")</span></span>
            </label>
          )}
          {isBoundaries && (<>
            <label style={toggleCardT(fillMissingOnly, theme.green, theme.tintGreen, { fontSize: 13, fontWeight: 600, color: theme.ink, padding: "9px 12px" })}>
              <input type="checkbox" checked={fillMissingOnly} onChange={e => setFillMissingOnly(e.target.checked)} style={{ width: 18, height: 18, margin: 0, accentColor: theme.green }} />
              Keep boundaries fields already have — only add missing ones
            </label>
            {cols.acres && (
              <label style={toggleCardT(acresFromBoundary, theme.green, theme.tintGreen, { fontSize: 13, fontWeight: 600, color: theme.ink, padding: "9px 12px" })}>
                <input type="checkbox" checked={acresFromBoundary} onChange={e => setAcresFromBoundary(e.target.checked)} style={{ width: 18, height: 18, margin: 0, accentColor: theme.green }} />
                <span>Measure acres from the boundary <span style={{ color: theme.mut, fontWeight: 500 }}>(off: use the file's "{cols.acres}")</span></span>
              </label>
            )}
            {rows.some(x => x.s.action === "update") && (
              <label style={toggleCardT(updateAcres, theme.green, theme.tintGreen, { fontSize: 13, fontWeight: 600, color: theme.ink, padding: "9px 12px" })}>
                <input type="checkbox" checked={updateAcres} onChange={e => setUpdateAcres(e.target.checked)} style={{ width: 18, height: 18, margin: 0, accentColor: theme.green }} />
                <span>Also change acres on fields you already have <span style={{ color: theme.mut, fontWeight: 500 }}>(off: keep their acres, just add the boundary)</span></span>
              </label>
            )}
          </>)}
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {chip("all", "All", rows.length)}
            {count("check") > 0 && chip("check", "Check", count("check"))}
            {count("new") > 0 && chip("new", "New", count("new"))}
            {count("update") > 0 && chip("update", "Update", count("update"))}
            {count("same") > 0 && chip("same", "No change", count("same"))}
            {count("skip") > 0 && chip("skip", "Skip", count("skip"))}
          </div>
          {isBoundaries && (
            <div style={{ display: "flex", background: theme.fill, borderRadius: 10, padding: 3, gap: 2 }}>
              {["list", "map"].map(v => (
                <button key={v} onClick={() => setView(v)} style={{ padding: "5px 14px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", border: "none", borderRadius: 8, fontFamily: "inherit",
                  background: view === v ? theme.card : "transparent", color: view === v ? theme.ink : theme.mut }}>{v === "list" ? "List" : "Map"}</button>
              ))}
            </div>
          )}
        </div>

        {toCheck > 0 && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap",
            background: theme.tintAmber, color: theme.amber, borderRadius: 10, padding: "9px 12px", marginBottom: 10, fontSize: 13, fontWeight: 600 }}>
            <span>{toCheck} close name match{toCheck === 1 ? "" : "es"} — check {toCheck === 1 ? "it's" : "they're"} the right field.</span>
            <button onClick={confirmAll} style={{ ...softBtnT, background: theme.card, color: theme.amber }}>They're all right</button>
          </div>
        )}

        {view === "map" && isBoundaries ? (
          <div style={{ marginBottom: 12 }}>
            <BoundaryAssignMap features={mapFeatures} matches={mapMatches} fieldLibrary={fieldLibrary}
              onAssign={(key, fieldId) => chooseFor(key, fieldId === "__new__" ? "__new__" : fieldId)} />
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12, maxHeight: isMobile ? "none" : 520, overflowY: isMobile ? "visible" : "auto" }}>
            {shown.map(({ r, s, changes, status, clash }) => {
              const st = STATUS[status];
              const sub = [r.client, r.farm, cropOf(r.crop), r.acres != null ? `${r.acres} ac` : r.areaAcres != null ? `${r.areaAcres} ac mapped` : null, r.pieces > 1 ? `${r.pieces} pieces` : null].filter(Boolean).join(" · ");
              return (
                <div key={r.key} style={{ border: `1.5px solid ${status === "check" ? theme.amber : theme.line}`, borderRadius: 12, padding: "9px 11px",
                  background: theme.card, opacity: status === "skip" || status === "same" ? 0.6 : 1 }}>
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: theme.ink }}>{r.name}</div>
                      {sub && <div style={{ fontSize: 12, color: theme.mut }}>{sub}</div>}
                    </div>
                    <span style={badgeT(st.bg, st.fg)}>{st.label}</span>
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 7, flexWrap: isMobile ? "wrap" : "nowrap" }}>
                    <select aria-label={`What to do with ${r.name}`}
                      value={s.action === "new" ? "__new__" : s.action === "skip" ? "__skip__" : String(s.fieldId)}
                      onChange={e => chooseFor(r.key, e.target.value)}
                      style={{ ...sel, fontSize: 16, padding: "7px 9px", flex: 1, minWidth: 0 }}>
                      <option value="__new__">Add as a new field{s.action === "new" ? ` — "${newName(r)}"` : ""}</option>
                      <option value="__skip__">Don't import</option>
                      <optgroup label="Update an existing field">
                        {sortedLib.map(f => <option key={f.id} value={f.id}>{f.name}{f.farm ? ` (${f.farm})` : ""}</option>)}
                      </optgroup>
                    </select>
                    {status === "check" && (
                      <button onClick={() => setRow(r.key, { confirmed: true })} style={{ ...softBtnT, background: theme.tintAmber, color: theme.amber }}>Right field</button>
                    )}
                  </div>
                  {(changes.length > 0 || clash) && (
                    <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 7 }}>
                      {changes.map((c, i) => <span key={i} style={{ ...badgeT(theme.fill, theme.ink2), fontWeight: 600 }}>{c.label}</span>)}
                      {clash && <span style={badgeT(theme.tintRed, theme.red)}>A field with this name already exists</span>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </>)}

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button disabled={!work.length || toCheck > 0 || stage === "importing"} onClick={runImport}
          style={{ ...addBtnT(!!work.length && !toCheck && stage !== "importing"), flex: 1, minHeight: 46, fontSize: 14 }}>
          {stage === "importing"
            ? `Importing… ${progress ? `${progress.done} of ${progress.total}` : ""}`
            : !work.length ? "Nothing to change"
            : `Import — ${[count("new") && `add ${count("new")}`, count("update") && `update ${count("update")}`].filter(Boolean).join(", ")}`}
        </button>
      </div>
      {toCheck > 0 && <div style={{ fontSize: 12, color: theme.mut, marginTop: 6 }}>Check the amber rows first.</div>}
    </div>
  );
}

function newNameExample(records) {
  const r = records.find(x => x.farm) || records[0];
  return r ? `${r.farm} - ${r.name}` : "";
}
