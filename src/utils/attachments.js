import { supabase } from "../supabaseClient";

// Photos and files attached to tickets and scouting observations, kept in the private
// "attachments" bucket under <org_id>/<kind>/<id>-<name>. A row stores a list of
// entries: { path, thumbPath, name, type, size, width, height, lat, lng, takenAt, addedAt }.

export const BUCKET = "attachments";
export const MAX_BYTES = 50 * 1024 * 1024;      // matches the bucket limit
const MAX_SIDE   = 4096;                        // keeps drone-map detail, shrinks phone photos
const THUMB_SIDE = 480;
export const ACCEPT = "image/*,application/pdf,.pdf,.tif,.tiff";

export const isImage = (a) => /^image\/(jpeg|png|webp|heic|heif)$/.test(a?.type || "");
export const isPdf   = (a) => a?.type === "application/pdf";

// ── EXIF: GPS position and capture time from a JPEG ────────────────────────────────
// Drone stills and most phone photos carry them. Read from the original file, since
// redrawing the image on a canvas drops the tags.
export async function readExif(file) {
  try {
    if (!/jpe?g$/i.test(file.type.split("/")[1] || "")) return {};
    const buf = await file.slice(0, 256 * 1024).arrayBuffer();
    const v = new DataView(buf);
    if (v.getUint16(0) !== 0xffd8) return {};
    let off = 2;
    while (off + 4 < v.byteLength) {
      const marker = v.getUint16(off);
      const len = v.getUint16(off + 2);
      if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) return parseTiff(v, off + 10);
      if ((marker & 0xff00) !== 0xff00) break;
      off += 2 + len;
    }
  } catch { /* unreadable tags: attach without them */ }
  return {};
}

function parseTiff(v, start) {
  const little = v.getUint16(start) === 0x4949;
  const u16 = (o) => v.getUint16(start + o, little);
  const u32 = (o) => v.getUint32(start + o, little);
  const ifd = (o) => {
    const tags = {};
    const n = u16(o);
    for (let i = 0; i < n; i++) {
      const e = o + 2 + i * 12;
      tags[u16(e)] = { type: u16(e + 2), count: u32(e + 4), at: e + 8 };
    }
    return tags;
  };
  const rational = (o) => u32(o) / (u32(o + 4) || 1);
  const ascii = (t) => {
    const o = t.count > 4 ? u32(t.at) : t.at;
    let s = "";
    for (let i = 0; i < t.count - 1; i++) s += String.fromCharCode(v.getUint8(start + o + i));
    return s;
  };
  const out = {};
  const ifd0 = ifd(u32(4));
  if (ifd0[0x8769]) {
    const ex = ifd(u32(ifd0[0x8769].at));
    const dt = ex[0x9003] || ifd0[0x0132];
    if (dt) {
      const m = ascii(dt).match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
      if (m) out.takenAt = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
    }
  }
  if (ifd0[0x8825]) {
    const g = ifd(u32(ifd0[0x8825].at));
    const dms = (t) => { const o = u32(t.at); return rational(o) + rational(o + 8) / 60 + rational(o + 16) / 3600; };
    if (g[2] && g[4]) {
      let lat = dms(g[2]), lng = dms(g[4]);
      if (g[1] && String.fromCharCode(v.getUint8(start + g[1].at)) === "S") lat = -lat;
      if (g[3] && String.fromCharCode(v.getUint8(start + g[3].at)) === "W") lng = -lng;
      if (isFinite(lat) && isFinite(lng) && (lat || lng)) { out.lat = +lat.toFixed(6); out.lng = +lng.toFixed(6); }
    }
  }
  return out;
}

// ── Resize ─────────────────────────────────────────────────────────────────────────
async function drawScaled(file, maxSide) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d").drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const blob = await new Promise(r => c.toBlob(r, "image/jpeg", maxSide === THUMB_SIDE ? 0.7 : 0.86));
  return { blob, width: w, height: h };
}

const safeName = (n) => (n || "file").replace(/[^\w.-]+/g, "_").slice(-80);

// Uploads one picked file and returns its list entry. Photos are re-encoded as JPEG
// (at most 4096 px on the long side) with a small thumbnail beside them; PDFs and
// TIFFs (drone maps) go up as they are.
export async function uploadAttachment(file, { orgId, kind }) {
  if (!orgId) throw new Error("No farm selected");
  if (file.size > MAX_BYTES) throw new Error(`${file.name} is over 50 MB`);
  const id = (crypto.randomUUID?.() || String(Date.now()) + Math.random().toString(16).slice(2));
  const base = `${orgId}/${kind}/${id}`;
  const exif = await readExif(file);
  const entry = { name: file.name || "photo.jpg", addedAt: new Date().toISOString(), ...exif };

  let body = file, type = file.type || "application/octet-stream";
  let thumb = null;
  const decodable = /^image\/(jpeg|png|webp|heic|heif)$/.test(type) || (!type && /\.(jpe?g|png)$/i.test(file.name));
  if (decodable) {
    try {
      const full = await drawScaled(file, MAX_SIDE);
      body = full.blob; type = "image/jpeg";
      entry.width = full.width; entry.height = full.height;
      thumb = (await drawScaled(file, THUMB_SIDE)).blob;
    } catch { /* the browser can't decode it (e.g. HEIC off Safari): upload the original */ }
  } else if (/\.tiff?$/i.test(file.name)) {
    type = "image/tiff";
  }

  const fileName = type === "image/jpeg" && decodable ? entry.name.replace(/\.[^.]+$/, "") + ".jpg" : entry.name;
  const path = `${base}-${safeName(fileName)}`;
  const up = await supabase.storage.from(BUCKET).upload(path, body, { contentType: type, upsert: false });
  if (up.error) throw up.error;
  entry.path = path; entry.type = type; entry.size = body.size;

  if (thumb) {
    const thumbPath = `${base}-thumb.jpg`;
    const t = await supabase.storage.from(BUCKET).upload(thumbPath, thumb, { contentType: "image/jpeg", upsert: false });
    if (!t.error) entry.thumbPath = thumbPath;
  }
  return entry;
}

// Signed URLs, an hour long, cached for the session so lists don't refetch them.
const urlCache = new Map();
export async function signedUrls(paths) {
  const now = Date.now();
  const need = [...new Set(paths.filter(p => p && !(urlCache.get(p)?.exp > now)))];
  if (need.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(need, 3600);
    (data || []).forEach(d => { if (d.signedUrl) urlCache.set(d.path, { url: d.signedUrl, exp: now + 55 * 60 * 1000 }); });
  }
  return Object.fromEntries(paths.filter(Boolean).map(p => [p, urlCache.get(p)?.url || null]));
}

// tickets.attachments may arrive as JSON text from older code paths.
export function attachmentList(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") { try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch { return []; } }
  return [];
}
