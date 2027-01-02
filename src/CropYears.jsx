import { useMemo, useState } from "react";
import FieldMapPicker from "./FieldMapPicker";
import {
  STATUS_LABEL, startCropYear, setPlannedCrop, setCropStatus, syncFieldCrops, deleteSecondCrop,
  loadFieldCrops, fmtShortDate, cropYearIndex,
} from "./cropYearData.js";

// Crop years on the Fields screen: a summary card, "Start new crop year", and the crop
// plan (list or map, many fields at once: set a crop as Planned, then mark Planted).
//
// fields.crop only changes when a crop is marked Planted (or a Planted crop is
// corrected), so tickets keep using the crop that is actually in the ground.

const todayYMD = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const isFallow = (c) => /^fallow$/i.test(c || "");

export default function CropYears({
  theme, isMobile, ui, fields, setFieldLibrary, rows, setRows, idx, supabase, orgId,
  isOwner, orgCrops, traitsFor, showToast,
}) {
  const { cardT, sectionTitleT, labelT, noteT, softBtnT, badgeT, inp, pillBtn } = ui;
  const [planOpen, setPlanOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const year = idx.currentYear;

  const counts = useMemo(() => {
    const c = { none: 0, planned: 0, planted: 0, harvested: 0 };
    if (!idx.started) return c;
    for (const f of fields) {
      const r = idx.currentRow(f.id);
      if (!r || !r.crop) c.none++;
      else c[r.status]++;
    }
    return c;
  }, [fields, idx]);

  // After any write: reload the rows, then make fields.crop follow what's in the ground.
  const refresh = async (fieldIds) => {
    const { rows: next, error } = await loadFieldCrops(supabase, orgId);
    if (error) throw error;
    setRows(next);
    if (!fieldIds?.length) return;
    const changed = await syncFieldCrops(supabase, { orgId, fields, idx: cropYearIndex(next), fieldIds, traitsFor });
    if (Object.keys(changed).length)
      setFieldLibrary(fl => fl.map(f => changed[f.id] ? { ...f, ...changed[f.id] } : f));
  };

  if (!fields.length) return null;

  return (
    <>
      {!planOpen && (
        <div style={{ ...cardT, padding: isMobile ? "12px 14px" : "18px 20px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ ...sectionTitleT, marginBottom: 2 }}>Crop year{year ? ` ${year}` : ""}</div>
              <div style={{ fontSize: 12.5, color: theme.mut }}>
                {!idx.started ? "Crop years aren't set up yet." : [
                  counts.planted && `${counts.planted} planted`,
                  counts.planned && `${counts.planned} planned`,
                  counts.harvested && `${counts.harvested} harvested`,
                  counts.none && `${counts.none} not planned`,
                ].filter(Boolean).join(" · ")}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {idx.started && (
                <button type="button" onClick={() => setPlanOpen(true)}
                  style={{ ...softBtnT, background: theme.tintGreen, color: theme.onGreen }}>Crop plan</button>
              )}
              {isOwner && (
                <button type="button" onClick={() => setStartOpen(true)} style={softBtnT}>Start new crop year</button>
              )}
            </div>
          </div>
        </div>
      )}

      {planOpen && idx.started && (
        <CropPlan {...{ theme, isMobile, ui, fields, idx, supabase, orgId, isOwner, orgCrops, showToast, refresh }}
          onClose={() => setPlanOpen(false)} />
      )}

      {startOpen && (
        <StartYearDialog {...{ theme, isMobile, fields, idx, supabase, orgId, showToast, refresh, labelT, noteT, inp, softBtnT, badgeT, pillBtn }}
          onClose={() => setStartOpen(false)} onStarted={() => { setStartOpen(false); setPlanOpen(true); }} rows={rows} />
      )}
    </>
  );
}

// ── First crop year ───────────────────────────────────────────────────────────
// Shown while the Fields screen is still empty, so a new farm picks its year first and
// every field it then adds or imports is recorded under it.
export function FirstCropYear({ theme, isMobile, ui, onPick }) {
  const { cardT, sectionTitleT, noteT, softBtnT } = ui;
  const thisYear = new Date().getFullYear();
  const [busy, setBusy] = useState(false);
  const pick = async (year) => { setBusy(true); await onPick(year); setBusy(false); };
  return (
    <div style={{ ...cardT, padding: isMobile ? "14px" : "18px 20px" }}>
      <div style={{ ...sectionTitleT, marginBottom: 4 }}>First, which crop year is this?</div>
      <div style={{ ...noteT, marginBottom: 12 }}>
        The crop on each field you add will be saved under this year, so BoomLog can tell this
        year's crop from last year's. When the season turns over, use Start new crop year here.
      </div>
      <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
        {[thisYear, thisYear + 1].map(y => (
          <button key={y} type="button" disabled={busy} onClick={() => pick(y)}
            style={{ ...softBtnT, background: theme.tintGreen, color: theme.onGreen, padding: "11px 22px", fontSize: 15, fontWeight: 800 }}>{y}</button>
        ))}
      </div>
    </div>
  );
}

// ── Start new crop year ───────────────────────────────────────────────────────
function StartYearDialog({ theme, isMobile, fields, idx, supabase, orgId, showToast, refresh, labelT, noteT, inp, softBtnT, onClose, onStarted }) {
  const thisYear = new Date().getFullYear();
  const [yearText, setYearText] = useState(String(idx.started ? idx.currentYear + 1 : thisYear + 1));
  const [carry, setCarry] = useState(false);
  const year = parseInt(yearText, 10);
  const valid = year >= 1990 && year <= 2200 && (!idx.started || year > idx.currentYear);
  // Last year's crops, as they will be kept: rows for that year, else fields.crop.
  const prevCropOf = (f) => idx.cropIn(f.id, year - 1) || (f.crop || "").trim();
  const prevCrops = useMemo(() => {
    const n = {};
    for (const f of fields) { const c = prevCropOf(f); if (c) n[c] = (n[c] || 0) + 1; }
    return Object.entries(n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [fields, year]); // eslint-disable-line react-hooks/exhaustive-deps
  const [harvested, setHarvested] = useState(() => null); // null = default (all but Fallow)
  const harvestedSet = harvested ?? new Set(prevCrops.map(([c]) => c).filter(c => !isFallow(c)));
  const toggleHarvested = (c) => {
    const s = new Set(harvestedSet);
    if (s.has(c)) s.delete(c); else s.add(c);
    setHarvested(s);
  };
  const [busy, setBusy] = useState(false);
  const noCrop = fields.filter(f => !prevCropOf(f)).length;

  const go = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await startCropYear(supabase, { orgId, year, fields, idx, carry, harvestedCrops: [...harvestedSet] });
      await refresh(fields.map(f => f.id));
      showToast?.(`Crop year ${year} started.`, "success");
      onStarted();
    } catch (e) {
      showToast?.("Couldn't start the crop year: " + (e.message || e));
      setBusy(false);
    }
  };

  const radio = (on, label, sub, onClick) => (
    <label onClick={onClick} style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer", padding: "10px 12px", borderRadius: 11,
      border: `1.5px solid ${on ? theme.green : theme.line}`, background: on ? theme.tintGreen : theme.card }}>
      <input type="radio" checked={on} onChange={onClick} style={{ marginTop: 3 }} />
      <span><span style={{ display: "block", fontWeight: 700, color: theme.ink, fontSize: 14 }}>{label}</span>
        <span style={{ display: "block", fontSize: 12.5, color: theme.ink2, marginTop: 2 }}>{sub}</span></span>
    </label>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label="Start new crop year"
      onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }}
      style={{ position: "fixed", inset: 0, background: "rgba(10,20,14,0.5)", zIndex: 1000, display: "flex",
        alignItems: isMobile ? "flex-end" : "center", justifyContent: "center", padding: isMobile ? 0 : 20 }}>
      <div style={{ background: theme.card, color: theme.ink, width: "100%", maxWidth: 520, maxHeight: "90vh", overflowY: "auto",
        borderRadius: isMobile ? "20px 20px 0 0" : 18, padding: isMobile ? "18px 16px 24px" : "22px 24px", boxSizing: "border-box" }}>
        <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 4 }}>Start new crop year</div>
        <div style={{ ...noteT, marginBottom: 14 }}>
          Every field keeps {idx.started ? `its ${year - 1}` : "its current"} crop as its previous crop, so you can still pick
          “last year Cotton” fields for burndown and stalk sprays. Saved tickets aren't changed.
        </div>

        <label style={labelT}>Crop year</label>
        <input type="number" inputMode="numeric" value={yearText} onChange={e => setYearText(e.target.value.replace(/\D/g, "").slice(0, 4))}
          style={{ ...inp, width: 120, marginBottom: 4, fontSize: isMobile ? 16 : 14 }} />
        {!valid && <div style={{ fontSize: 12.5, color: theme.red || theme.amber, fontWeight: 700, marginBottom: 6 }}>
          {idx.started && year <= idx.currentYear ? `${idx.currentYear} is already started. Pick a later year.` : "Enter a year."}
        </div>}

        <div style={{ display: "flex", flexDirection: "column", gap: 8, margin: "14px 0" }}>
          {radio(!carry, "Start every field as Not planned", "Plan each field's new crop in the crop plan.", () => setCarry(false))}
          {radio(carry, `Plan ${valid ? year - 1 : "last year"}'s crop again`, "Each field starts with the same crop as Planned. Change the ones that rotate.", () => setCarry(true))}
        </div>

        {prevCrops.length > 0 && (<>
          <label style={labelT}>Harvested — count as Fallow until planting</label>
          <div style={{ ...noteT, marginBottom: 8 }}>
            Ticked crops are out of the ground. Their fields count as Fallow on new tickets until you mark the new crop Planted.
            Untick anything still standing (wheat, pasture, alfalfa).
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
            {prevCrops.map(([c, n]) => (
              <label key={c} style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 14, cursor: isFallow(c) ? "default" : "pointer",
                padding: "7px 10px", borderRadius: 9, background: theme.fill, color: isFallow(c) ? theme.mut : theme.ink }}>
                <input type="checkbox" disabled={isFallow(c)} checked={!isFallow(c) && harvestedSet.has(c)} onChange={() => toggleHarvested(c)} />
                <span style={{ fontWeight: 700 }}>{c}</span>
                <span style={{ color: theme.mut, fontSize: 12.5 }}>{n} field{n !== 1 ? "s" : ""}{isFallow(c) ? " · already Fallow" : ""}</span>
              </label>
            ))}
          </div>
        </>)}
        {noCrop > 0 && <div style={{ ...noteT, color: theme.mut, marginBottom: 12 }}>{noCrop} field{noCrop !== 1 ? "s have" : " has"} no crop to keep.</div>}

        <div style={{ display: "flex", gap: 9 }}>
          <button type="button" onClick={onClose} disabled={busy} style={{ ...softBtnT, flex: 1, padding: 13 }}>Cancel</button>
          <button type="button" onClick={go} disabled={!valid || busy}
            style={{ flex: 2, padding: 13, borderRadius: 11, border: "none", fontSize: 14.5, fontWeight: 800, fontFamily: "inherit",
              cursor: valid && !busy ? "pointer" : "default", background: valid ? theme.green : theme.fill, color: valid ? "#fff" : theme.mut }}>
            {busy ? "Starting…" : valid ? `Start ${year} for ${fields.length} fields` : "Start"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Crop plan ─────────────────────────────────────────────────────────────────
function CropPlan({ theme, isMobile, ui, fields, idx, supabase, orgId, isOwner, orgCrops, showToast, refresh, onClose }) {
  const { cardT, sectionTitleT, labelT, noteT, softBtnT, badgeT, inp, sel, pillBtn } = ui;
  const year = idx.currentYear;
  const [view, setView] = useState("list");
  const [q, setQ] = useState("");
  const [statusF, setStatusF] = useState("");
  const [prevF, setPrevF] = useState([]);
  const [farmF, setFarmF] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [crop, setCrop] = useState("");
  const [seq, setSeq] = useState(1);
  const [plantedOn, setPlantedOn] = useState(todayYMD());
  const [busy, setBusy] = useState(false);

  const statusOf = (f) => { const r = idx.currentRow(f.id); return !r || !r.crop ? "none" : r.status; };
  const prevCrops = [...new Set(fields.map(f => idx.prevCrop(f.id)).filter(Boolean))].sort();
  const farms = [...new Set(fields.map(f => f.farm).filter(Boolean))].sort();
  const cropChoices = [...new Set([...(orgCrops || []), ...fields.map(f => f.crop).filter(Boolean)])];

  const visible = fields.filter(f =>
    (!q.trim() || `${f.name} ${f.farm || ""}`.toLowerCase().includes(q.trim().toLowerCase())) &&
    (!statusF || statusOf(f) === statusF) &&
    (!prevF.length || prevF.includes(idx.prevCrop(f.id))) &&
    (!farmF.length || farmF.includes(f.farm || "")));
  const visibleIds = new Set(visible.map(f => f.id));
  const selIds = [...selected].filter(id => fields.some(f => f.id === id));
  const allVisibleOn = visible.length > 0 && visible.every(f => selected.has(f.id));
  const toggle = (id) => setSelected(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleIn = (setter, v) => setter(list => list.includes(v) ? list.filter(x => x !== v) : [...list, v]);

  const run = async (label, fn) => {
    if (!selIds.length || busy) return;
    setBusy(true);
    try {
      await fn();
      await refresh(selIds);
      showToast?.(label, "success");
    } catch (e) {
      showToast?.("Couldn't save: " + (e.message || e));
    }
    setBusy(false);
  };
  const n = selIds.length;
  const nf = `${n} field${n !== 1 ? "s" : ""}`;
  const assign = () => run(crop ? `${crop} planned on ${nf}.` : `Crop cleared on ${nf}.`,
    () => setPlannedCrop(supabase, { orgId, year, fieldIds: selIds, crop, seq, idx }));
  const plant = () => {
    const missing = selIds.filter(id => !idx.currentRow(id)?.crop).length;
    if (missing && !window.confirm(`${missing} of the selected fields have no crop planned and will be skipped. Continue?`)) return;
    run(`Marked planted on ${nf}.`, () => setCropStatus(supabase, { orgId, year, fieldIds: selIds, status: "planted", plantedOn, idx }));
  };
  const harvest = () => run(`Marked harvested on ${nf}.`,
    () => setCropStatus(supabase, { orgId, year, fieldIds: selIds, status: "harvested", idx }));
  const unplant = () => run(`Back to planned on ${nf}.`,
    () => setCropStatus(supabase, { orgId, year, fieldIds: selIds, status: "planned", idx }));
  const dropSecond = () => run(`2nd crop removed on ${nf}.`, () => deleteSecondCrop(supabase, { orgId, year, fieldIds: selIds }));
  const anySecond = selIds.some(id => idx.rowsIn(id, year).some(r => r.seq === 2));

  const STATUS = {
    none:      { label: "Not planned", bg: theme.fill,      fg: theme.mut },
    planned:   { label: "Planned",     bg: theme.tintBlue,  fg: theme.blue },
    planted:   { label: "Planted",     bg: theme.tintGreen, fg: theme.onGreen },
    harvested: { label: "Harvested",   bg: theme.tintAmber, fg: theme.amber },
  };
  const chip = (on, label, onClick, key) => (
    <button key={key ?? label} type="button" onClick={onClick}
      style={{ ...pillBtn(on), padding: isMobile ? "7px 11px" : "5px 11px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" }}>
      {label}</button>
  );
  const rowCrops = (f) => idx.rowsIn(f.id, year).filter(r => r.crop);

  // The map colors each field by this year's crop.
  const mapFields = useMemo(() => fields.map(f => ({ ...f, crop: idx.currentRow(f.id)?.crop || "" })), [fields, idx]);

  return (
    <div style={{ ...cardT, padding: isMobile ? "12px" : "18px 20px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 10 }}>
        <div style={{ ...sectionTitleT, marginBottom: 0 }}>Crop plan {year}</div>
        <div style={{ display: "flex", gap: 6 }}>
          <div style={{ display: "flex", background: theme.fill, borderRadius: 10, padding: 3 }}>
            {["list", "map"].map(v => (
              <button key={v} type="button" onClick={() => setView(v)} style={{ border: "none", borderRadius: 8, padding: "6px 12px", fontSize: 12.5, fontWeight: 700,
                cursor: "pointer", fontFamily: "inherit", background: view === v ? theme.card : "transparent", color: view === v ? theme.ink : theme.mut }}>
                {v === "list" ? "List" : "Map"}</button>
            ))}
          </div>
          <button type="button" onClick={onClose} style={softBtnT}>Done</button>
        </div>
      </div>
      <div style={{ ...noteT, marginBottom: 10 }}>
        Set a crop as Planned, then mark it Planted. A field counts as its new crop on tickets once it's Planted; until then it keeps
        its {idx.prevYear} crop{idx.hasPrevYear ? " (or Fallow, if that was marked harvested)" : ""}.
      </div>

      <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${fields.length} fields…`} aria-label="Search fields"
        style={{ ...inp, width: "100%", boxSizing: "border-box", marginBottom: 8, fontSize: isMobile ? 16 : 14 }} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
        {chip(!statusF, "All", () => setStatusF(""), "all")}
        {Object.entries(STATUS).map(([k, s]) => chip(statusF === k, s.label, () => setStatusF(statusF === k ? "" : k), k))}
      </div>
      {prevCrops.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6, alignItems: "center" }}>
          <span style={{ ...labelT, marginBottom: 0, marginRight: 2 }}>{idx.prevYear}</span>
          {prevCrops.map(c => chip(prevF.includes(c), c, () => toggleIn(setPrevF, c), `p-${c}`))}
        </div>
      )}
      {farms.length > 1 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6, alignItems: "center" }}>
          <span style={{ ...labelT, marginBottom: 0, marginRight: 2 }}>Farm</span>
          {farms.map(c => chip(farmF.includes(c), c, () => toggleIn(setFarmF, c), `f-${c}`))}
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "10px 0 8px" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13, fontWeight: 700, color: theme.ink2, cursor: "pointer" }}>
          <input type="checkbox" checked={allVisibleOn}
            onChange={() => setSelected(s => {
              const nx = new Set(s);
              if (allVisibleOn) visible.forEach(f => nx.delete(f.id)); else visible.forEach(f => nx.add(f.id));
              return nx;
            })} />
          Select {visible.length === fields.length ? "all" : `these ${visible.length}`}
        </label>
        {n > 0 && <span style={{ fontSize: 12.5, color: theme.mut }}>{nf} selected · {fields.filter(f => selected.has(f.id)).reduce((s, f) => s + (parseFloat(f.acres) || 0), 0).toFixed(1)} ac</span>}
        {n > 0 && <button type="button" onClick={() => setSelected(new Set())} style={{ marginLeft: "auto", background: "none", border: "none", color: theme.mut, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Clear</button>}
      </div>

      {view === "map" ? (
        <FieldMapPicker fields={mapFields} selectedFields={mapFields.filter(f => selected.has(f.id))}
          onAdd={f => toggle(f.id)} onRemove={id => toggle(id)} cropFilter="" filterIds={visibleIds} />
      ) : (
        <div style={{ maxHeight: isMobile ? "none" : 460, overflowY: isMobile ? "visible" : "auto", border: `1px solid ${theme.line}`, borderRadius: 12 }}>
          {visible.length === 0 && <div style={{ ...noteT, padding: 14 }}>No fields match.</div>}
          {visible.map(f => {
            const st = STATUS[statusOf(f)];
            const crops = rowCrops(f);
            const prev = idx.prevCrop(f.id);
            return (
              <label key={f.id} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: isMobile ? "11px 12px" : "8px 12px", cursor: "pointer",
                borderBottom: `1px solid ${theme.line}`, background: selected.has(f.id) ? theme.tintGreen : "transparent" }}>
                <input type="checkbox" checked={selected.has(f.id)} onChange={() => toggle(f.id)} style={{ marginTop: 3 }} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 700, color: theme.ink, fontSize: 14 }}>{f.name}</span>
                    {f.farm && <span style={{ fontSize: 12, color: theme.mut }}>{f.farm}</span>}
                    <span style={{ fontSize: 12, color: theme.mut }}>{(parseFloat(f.acres) || 0).toFixed(1)} ac</span>
                  </span>
                  <span style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginTop: 3, fontSize: 12.5 }}>
                    {prev && <span style={{ color: theme.mut }}>{idx.prevYear}: {prev} →</span>}
                    {crops.length ? crops.map(r => (
                      <span key={r.seq} style={{ display: "inline-flex", gap: 5, alignItems: "center" }}>
                        <span style={{ fontWeight: 700, color: theme.ink }}>{r.seq === 2 ? "2nd: " : ""}{r.crop}</span>
                        <span style={badgeT(STATUS[r.status].bg, STATUS[r.status].fg)}>{STATUS_LABEL[r.status]}{r.planted_on && r.status !== "planned" ? ` ${fmtShortDate(r.planted_on)}` : ""}</span>
                      </span>
                    )) : <span style={badgeT(st.bg, st.fg)}>{st.label}</span>}
                    {idx.fallowNow(f.id) && <span style={{ color: theme.mut }}>· Fallow on tickets</span>}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      )}

      {isOwner && n > 0 && (
        <div style={{ position: "sticky", bottom: isMobile ? 70 : 0, marginTop: 10, background: theme.card, border: `1.5px solid ${theme.green}`, borderRadius: 14,
          padding: "12px", display: "flex", flexDirection: "column", gap: 10, boxShadow: "0 8px 22px -10px rgba(0,0,0,0.35)", zIndex: 5 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: 13, fontWeight: 800, color: theme.ink }}>{nf}:</span>
            <select value={crop} onChange={e => setCrop(e.target.value)} style={{ ...sel, flex: isMobile ? "1 1 100%" : "0 1 200px", fontFamily: "inherit" }} aria-label="Crop">
              <option value="">— no crop (not planned) —</option>
              {cropChoices.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={seq} onChange={e => setSeq(Number(e.target.value))} style={{ ...sel, flex: isMobile ? "1 1 auto" : "0 0 auto", fontFamily: "inherit" }} aria-label="Which crop">
              <option value={1}>1st crop</option>
              <option value={2}>2nd crop (double-crop)</option>
            </select>
            <button type="button" onClick={assign} disabled={busy}
              style={{ ...softBtnT, background: theme.blue, color: "#fff" }}>{crop ? "Set as Planned" : "Clear crop"}</button>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input type="date" value={plantedOn} onChange={e => setPlantedOn(e.target.value)} aria-label="Planted on"
              style={{ ...inp, width: "auto", fontSize: isMobile ? 16 : 13.5, padding: "7px 9px" }} />
            <button type="button" onClick={plant} disabled={busy} style={{ ...softBtnT, background: theme.green, color: "#fff" }}>Mark Planted</button>
            <button type="button" onClick={harvest} disabled={busy} style={softBtnT}>Mark Harvested</button>
            <button type="button" onClick={unplant} disabled={busy} style={softBtnT}>Back to Planned</button>
            {anySecond && <button type="button" onClick={dropSecond} disabled={busy} style={softBtnT}>Remove 2nd crop</button>}
          </div>
          <div style={{ fontSize: 12, color: theme.mut }}>
            Marking Planted changes the field's crop for new tickets and resets its herbicide tolerances to that crop's defaults. Check tolerances on the field afterward.
          </div>
        </div>
      )}
    </div>
  );
}
