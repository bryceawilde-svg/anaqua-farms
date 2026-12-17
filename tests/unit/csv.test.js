import { describe, it, expect } from "vitest";
import { parseCSV, csvCell } from "../../src/utils/csv.js";

describe("parseCSV", () => {
  it("keeps commas inside quoted cells (active ingredients)", () => {
    const rows = parseCSV('name,ai\nRoundup,"Glyphosate, potassium salt 48.7%"\n');
    expect(rows).toEqual([["name", "ai"], ["Roundup", "Glyphosate, potassium salt 48.7%"]]);
  });
  it("handles escaped quotes, CRLF, a BOM and blank lines", () => {
    const rows = parseCSV('\uFEFFa,b\r\n"say ""hi""",2\r\n\r\n');
    expect(rows).toEqual([["a", "b"], ['say "hi"', "2"]]);
  });
});

describe("csvCell", () => {
  it("round-trips through parseCSV", () => {
    const vals = ["plain", "a,b", 'q"uote', "line\nbreak", " pad", null, 12];
    const line = vals.map(csvCell).join(",");
    expect(parseCSV(line)[0]).toEqual(["plain", "a,b", 'q"uote', "line\nbreak", " pad", "", "12"]);
  });
});
