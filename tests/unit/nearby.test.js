import { describe, it, expect } from "vitest";
import { milesBetween, fmtMiles } from "../../src/utils/nearby.js";

describe("nearby", () => {
  it("measures distance in miles", () => {
    // One degree of latitude is about 69 miles.
    expect(milesBetween(30, -97, 31, -97)).toBeCloseTo(69.1, 0);
    expect(milesBetween(30, -97, 30, -97)).toBe(0);
  });
  it("formats short distances in feet", () => {
    expect(fmtMiles(0.05)).toBe("260 ft");
    expect(fmtMiles(2.34)).toBe("2.3 mi");
  });
});
