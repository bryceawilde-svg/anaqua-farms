import { describe, it, expect } from "vitest";
import { mergeFieldWeather } from "../../src/utils/fieldSchedule.js";

const wx = { windSpeed: 6, windDir: "SE", temperature: 84 };

describe("cab Start weather write-back (#97)", () => {
  it("keeps a stop time recorded while the weather was loading", () => {
    const latest = [
      { id: "a", actualTimeStart: "08:00", actualTimeEnd: "08:01" },
      { id: "b", actualTimeStart: "" },
    ];
    const out = mergeFieldWeather(latest, "a", wx);
    expect(out[0]).toEqual({ id: "a", actualTimeStart: "08:00", actualTimeEnd: "08:01", fieldWeather: wx });
    expect(out[1]).toBe(latest[1]);
  });

  it("keeps another field's start and weather", () => {
    const bWx = { windSpeed: 9, windDir: "S", temperature: 85 };
    const latest = [
      { id: "a", actualTimeStart: "08:00" },
      { id: "b", actualTimeStart: "08:00", fieldWeather: bWx },
    ];
    const out = mergeFieldWeather(latest, "a", wx);
    expect(out[0].fieldWeather).toEqual(wx);
    expect(out[1]).toEqual({ id: "b", actualTimeStart: "08:00", fieldWeather: bWx });
  });

  it("finds the field by id after a reorder", () => {
    const latest = [{ id: "b" }, { id: "a", actualTimeStart: "08:00" }];
    const out = mergeFieldWeather(latest, "a", wx);
    expect(out[0]).toEqual({ id: "b" });
    expect(out[1].fieldWeather).toEqual(wx);
  });

  it("changes nothing if the field is gone or there is no weather", () => {
    const latest = [{ id: "b" }];
    expect(mergeFieldWeather(latest, "a", wx)).toBe(latest);
    expect(mergeFieldWeather(latest, "b", null)).toBe(latest);
    expect(mergeFieldWeather(undefined, "a", wx)).toEqual([]);
  });
});
