import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ACCEPT, isImage, isPdf, knownUrls, signedUrls, uploadAttachment } from "./utils/attachments";

// Photos and files on a ticket or scouting observation.
//   <AttachmentPicker> — "Take photo" / "Add photo or map", thumbnails, remove.
//   <AttachmentStrip>  — view only (the cab, the scouting list).
// Tapping a thumbnail opens it full screen; a photo with GPS tags links to its spot on a map.

const fmtSize = (b) => !b ? "" : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
const fmtTaken = (s) => {
  if (!s) return "";
  const d = new Date(s);
  return isNaN(d) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) + " " +
    d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
};

function useUrls(items) {
  const paths = items.flatMap(a => [a.thumbPath, a.path]).filter(Boolean);
  const [fetched, setFetched] = useState({});
  const key = items.map(a => a.path).join("|");
  useEffect(() => {
    let live = true;
    if (!paths.length || paths.every(p => knownUrls([p])[p])) return;
    signedUrls(paths).then(u => { if (live) setFetched(u); }).catch(() => {});
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // What this device already knows (pictures just taken, remembered addresses) shows on
  // the first frame; anything else arrives from the fetch above.
  return { ...fetched, ...knownUrls(paths) };
}

function Tile({ a, url, theme, size, onOpen, onRemove, busy, preview }) {
  const label = isPdf(a) ? "PDF" : /tiff/.test(a.type || "") ? "TIFF" : "FILE";
  return (
    <div style={{ position: "relative", width: size, height: size, flex: "0 0 auto" }}>
      <button type="button" onClick={onOpen} disabled={busy} title={a.name}
        style={{ width: "100%", height: "100%", padding: 0, border: `1px solid ${theme.line}`, borderRadius: 10, overflow: "hidden",
          background: theme.fill, cursor: busy ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {busy ? (
          preview ? (
            <span style={{ position: "relative", width: "100%", height: "100%", display: "block" }}>
              <img src={preview} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", opacity: 0.55 }} />
              <span style={{ position: "absolute", left: 0, right: 0, bottom: 0, background: "rgba(0,0,0,0.55)", color: "#fff", fontSize: 10, fontWeight: 800, padding: "3px 0" }}>Uploading…</span>
            </span>
          ) : <span style={{ fontSize: 11, color: theme.mut, fontWeight: 700 }}>Uploading…</span>
        ) : isImage(a) && url ? (
          <img src={url} alt={a.name} loading="lazy" decoding="async" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        ) : (
          <span style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3, padding: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 800, color: theme.onGreen }}>{label}</span>
            <span style={{ fontSize: 9.5, color: theme.mut, maxWidth: size - 10, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.name}</span>
          </span>
        )}
      </button>
      {a.lat != null && !busy && (
        <span title="Has GPS location" style={{ position: "absolute", left: 4, bottom: 4, background: "rgba(0,0,0,0.6)", color: "#fff", borderRadius: 6, fontSize: 9.5, fontWeight: 800, padding: "1px 5px" }}>GPS</span>
      )}
      {onRemove && !busy && (
        <button type="button" onClick={onRemove} aria-label={`Remove ${a.name}`}
          style={{ position: "absolute", top: -7, right: -7, width: 24, height: 24, borderRadius: 999, border: `2px solid ${theme.card}`,
            background: theme.ink2, color: theme.card, fontSize: 14, lineHeight: 1, cursor: "pointer", padding: 0 }}>×</button>
      )}
    </div>
  );
}

function Viewer({ a, url, thumbUrl, onClose }) {
  const [fullLoaded, setFullLoaded] = useState(false);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const link = { color: "#fff", fontSize: 13, fontWeight: 700, background: "rgba(255,255,255,0.14)", borderRadius: 9, padding: "7px 12px", textDecoration: "none", whiteSpace: "nowrap" };
  return createPortal(
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 3000, background: "rgba(0,0,0,0.92)", display: "flex", flexDirection: "column" }}>
      <div onClick={e => e.stopPropagation()} style={{ display: "flex", alignItems: "center", gap: 8, padding: "calc(10px + env(safe-area-inset-top)) 12px 10px", color: "#fff" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.name}</div>
          <div style={{ fontSize: 11.5, opacity: 0.7 }}>{[fmtTaken(a.takenAt), fmtSize(a.size)].filter(Boolean).join(" · ")}</div>
        </div>
        {a.lat != null && <a href={`https://maps.google.com/?q=${a.lat},${a.lng}`} target="_blank" rel="noreferrer" style={link}>Map</a>}
        {url && <a href={url} target="_blank" rel="noreferrer" style={link}>Open</a>}
        <button type="button" onClick={onClose} aria-label="Close" style={{ ...link, border: "none", cursor: "pointer", fontSize: 18, padding: "4px 12px" }}>×</button>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: 8 }}>
        {isImage(a) && (url || thumbUrl) ? (
          // The small copy shows at once (it's already on the phone); the full one replaces it when it arrives.
          <span onClick={e => e.stopPropagation()} style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: "100%", height: "100%" }}>
            {thumbUrl && !fullLoaded && (
              <img src={thumbUrl} alt="" style={{ position: "absolute", maxWidth: "100%", maxHeight: "100%", width: a.width ? "100%" : undefined, height: a.width ? "100%" : undefined, objectFit: "contain", filter: "blur(1px)" }} />
            )}
            {url && <img src={url} alt={a.name} onLoad={() => setFullLoaded(true)} decoding="async"
              style={{ position: "relative", maxWidth: "100%", maxHeight: "100%", objectFit: "contain", opacity: fullLoaded || !thumbUrl ? 1 : 0 }} />}
            {thumbUrl && !fullLoaded && <span style={{ position: "absolute", bottom: 10, color: "#fff", fontSize: 12, fontWeight: 700, opacity: 0.8 }}>Loading full size…</span>}
          </span>
        ) : isPdf(a) && url ? (
          <iframe title={a.name} src={url} onClick={e => e.stopPropagation()} style={{ width: "100%", height: "100%", border: "none", background: "#fff", borderRadius: 8 }} />
        ) : (
          <div style={{ color: "#fff", textAlign: "center", fontSize: 14 }} onClick={e => e.stopPropagation()}>
            {url ? <>This file can't be previewed here.<br /><a href={url} target="_blank" rel="noreferrer" style={{ ...link, display: "inline-block", marginTop: 12 }}>Download</a></> : "Loading…"}
          </div>
        )}
      </div>
      <div style={{ height: "env(safe-area-inset-bottom)" }} />
    </div>,
    document.body
  );
}

