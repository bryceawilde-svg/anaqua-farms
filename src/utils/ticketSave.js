// How a ticket save is written, and how a timed-out save is retried (#24).
// A new ticket gets its id from the database. The browser sends a client_key made once
// per save, so if the first insert times out the retry upserts on client_key: if the
// first insert did land, the retry finds that row instead of filing the ticket twice.
// An edit already knows its id, so it updates by id and retries the same way.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function newClientKey(c = globalThis.crypto) {
  if (c?.randomUUID) return c.randomUUID();
  // randomUUID needs a secure context; build a v4 uuid from random bytes otherwise.
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const isUuid = (s) => typeof s === "string" && UUID_RE.test(s);

// row: the tickets row without id or client_key.
export function prepareTicketWrite(row, { editingId = null, clientKey = null } = {}) {
  if (editingId) return { row: { ...row, id: editingId }, conflictKey: "id" };
  if (!isUuid(clientKey)) throw new Error("A new ticket needs a client_key uuid");
  const { id: _omit, ...rest } = row; // eslint-disable-line no-unused-vars
  return { row: { ...rest, client_key: clientKey }, conflictKey: "client_key" };
}
