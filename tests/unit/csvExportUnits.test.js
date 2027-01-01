import { describe, it, expect } from "vitest";
import { exportArea, exportWeather } from "../../src/utils/units.js";

// The application CSV labels its columns ha / km/h / °C on a metric farm,
// so the values under them must be converted from stored acres / mph / °F (#98).
describe("application CSV values match their unit headers (#98)", () => {
  const fs = { acres: "100", fieldWeather: { windSpeed: 10, windDir: "SE", airTemp: 68 } };

  it("imperial farm: stored values pass through", () => {
    expect(exportArea(fs.acres, false)).toBe(100);
    expect(exportWeather(fs, {}, false)).toEqual({ wind: 10, dir: "SE", temp: 68 });
  });

  it("metric farm: acres → ha, mph → km/h, °F → °C", () => {
    expect(exportArea(fs.acres, true)).toBe(40.47);
    expect(exportWeather(fs, {}, true)).toEqual({ wind: 16.1, dir: "SE", temp: 20 });
  });

  it("a recorded calm 0 stays 0 instead of going blank", () => {
    expect(exportWeather({ fieldWeather: { windSpeed: 0, airTemp: 0 } }, {}, false)).toEqual({ wind: 0, dir: "", temp: 0 });
    expect(exportWeather({}, { windSpeed: 0 }, true).wind).toBe(0);
  });

  it("nothing recorded stays blank; ticket weather is the fallback", () => {
    expect(exportWeather({}, {}, true)).toEqual({ wind: "", dir: "", temp: "" });
    expect(exportWeather({ fieldWeather: {} }, { windSpeed: 5, windDir: "N", airTemp: 90 }, false))
      .toEqual({ wind: 5, dir: "N", temp: 90 });
    expect(exportArea("", true)).toBe("");
  });
});
