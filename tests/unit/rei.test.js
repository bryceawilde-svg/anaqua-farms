import { describe, it, expect } from "vitest";
import { reiMinutes, reEntry, fmtReEntry, reiTicketsInRange, finishLogged } from "../../src/utils/rei.js";

describe("reiMinutes", () => {
  it("reads hours, days, weeks and minutes", () => {
    expect(reiMinutes("12 hours")).toBe(720);
    expect(reiMinutes("4 hr")).toBe(240);
    expect(reiMinutes("48h")).toBe(2880);
    expect(reiMinutes("7 days")).toBe(10080);
    expect(reiMinutes("2 weeks")).toBe(20160);
    expect(reiMinutes("30 min")).toBe(30);
  });
  it("returns null, never zero, for text it can't trust", () => {
    for (const s of ["", null, undefined, "NA", "n/a", "none", "--", "see label", "Restricted 12 hours", "twelve hours"]) {
      expect(reiMinutes(s)).toBeNull();
    }
  });
});

describe("reEntry", () => {
  it("adds the REI to the stop time", () => {
    const r = reEntry({ date: "2026-06-01", start: "08:00", end: "10:30", hasEndDate: true, rei: "12 hours" });
    expect(r.known).toBe(true);
    expect(r.at).toEqual(new Date(2026, 5, 1, 22, 30));
  });
  it("rolls an overnight job's stop to the next day", () => {
    const r = reEntry({ date: "2026-06-01", start: "22:00", end: "02:00", hasEndDate: false, rei: "4 hr" });
    expect(r.endAt).toEqual(new Date(2026, 5, 2, 2, 0));
    expect(r.at).toEqual(new Date(2026, 5, 2, 6, 0));
  });
  it("gives no re-entry time when the REI can't be read", () => {
    const r = reEntry({ date: "2026-06-01", start: "08:00", end: "10:00", hasEndDate: true, rei: "see label" });
    expect(r.known).toBe(false);
    expect(r.at).toBeNull();
  });
  it("gives no re-entry time without a stop time", () => {
    const r = reEntry({ date: "2026-06-01", start: "08:00", end: "", hasEndDate: false, rei: "12 hours" });
    expect(r.at).toBeNull();
  });
});

describe("fmtReEntry", () => {
  it("drops the date on the same day and keeps it on a later one", () => {
    const end = new Date(2026, 5, 1, 10, 0);
    expect(fmtReEntry(new Date(2026, 5, 1, 22, 0), end)).not.toMatch(/2026/);
    expect(fmtReEntry(new Date(2026, 5, 2, 10, 0), end)).toMatch(/6\/2\/2026/);
    expect(fmtReEntry(null, end)).toBe("");
  });
});

describe("finishLogged", () => {
  it("needs an actual stop date or time", () => {
    expect(finishLogged({ actualTimeEnd: "10:00" })).toBe(true);
    expect(finishLogged({ actualDateEnd: "2026-06-01" })).toBe(true);
    expect(finishLogged({ timeEnd: "10:00", actualTimeStart: "08:00" })).toBe(false);
    expect(finishLogged(undefined)).toBe(false);
  });
});

describe("reiTicketsInRange", () => {
  const sprayed  = { id: 1, date: "2026-05-01", fieldSchedule: [{ actualDateEnd: "2026-06-10" }] };
  const queued   = { id: 2, date: "2026-03-01", fieldSchedule: [{ timeEnd: "10:00" }] };
  const noDates  = { id: 3, fieldSchedule: [] };
  const all = [sprayed, queued, noDates];
  const ids = (list) => list.map(t => t.id);

  it("returns everything with no range", () => {
    expect(reiTicketsInRange(all, "", "")).toBe(all);
  });
  it("filters on the finish date, not the ticket date", () => {
    expect(ids(reiTicketsInRange(all, "2026-06-01", "2026-06-30"))).toEqual([1]);
  });
  it("does not let a ticket with no logged finish through every range", () => {
    expect(ids(reiTicketsInRange(all, "2026-06-01", ""))).toEqual([1]);
    expect(ids(reiTicketsInRange(all, "2026-02-01", "2026-03-31"))).toEqual([2]);
  });
});
