import { describe, it, expect } from "vitest";
import { prepareTicketWrite, newClientKey, isUuid } from "../../src/utils/ticketSave.js";

describe("ticket save: database ids, retry on client_key (#24)", () => {
  const base = { date: "2026-12-29", crop: "Cotton", user_id: "u1", org_id: "o1" };

  it("a new ticket sends no id, only a client_key, and retries on client_key", () => {
    const key = newClientKey();
    const { row, conflictKey } = prepareTicketWrite({ ...base, id: 1735500000000 }, { clientKey: key });
    expect(row).not.toHaveProperty("id");
    expect(row.client_key).toBe(key);
    expect(row.crop).toBe("Cotton");
    expect(conflictKey).toBe("client_key");
  });

  it("an edit keeps its id, sends no client_key, and retries on id", () => {
    const { row, conflictKey } = prepareTicketWrite({ ...base, ticket_number: 7 }, { editingId: 42, clientKey: newClientKey() });
    expect(row.id).toBe(42);
    expect(row).not.toHaveProperty("client_key");
    expect(row.ticket_number).toBe(7);
    expect(conflictKey).toBe("id");
  });

  it("the retry sends the same row as the first attempt, so it can't file a second ticket", () => {
    const key = newClientKey();
    const first = prepareTicketWrite(base, { clientKey: key });
    const retry = prepareTicketWrite(base, { clientKey: key });
    expect(retry.row).toEqual(first.row);
  });

  it("a new ticket without a valid client_key is refused rather than saved without retry protection", () => {
    expect(() => prepareTicketWrite(base, {})).toThrow();
    expect(() => prepareTicketWrite(base, { clientKey: "1735500000000" })).toThrow();
  });

  it("client keys are uuids, unique per save, with or without crypto.randomUUID", () => {
    const a = newClientKey(), b = newClientKey();
    expect(isUuid(a)).toBe(true);
    expect(a).not.toBe(b);
    const noRandomUUID = { getRandomValues: (arr) => globalThis.crypto.getRandomValues(arr) };
    const c = newClientKey(noRandomUUID);
    expect(isUuid(c)).toBe(true);
    expect(c[14]).toBe("4");
  });
});
