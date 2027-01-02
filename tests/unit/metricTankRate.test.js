import { describe, it, expect } from "vitest";
import { volToStored, volToDisplay, gpaToStored, gpaToDisplay, AC_TO_HA } from "../../src/utils/units.js";
import { calcTotals } from "../../src/utils/mixMath.js";

// #105: a metric farm types tank size in L and spray rate in L/ha; they are
// stored (and all load math runs) in gallons and gal/ac.
describe("metric tank size and spray rate are stored in gal and gal/ac (#105)", () => {
  it("imperial passes through unchanged", () => {
    expect(volToStored("1600", false)).toBe(1600);
    expect(gpaToStored("10", false)).toBe(10);
    expect(volToDisplay("1600", false)).toBe(1600);
    expect(gpaToDisplay("10", false)).toBe(10);
  });

  it("metric converts L and L/ha on the way in", () => {
    expect(volToStored("1000", true)).toBe(264.1722);   // 1000 / 3.78541
    expect(gpaToStored("100", true)).toBe(10.6907);     // 100 / 3.78541 × 0.404686
  });

  it("metric round-trips back to what was typed", () => {
    for (const L of [1000, 3000, 4542.5, 600]) expect(volToDisplay(volToStored(L, true), true)).toBe(L);
    for (const r of [100, 8, 10, 12, 140, 93.5]) expect(gpaToDisplay(gpaToStored(r, true), true)).toBe(r);
  });

  it("blank or junk stays blank", () => {
    expect(volToStored("", true)).toBe("");
    expect(gpaToStored("abc", true)).toBe("");
    expect(volToDisplay(null, true)).toBe("");
    expect(gpaToDisplay(undefined, false)).toBe("");
  });

  it("worked example: 1000 L tank at 100 L/ha over 100 ha → 10 ha (24.7 ac) per load, 10 loads", () => {
    const totalAcres = 100 / AC_TO_HA;                 // 247.105 ac
    const c = calcTotals({
      tankSize:   volToStored("1000", true),
      galPerAcre: gpaToStored("100", true),
      totalAcres,
      ratePerAcre: 32,                                 // e.g. 32 fl oz/ac
    });
    expect(c.acreLoads).toBe("24.71");
    expect(c.acreLoadsRaw * AC_TO_HA).toBeCloseTo(10, 3);  // 10 ha per load
    expect(c.fullLoads).toBe(10);
    expect(c.partialLoads).toBe(0);
    // 32 fl oz/ac × 24.71 ac per tank, not 32 × 10 as the unconverted numbers gave
    expect(c.totalPerTankRaw).toBeCloseTo(790.74, 1);
  });

  it("the unconverted numbers (the bug) gave 10 ac per load and 24 loads", () => {
    const c = calcTotals({ tankSize: "1000", galPerAcre: "100", totalAcres: 100 / AC_TO_HA, ratePerAcre: 32 });
    expect(c.acreLoads).toBe("10.00");
    expect(c.fullLoads).toBe(24);
  });
});