export function AttachmentStrip({ items, theme, size = 72, onRemove, pending = [] }) {
  const list = items || [];
  const urls = useUrls(list);
  const [open, setOpen] = useState(null);
  if (!list.length && !pending.length) return null;
  return (
    <>
      <div style={{ display: "flex", gap: 9, flexWrap: "wrap", paddingTop: 7, paddingRight: 7 }}>
        {list.map((a, i) => (
          <Tile key={a.path} a={a} theme={theme} size={size} url={urls[a.thumbPath] || urls[a.path]}
            onOpen={() => setOpen(a)} onRemove={onRemove ? () => onRemove(i) : null} />
        ))}
        {pending.map(p => <Tile key={p.key} a={{ name: p.name }} theme={theme} size={size} busy preview={p.preview} />)}
      </div>
      {open && <Viewer a={open} url={urls[open.path]} thumbUrl={open.thumbPath ? urls[open.thumbPath] : null} onClose={() => setOpen(null)} />}
    </>
  );
}

// value: the list of entries; onChange(next). onBusyChange(true/false) while uploading,
// so the form can hold its Save button until every file is up.
export function AttachmentPicker({ value, onChange, orgId, kind, theme, isMobile, showToast, onBusyChange, hint }) {
  const list = value || [];
  const [pending, setPending] = useState([]);
  const cameraRef = useRef(null);
  const fileRef   = useRef(null);
  // Uploads finish one after another; each adds to the newest list, not the one
  // the upload started with.
  const listRef   = useRef(list);
  useEffect(() => { listRef.current = list; });

  useEffect(() => { onBusyChange?.(pending.length > 0); }, [pending.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async (files) => {
    const picked = [...(files || [])];
    if (!picked.length) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      showToast?.("No signal — photos need signal to upload. Try again when you have signal.");
      return;
    }
    // The picture shows straight away, dimmed, while it uploads.
    const jobs = picked.map((f, i) => ({ key: `${Date.now()}-${i}`, name: f.name || "photo", file: f,
      preview: /^image\/(jpeg|png|webp|gif)$/.test(f.type) ? URL.createObjectURL(f) : null }));
    setPending(p => [...p, ...jobs]);
    const one = async (job) => {
      try {
        const entry = await uploadAttachment(job.file, { orgId, kind });
        onChange([...listRef.current, entry]);
        listRef.current = [...listRef.current, entry];
      } catch (e) {
        showToast?.(`Couldn't upload ${job.name}: ${e?.message || "unknown error"}`);
      } finally {
        setPending(p => p.filter(x => x.key !== job.key));
        if (job.preview) URL.revokeObjectURL(job.preview);
      }
    };
    // Two at a time: faster than one by one, without choking a weak signal.
    const queue = [...jobs];
    await Promise.all([0, 1].map(async () => { while (queue.length) await one(queue.shift()); }));
  };

  const btn = {
    flex: isMobile ? 1 : "0 0 auto", display: "flex", alignItems: "center", justifyContent: "center", gap: 7,
    padding: isMobile ? "11px 12px" : "8px 14px", borderRadius: 11, border: `1.5px dashed ${theme.inputLine || theme.line}`,
    background: theme.card, color: theme.onGreen, fontSize: 13.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
  };
  return (
    <div>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" style={btn} onClick={() => cameraRef.current?.click()}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" />
          </svg>
          Take photo
        </button>
        <button type="button" style={btn} onClick={() => fileRef.current?.click()}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v4h16v-4" />
          </svg>
          Photo or map
        </button>
      </div>
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden
        onChange={e => { add(e.target.files); e.target.value = ""; }} />
      <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden
        onChange={e => { add(e.target.files); e.target.value = ""; }} />
      {hint && !list.length && !pending.length && <div style={{ fontSize: 11.5, color: theme.mut, marginTop: 6 }}>{hint}</div>}
      <AttachmentStrip items={list} pending={pending} theme={theme} onRemove={(i) => onChange(list.filter((_, j) => j !== i))} />
    </div>
  );
}
