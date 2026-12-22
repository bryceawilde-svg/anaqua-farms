import { describe, it, expect } from "vitest";
import { measurePin, fieldsNearPin, pinGroups, downwindShapes } from "../../src/utils/driftMap.js";
import { avoidWinds, hazardsAtRisk, hazardLabel, hazardLine, goodWinds } from "../../src/utils/drift.js";

// Points in feet east/north of a spot near Lyford, as [lng, lat].
const LAT = 26.41, LNG = -97.79, FT = 69.17 * 5280, KX = FT * Math.cos(LAT * Math.PI / 180);
const at = (x, y) => [LNG + x / KX, LAT + y / FT];
const field = (id, ...rings) => ({ id, name: `F${id}`, boundary_geojson: JSON.stringify({ type: "Polygon", coordinates: rings.map(r => [...r, r[0]].map(p => at(...p))) }) });
const pin = (x, y, f) => { const [lng, lat] = at(x, y); return measurePin(lat, lng, f); };
const square = field(1, [[0, 0], [2640, 0], [2640, 2640], [0, 2640]]);

describe("measurePin", () => {
  it("measures to the nearest edge and matches the side rule off a straight edge", () => {
    const m = pin(2940, 1320, square);
    expect(m.ft).toBeGreaterThanOrEqual(290); expect(m.ft).toBeLessThanOrEqual(300);
    expect(m.direction).toBe("E");
    expect(m.winds).toEqual(["SW", "W", "NW"]);
  });
  it("uses the edge, not the middle, for the side: a house by the north end of the east edge is E", () => {
    expect(pin(2740, 2600, square).direction).toBe("E");
  });
  it("puts every side in the right place", () => {
    expect([pin(1320, 2840, square), pin(1320, -200, square), pin(-200, 1320, square), pin(2800, 2800, square)].map(m => m.direction)).toEqual(["N", "S", "W", "NE"]);
  });
  it("a pin inside the field, or in a hole in it, has no clear wind", () => {
    const holed = field(2, [[0, 0], [2640, 0], [2640, 2640], [0, 2640]], [[1200, 1200], [1500, 1200], [1500, 1500], [1200, 1500]]);
    expect(pin(500, 500, square)).toMatchObject({ ft: 0 });
    expect(pin(500, 500, square).winds).toHaveLength(8);
    const m = pin(1350, 1350, holed);
    expect(m.winds).toHaveLength(8);
    expect(m.ft).toBeGreaterThan(130); expect(m.ft).toBeLessThanOrEqual(150);
  });
  it("a house in a notch is reached from both sides of it", () => {
    const ell = field(3, [[0, 0], [2640, 0], [2640, 1000], [1000, 1000], [1000, 2640], [0, 2640]]);
    const m = pin(1300, 1200, ell);
    expect(m.winds).toEqual(expect.arrayContaining(["S", "SW", "W"]));
    expect(m.winds).not.toContain("NE");
  });
  it("is null without a boundary", () => expect(measurePin(LAT, LNG, { id: 9 })).toBeNull());
});

describe("rows and labels", () => {
  const h = { id: 1, field_id: 1, kind: "houses", direction: "E", lat: LAT, lng: LNG, distance_ft: 320, avoid_winds: ["S", "SW", "W", "NW"] };
  it("a pinned risk uses its own winds; one noted by side is unchanged", () => {
    expect(hazardsAtRisk([h], "S")).toHaveLength(1);
    expect(goodWinds([h])).toEqual(["N", "NE", "E", "SE"]);
    for (const old of [{ kind: "houses", direction: "E" }, { kind: "houses", direction: "E", distance_ft: null, avoid_winds: [] }]) {
      expect(avoidWinds([old])).toEqual(["SW", "W", "NW"]);
      expect(hazardLabel(old)).toBe("Houses to the E");
    }
    expect(hazardLabel(h)).toBe("Houses 320 ft to the E");
    expect(hazardLine({ ...h, kind: "crop", traits: ["enlist"] }, [{ name: "Engenia", activeIngredient: "dicamba" }])).toBe("Sensitive crop (Enlist) 320 ft to the E · Engenia: not dicamba-tolerant");
  });
  it("gathers one pin's rows", () => expect(pinGroups([h, { ...h, id: 2, field_id: 2 }, { id: 3, kind: "houses", direction: "N" }])).toMatchObject([{ rows: [{ id: 1 }, { id: 2 }] }]));
  it("lists near fields nearest first", () => {
    const far = field(4, [[6000, 0], [7000, 0], [7000, 1000], [6000, 1000]]), mid = field(5, [[4000, 0], [5000, 0], [5000, 2640], [4000, 2640]]);
    const [lng, lat] = at(2940, 1320);
    expect(fieldsNearPin(lat, lng, [far, mid, square]).map(x => x.field.id)).toEqual([1, 5]);
  });
});

it("shades downwind: a south wind reaches ¼ mile north and not south", () => {
  const ys = downwindShapes(square, "S")[0].map(([lat]) => (lat - LAT) * FT);
  expect(Math.max(...ys)).toBeCloseTo(2640 + 1320, 0);
  expect(Math.min(...ys)).toBeCloseTo(0, 0);
  expect(downwindShapes(square, null)).toEqual([]);
});
