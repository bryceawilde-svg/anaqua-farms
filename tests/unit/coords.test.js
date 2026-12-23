import { describe, it, expect } from "vitest";
import { parseCoord, detectColumns, recordsFromTable } from "../../src/import/fields.js";

const near = (got, lat, lng) => {
  expect(got).not.toBeNull();
  expect(got.lat).toBeCloseTo(lat, 5);
  expect(got.lng).toBeCloseTo(lng, 5);
};

describe("parseCoord", () => {
  it("reads plain decimal pairs as before", () => {
    near(parseCoord("28.5, -97.4"), 28.5, -97.4);
    near(parseCoord("(28.5 -97.4)"), 28.5, -97.4);
    near(parseCoord("[28.5;-97.4]"), 28.5, -97.4);
    near(parseCoord("28.5 / -97.4"), 28.5, -97.4);
  });

  it("uses the hemisphere letter for the sign (#65)", () => {
    near(parseCoord("28.51°N, 97.42°W"), 28.51, -97.42);
    near(parseCoord("28.5N 97.4W"), 28.5, -97.4);
    near(parseCoord("N28.5 W97.4"), 28.5, -97.4);
    near(parseCoord("33.9°S, 151.2°E"), -33.9, 151.2);
  });

  it("reads degrees, minutes and seconds (#65)", () => {
    near(parseCoord(`28°30'00.0"N 97°24'00.0"W`), 28.5, -97.4);
    near(parseCoord(`28° 30' 36" N, 97° 24' 18" W`), 28.51, -97.405);
    near(parseCoord("28°30.6'N 97°24.3'W"), 28.51, -97.405);
  });

  it("takes the letters' word for which number is which", () => {
    near(parseCoord("97.4°W 28.5°N"), 28.5, -97.4);
  });

  it("gives null rather than a guess", () => {
    expect(parseCoord("North 40")).toBeNull();
    expect(parseCoord("40 80 North")).toBeNull();
    expect(parseCoord("Refugio, TX")).toBeNull();
    expect(parseCoord("28.5N 97.4N")).toBeNull();      // two latitudes
    expect(parseCoord("-28.5°N, 97.4°W")).toBeNull();  // sign and letter disagree
    expect(parseCoord("28°75'N 97°24'W")).toBeNull();  // 75 minutes
    expect(parseCoord("28.5")).toBeNull();
    expect(parseCoord("0, 0")).toBeNull();
    expect(parseCoord("-97.4, 28.5")).toBeNull();      // lng first, no letters: lat out of range
  });
});

describe("table import with a one-column location", () => {
  it("places a DMS location in the western hemisphere (#65)", () => {
    const rows = [
      { Field: "North 40", Location: `28°30'00.0"N 97°24'00.0"W` },
      { Field: "Creek", Location: "28.51°N, 97.42°W" },
    ];
    const cols = detectColumns(["Field", "Location"], rows);
    expect(cols.coord).toBe("Location");
    const recs = recordsFromTable(rows, cols);
    near(recs[0], 28.5, -97.4);
    near(recs[1], 28.51, -97.42);
  });
});
