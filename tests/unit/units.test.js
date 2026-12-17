import { describe, it, expect } from "vitest";
import { fmtAcres, acresToDisplay, displayToAcres, fmtGpa, fmtTemp, fmtWindSpeed, fmtTankVol } from "../../src/utils/units.js";

describe("units", () => {
  it("formats acres and hectares", () => {
    expect(fmtAcres(100, false)).toBe("100.00 ac");
    expect(fmtAcres(100, true)).toBe("40.47 ha");
    expect(fmtAcres("junk", false)).toBe("0.00 ac");
  });
  it("area display round-trips back to stored acres", () => {
    expect(displayToAcres(acresToDisplay(250, true), true)).toBeCloseTo(250, 2);
    expect(displayToAcres(acresToDisplay(250, false), false)).toBe(250);
  });
  it("converts spray rate, tank, temperature and wind", () => {
    expect(fmtGpa(10, false)).toBe("10 gal/ac");
    expect(fmtGpa(10, true)).toBe("93.5 L/ha");
    expect(fmtTankVol(100, true)).toBe("379 L");
    expect(fmtTemp(32, true)).toBe("0.0°C");
    expect(fmtTemp("", false)).toBe("—");
    expect(fmtWindSpeed(10, true)).toBe("16.1 km/h");
  });
});
