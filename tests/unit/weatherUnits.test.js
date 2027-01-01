import { describe, it, expect } from "vitest";
import { windToStored, windToDisplay, tempToStored, tempToDisplay } from "../../src/utils/units.js";

describe("typed weather is stored in mph and °F (#77)", () => {
  it("imperial passes through unchanged", () => {
    expect(windToStored("8", false)).toBe(8);
    expect(tempToStored("85", false)).toBe(85);
    expect(windToDisplay(8, false)).toBe(8);
    expect(tempToDisplay(85, false)).toBe(85);
  });
  it("metric converts km/h and °C on save", () => {
    expect(windToStored("20", true)).toBe(12.4);
    expect(tempToStored("25", true)).toBe(77);
    expect(tempToStored("-5", true)).toBe(23);
  });
  it("metric converts back for the edit box, and round-trips", () => {
    expect(windToDisplay(12.4, true)).toBe(20);
    expect(tempToDisplay(77, true)).toBe(25);
    expect(windToDisplay(windToStored("16", true), true)).toBeCloseTo(16, 0);
  });
  it("blank or junk is null on save and empty in the box", () => {
    expect(windToStored("", true)).toBeNull();
    expect(tempToStored("abc", false)).toBeNull();
    expect(windToDisplay(null, true)).toBe("");
    expect(tempToDisplay(undefined, false)).toBe("");
  });
});
