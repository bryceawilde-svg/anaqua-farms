import { describe, it, expect } from "vitest";
import { sprayRecordDate } from "../../src/fieldFilters.js";

// What counts as an application on the TDA report, CSV and field filters (#57).
const TODAY = "2026-12-20";

describe("sprayRecordDate", () => {
  it("a cab field with a stop time is sprayed on its stop date", () => {
    const t = { team_view: true, queue_status: "in_progress", date: "2026-12-01" };
    expect(sprayRecordDate(t, { actualTimeEnd: "10:30", actualDateEnd: "2026-12-02" }, TODAY)).toBe("2026-12-02");
  });

  it("an unfinished field on a cab ticket is not an application", () => {
    const t = { team_view: true, queue_status: "in_progress", date: "2026-12-01" };
    expect(sprayRecordDate(t, { actualTimeStart: "08:00", actualDateStart: "2026-12-02" }, TODAY)).toBeNull();
    expect(sprayRecordDate(t, { timeStart: "07:00", timeEnd: "08:30" }, TODAY)).toBeNull();
  });

  it("a queued ticket is not an application", () => {
    const t = { team_view: true, queue_status: "queued", date: "2026-12-01" };
    expect(sprayRecordDate(t, { timeStart: "07:00", timeEnd: "08:30" }, TODAY)).toBeNull();
    expect(sprayRecordDate(t, undefined, TODAY)).toBeNull();
  });

  it("a ticket that never went to the cab is a record on its date", () => {
    const t = { team_view: false, date: "2026-12-05" };
    expect(sprayRecordDate(t, { timeStart: "07:00" }, TODAY)).toBe("2026-12-05");
    expect(sprayRecordDate(t, undefined, TODAY)).toBe("2026-12-05");
  });

  it("a completed cab ticket counts, by each field's own stop date", () => {
    const t = { team_view: true, queue_status: "completed", date: "2026-12-01" };
    expect(sprayRecordDate(t, { actualTimeEnd: "16:00", actualDateEnd: "2026-12-03" }, TODAY)).toBe("2026-12-03");
  });

  it("a date still in the future is not an application yet", () => {
    const t = { team_view: false, date: "2026-12-28" };
    expect(sprayRecordDate(t, {}, TODAY)).toBeNull();
  });
});
