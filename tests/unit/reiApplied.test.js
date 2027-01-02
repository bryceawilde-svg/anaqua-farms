import { describe, it, expect } from "vitest";
import { appliedKind } from "../../supabase/functions/rei-report/applied.ts";

// Which fields go on the gate REI posting (#63).
const TODAY = "2026-12-20";
const cab = (queue_status) => ({ team_view: true, queue_status, date: "2026-12-01" });

describe("appliedKind", () => {
  it("a cab field with a stop time is an application", () => {
    expect(appliedKind(cab("in_progress"), { actualTimeStart: "07:15", actualTimeEnd: "11:00", actualDateEnd: "2026-12-02" }, TODAY)).toBe("applied");
  });

  it("started in the cab but never stopped is unfinished, not timed off the schedule", () => {
    expect(appliedKind(cab("in_progress"), { timeEnd: "08:30", actualTimeStart: "07:15", actualDateStart: "2026-12-02" }, TODAY)).toBe("unfinished");
  });

  it("queued tickets and fields not started yet are not on the posting", () => {
    expect(appliedKind(cab("queued"), { timeStart: "07:00", timeEnd: "08:30" }, TODAY)).toBe("skip");
    expect(appliedKind(cab("in_progress"), { timeStart: "08:30", timeEnd: "09:00" }, TODAY)).toBe("skip");
    expect(appliedKind(cab("queued"), undefined, TODAY)).toBe("skip");
  });

  it("a ticket that never went to the cab, or is completed, is an application", () => {
    expect(appliedKind({ team_view: false, date: "2026-12-05" }, { timeStart: "13:00", timeEnd: "14:00" }, TODAY)).toBe("applied");
    expect(appliedKind({ team_view: null, date: "2026-12-05" }, undefined, TODAY)).toBe("applied");
    expect(appliedKind(cab("completed"), { timeEnd: "08:30" }, TODAY)).toBe("applied");
  });

  it("a ticket dated after today is not an application yet", () => {
    expect(appliedKind({ team_view: false, date: "2026-12-28" }, {}, TODAY)).toBe("skip");
  });
});
