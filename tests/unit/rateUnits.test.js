import { describe, it, expect } from "vitest";
import { convertRate, rateFromTankAmount, rateUnitOptions, rateUnitLabel, withRateUnit, unitKey } from "../../src/utils/rateUnits.js";

describe("label rate units (#81)", () => {
  it("Liberty: 32 fl oz/ac is 0.25 gal/ac, both ways", () => {
    expect(convertRate("32", "oz", "gal", false)).toBe("0.25");
    expect(convertRate("0.25", "gal", "oz", false)).toBe("32");
    expect(convertRate("2", "pt", "oz", false)).toBe("32");
    expect(convertRate("1", "qt", "oz", false)).toBe("32");
  });
  it("dry products convert by weight", () => {
    expect(convertRate("8", "dry oz", "lb", true)).toBe("0.5");
    expect(convertRate("1.5", "lb", "dry oz", true)).toBe("24");
  });
  it("blank rates and unknown units are left alone", () => {
    expect(convertRate("", "oz", "gal", false)).toBe("");
    expect(convertRate("5", "tablet", "oz", false)).toBe("5");
    expect(rateUnitOptions("tablet", false)).toEqual(["tablet"]);
  });
  it("offers label units and always the library's own", () => {
    expect(rateUnitOptions("gal", false)).toEqual(["oz", "pt", "qt", "gal"]);
    expect(rateUnitOptions("oz", false)).toEqual(["oz", "pt", "qt", "gal"]);
    expect(rateUnitOptions("dry oz", true)).toEqual(["dry oz", "lb"]);
    expect(rateUnitOptions("L", false)).toContain("L");
    expect(rateUnitLabel("oz", false)).toBe("fl oz");
    expect(rateUnitLabel("dry oz", true)).toBe("dry oz");
    expect(unitKey("fl. oz")).toBe("oz");
  });
  it("gal/tank gives the right rate whatever unit the product is stocked in", () => {
    const acres = 1600 / 12;
    expect(parseFloat(rateFromTankAmount("33.3333", acres, "gal", false))).toBeCloseTo(0.25, 4); // was 32: 128× too high
    expect(parseFloat(rateFromTankAmount("33.3333", acres, "oz", false))).toBeCloseTo(32, 2);
    expect(parseFloat(rateFromTankAmount("33.3333", acres, "pt", false))).toBeCloseTo(2, 3);
    expect(parseFloat(rateFromTankAmount("100", 50, "dry oz", true))).toBeCloseTo(2, 4);
  });
  it("a row's unit replaces the library unit only for that row", () => {
    const lib = { id: 1, unit: "gal" };
    expect(withRateUnit(lib, { rateUnit: "oz" }).unit).toBe("oz");
    expect(withRateUnit(lib, {})).toBe(lib);
    expect(lib.unit).toBe("gal");
  });
});
