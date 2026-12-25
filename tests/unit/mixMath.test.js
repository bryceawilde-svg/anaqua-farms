import { describe, it, expect } from "vitest";
import { calcTotals, rateFromGalPerTank, lastLoadAmountRaw } from "../../src/utils/mixMath.js";

// A product entered as an amount per tank (#71): 500 gal tank at 10 gal/ac is
// 50 ac per load; 2 gal of a liquid (oz) product per full tank is 5.12 oz/ac.
const TANK = { tankSize: "500", galPerAcre: "10" };

function lastLoad(totalAcres, galPerTank) {
  const { acreLoadsRaw } = calcTotals({ ...TANK, totalAcres });
  const rate = rateFromGalPerTank(galPerTank, acreLoadsRaw, false);
  const calc = calcTotals({ ...TANK, totalAcres, ratePerAcre: rate });
  const lessThanOneTank = totalAcres > 0 && totalAcres <= acreLoadsRaw;
  const oz = lastLoadAmountRaw(calc, lessThanOneTank);
  const acres = lessThanOneTank && !(calc.partialAcres > 0) ? acreLoadsRaw : calc.partialAcres;
  return { rate: parseFloat(rate), calc, oz, acres, appliedRate: oz / acres };
}

describe("amount-per-tank products on a short load", () => {
  it("the saved rate comes from a full tank", () => {
    expect(lastLoad(120, "2").rate).toBeCloseTo(5.12, 2);
  });

  it("a 20 ac last load gets rate × 20 ac, not the full 2 gal", () => {
    const l = lastLoad(120, "2");
    expect(l.calc.fullLoads).toBe(2);
    expect(l.acres).toBeCloseTo(20, 6);
    expect(l.oz).toBeCloseTo(102.4, 6);
    expect(l.appliedRate).toBeCloseTo(l.rate, 6);
  });

  it("a 30 ac job under one tank gets rate × 30 ac, at the saved rate", () => {
    const l = lastLoad(30, "2");
    expect(l.oz).toBeCloseTo(153.6, 6);
    expect(l.appliedRate).toBeCloseTo(l.rate, 6);
  });

  it("a job that snaps to exactly one tank gets the full tank", () => {
    const l = lastLoad(50, "2");
    expect(l.calc.partialAcres).toBe(0);
    expect(l.oz).toBeCloseTo(256, 6);
  });

  it("whole tanks only: no last-load amount", () => {
    const { acreLoadsRaw } = calcTotals({ ...TANK, totalAcres: 100 });
    const calc = calcTotals({ ...TANK, totalAcres: 100, ratePerAcre: rateFromGalPerTank("2", acreLoadsRaw, false) });
    expect(lastLoadAmountRaw(calc, false)).toBe(0);
  });
});
