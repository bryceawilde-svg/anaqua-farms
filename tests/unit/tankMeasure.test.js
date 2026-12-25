import { describe, it, expect } from "vitest";
import { fmtOzAsTankMeasure, fmtDryOzAsLbOz, fmtOzAsDecimalGal } from "../../src/utils/tankMeasure.js";

describe("tank measures (#73)", () => {
  it("never prints a small amount as zero", () => {
    expect(fmtOzAsTankMeasure(0.3)).toBe("0.3 oz");
    expect(fmtOzAsTankMeasure(0.04)).toBe("<0.1 oz");
    expect(fmtDryOzAsLbOz(0.25)).toBe("0.3 dry oz");
    expect(fmtDryOzAsLbOz(0.4)).toBe("0.4 dry oz");
  });
  it("carries a remainder that rounds up into the next whole unit", () => {
    expect(fmtOzAsTankMeasure(127.6)).toBe("1 gal");
    expect(fmtOzAsTankMeasure(255.7)).toBe("2 gal");
    expect(fmtDryOzAsLbOz(15.6)).toBe("1 lb");
    expect(fmtDryOzAsLbOz(31.7)).toBe("2 lb");
  });
  it("keeps the usual gal + oz and lb + oz forms", () => {
    expect(fmtOzAsTankMeasure(40)).toBe("40 oz");
    expect(fmtOzAsTankMeasure(150)).toBe("1 gal 22 oz");
    expect(fmtOzAsTankMeasure(256)).toBe("2 gal");
    expect(fmtDryOzAsLbOz(20)).toBe("1 lb 4 oz");
    expect(fmtDryOzAsLbOz(8)).toBe("8 dry oz");
    expect(fmtOzAsTankMeasure(0)).toBeNull();
    expect(fmtDryOzAsLbOz(-1)).toBeNull();
  });
  it("¼-gal rounding shows oz when the amount snaps to nothing", () => {
    expect(fmtOzAsDecimalGal(10)).toBe("10 oz");
    expect(fmtOzAsDecimalGal(32)).toBe("¼ gal");
    expect(fmtOzAsDecimalGal(4800)).toBe("37½ gal");
    expect(fmtOzAsDecimalGal(1056)).toBe("8¼ gal");
  });
});
