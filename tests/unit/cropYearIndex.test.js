import { describe, it, expect } from "vitest";
import { cropYearIndex } from "../../src/cropYearData.js";

const row = (o) => ({ field_id: 1, crop_year: 2026, seq: 1, crop: "Corn", status: "planted", ...o });

describe("crop year picked before any fields (#83)", () => {
  it("no rows and no year picked: not started", () => {
    expect(cropYearIndex([]).started).toBe(false);
    expect(cropYearIndex([], undefined).currentYear).toBeNull();
  });
  it("a picked year starts crop years with no rows", () => {
    const idx = cropYearIndex([], 2026);
    expect(idx.started).toBe(true);
    expect(idx.currentYear).toBe(2026);
    expect(idx.currentRow(1)).toBeNull();
    expect(idx.hasPrevYear).toBe(false);
  });
  it("a later year in the rows wins once the farm starts a new one", () => {
    expect(cropYearIndex([row(), row({ crop_year: 2027, crop: null, status: "planned" })], 2026).currentYear).toBe(2027);
  });
  it("without a picked year, rows decide as before", () => {
    const idx = cropYearIndex([row()]);
    expect(idx.currentYear).toBe(2026);
    expect(idx.cropIn(1, 2026)).toBe("Corn");
  });
});
