import { describe, it, expect } from "vitest";
import { localDateYMD } from "../../src/utils/dates.js";

describe("localDateYMD (#78)", () => {
  it("uses the local calendar date, not UTC", () => {
    // 9:36 PM local on Dec 24 is already Dec 25 in UTC west of Greenwich.
    expect(localDateYMD(new Date(2026, 11, 24, 21, 36))).toBe("2026-12-24");
    expect(localDateYMD(new Date(2026, 11, 24, 23, 59))).toBe("2026-12-24");
    expect(localDateYMD(new Date(2026, 0, 5, 0, 1))).toBe("2026-01-05");
  });
});
