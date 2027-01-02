import { describe, it, expect } from "vitest";
import { avoidWindsFor, avoidWinds, hazardsAtRisk, compass, parseHourly, sprayWindows } from "../../src/utils/drift.js";

describe("drift winds", () => {
  it("a risk to the N is reached by S, SE and SW winds", () => {
    expect(avoidWindsFor("N").sort()).toEqual(["S", "SE", "SW"].sort());
    expect(avoidWindsFor("bogus")).toEqual([]);
  });
  it("combines risks in compass order", () => {
    expect(avoidWinds([{ direction: "N" }, { direction: "E" }])).toEqual(["SE", "S", "SW", "W", "NW"]);
  });
  it("finds which risks a wind threatens", () => {
    const h = [{ direction: "N", kind: "houses" }, { direction: "S", kind: "water" }];
    expect(hazardsAtRisk(h, "S")).toEqual([h[0]]);
    expect(hazardsAtRisk(h, "E")).toEqual([]);
  });
  it("maps degrees to compass points", () => {
    expect(compass(0)).toBe("N");
    expect(compass(359)).toBe("N");
    expect(compass(90)).toBe("E");
    expect(compass(-45)).toBe("NW");
  });
});

describe("spray windows", () => {
  const now = new Date(2026, 11, 17, 5);
  const hourly = {
    time: ["2026-12-17T06:00", "2026-12-17T07:00", "2026-12-17T08:00", "2026-12-17T09:00", "2026-12-17T21:00"],
    wind_direction_10m: [0, 45, 0, 180, 0],
    wind_speed_10m: [4, 6, 15, 5, 5],
  };
  it("returns contiguous sprayable runs for allowed winds", () => {
    const w = sprayWindows(parseHourly(hourly), ["N", "NE"], { now });
    expect(w).toEqual([{ start: "2026-12-17T06:00", end: "2026-12-17T08:00", dirs: ["N", "NE"], lo: 4, hi: 6 }]);
  });
  it("ignores hours outside spray hours or too windy", () => {
    expect(sprayWindows(parseHourly(hourly), ["S"], { now })).toEqual([
      { start: "2026-12-17T09:00", end: "2026-12-17T10:00", dirs: ["S"], lo: 5, hi: 5 },
    ]);
  });
});
