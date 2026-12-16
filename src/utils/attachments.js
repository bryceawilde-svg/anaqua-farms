import { supabase } from "../supabaseClient";

// Photos and files attached to tickets and scouting observations, kept in the private
// "attachments" bucket under <org_id>/<kind>/<id>-<name>. A row stores a list of
// entries: { path, thumbPath, name, type, size, width, height, lat, lng, takenAt, addedAt }.

export const BUCKET = "attachments";
export const MAX_BYTES = 50 * 1024 * 1024;      // matches the bucket limit
const MAP_SIDE   = 4096;                        // drone maps and other very large images keep their detail
const PHOTO_SIDE = 2560;                        // phone photos: plenty to zoom, a fraction of the upload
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
// Decodes the picture once and draws both sizes from it (decoding a 12 MP photo is the
// slow part on a phone).
function drawFrom(bmp, maxSide, quality) {
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d").drawImage(bmp, 0, 0, w, h);
  return new Promise(r => c.toBlob(b => r({ blob: b, width: w, height: h }), "image/jpeg", quality));
}

// Pictures shown from this device while (and after) they upload, so nothing waits on
// the network: path → blob: URL.
const localUrls = new Map();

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
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      const big = Math.max(bmp.width, bmp.height) > 4100;          // drone map, panorama
      const full = await drawFrom(bmp, big ? MAP_SIDE : PHOTO_SIDE, 0.85);
      thumb = (await drawFrom(bmp, THUMB_SIDE, 0.7)).blob;
      bmp.close?.();
      body = full.blob; type = "image/jpeg";
      entry.width = full.width; entry.height = full.height;
    } catch { /* the browser can't decode it (e.g. HEIC off Safari): upload the original */ }
  } else if (/\.tiff?$/i.test(file.name)) {
    type = "image/tiff";
  }

  const fileName = type === "image/jpeg" && decodable ? entry.name.replace(/\.[^.]+$/, "") + ".jpg" : entry.name;
  const path = `${base}-${safeName(fileName)}`;
  const thumbPath = thumb ? `${base}-thumb.jpg` : null;
  // Both at once rather than one after the other.
  const [up, t] = await Promise.all([
    supabase.storage.from(BUCKET).upload(path, body, { contentType: type, upsert: false }),
    thumb ? supabase.storage.from(BUCKET).upload(thumbPath, thumb, { contentType: "image/jpeg", upsert: false }) : null,
  ]);
  if (up.error) throw up.error;
  entry.path = path; entry.type = type; entry.size = body.size;
  if (thumb && !t?.error) entry.thumbPath = thumbPath;
  if (type.startsWith("image/") && type !== "image/tiff") {
    localUrls.set(path, URL.createObjectURL(body));
    if (entry.thumbPath) localUrls.set(thumbPath, URL.createObjectURL(thumb));
  }
  return entry;
}

// Signed URLs last a day and are remembered on the device, so a photo keeps the same
// address between visits and the phone (and the app's offline cache) can reuse the
// copy it already downloaded instead of fetching it again.
const URL_SECONDS = 24 * 3600;
const STORE_KEY = "boomlog.attachmentUrls";
const urlCache = new Map();
try {
  const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
  const now = Date.now();
  for (const [p, v] of Object.entries(saved)) if (v?.exp > now) urlCache.set(p, v);
} catch { /* storage unavailable: just fetch */ }
const persist = () => {
  try {
    const now = Date.now();
    const keep = [...urlCache.entries()].filter(([, v]) => v.exp > now).slice(-400);
    localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch { /* full or unavailable */ }
};

// Addresses already known on this device (local pictures, remembered URLs), with no wait.
export function knownUrls(paths) {
  const now = Date.now();
  const out = {};
  for (const p of paths) {
    if (!p) continue;
    const u = localUrls.get(p) || (urlCache.get(p)?.exp > now ? urlCache.get(p).url : null);
    if (u) out[p] = u;
  }
  return out;
}

export async function signedUrls(paths) {
  const now = Date.now();
  const need = [...new Set(paths.filter(p => p && !localUrls.has(p) && !(urlCache.get(p)?.exp > now)))];
  if (need.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(need, URL_SECONDS);
    (data || []).forEach(d => { if (d.signedUrl) urlCache.set(d.path, { url: d.signedUrl, exp: now + (URL_SECONDS - 600) * 1000 }); });
    persist();
  }
  return knownUrls(paths);
}

// tickets.attachments may arrive as JSON text from older code paths.
export function attachmentList(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") { try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch { return []; } }
  return [];
}
