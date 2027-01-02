import { describe, it, expect } from "vitest";
import { hasPin, mapGroups, pinMapStart } from "../../src/utils/fieldPins.js";

const outline = '{"type":"Polygon","coordinates":[]}';

describe("field map pins (#82)", () => {
  it("a pin counts only on a field with no boundary", () => {
    expect(hasPin({ centroid_lat: 41.9, centroid_lng: -88.7 })).toBe(true);
    expect(hasPin({ centroid_lat: 41.9, centroid_lng: -88.7, boundary_geojson: outline })).toBe(false);
    expect(hasPin({ centroid_lat: null, centroid_lng: null })).toBe(false);
    expect(hasPin({})).toBe(false);
  });
  it("maps get outlines first, then one entry per pinned field", () => {
    const g = mapGroups([
      { id: 1, centroid_lat: 41.9, centroid_lng: -88.7 },
      { id: 2, boundary_geojson: outline, centroid_lat: 1, centroid_lng: 1 },
      { id: 3 },
    ]);
    expect(g.map(x => x.fields.map(f => f.id))).toEqual([[2], [1]]);
    expect(g[1].pin).toEqual([41.9, -88.7]);
    expect(g[0].pin).toBeUndefined();
  });
  it("the dialog opens on the pin, then a nearby field, then the farm, then the country", () => {
    const farm = [41.98, -88.68], fields = [{}, { centroid_lat: "42", centroid_lng: "-88" }];
    expect(pinMapStart({ pin: [40, -90], farm, fields }).center).toEqual([40, -90]);
    expect(pinMapStart({ pin: null, farm, fields }).center).toEqual([42, -88]);
    expect(pinMapStart({ pin: null, farm, fields: [] }).center).toEqual(farm);
    expect(pinMapStart({ pin: null, farm: [NaN, NaN], fields: [] }).zoom).toBe(4);
  });
});
