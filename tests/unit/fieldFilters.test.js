import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  EMPTY_FIELD_FILTERS, countFieldFilters, ticketProducts,
  lastSprayedByField, lastProductByField, sprayedDaysAgo, makeFieldFilter,
} from "../../src/fieldFilters.js";
import { isResidual } from "../../src/residualHerbicides.js";

// Fixtures use product names and active-ingredient words only, as matching keys.
// They are not label data: no EPA numbers, REIs or rates.

const filters = (over) => ({ ...EMPTY_FIELD_FILTERS, ...over });
const fields = [
  { id: 1, name: "North", crop: "Cotton" },
  { id: 2, name: "South", crop: "Corn" },
  { id: 3, name: "East",  crop: "" },
];
const sel = (...ids) => ids.map(id => ({ id }));

// Pin "today" so day counts and "this year" don't drift with the calendar.
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0)); });
afterEach(() => { vi.useRealTimers(); });

describe("isResidual", () => {
  it("matches residual actives in the recorded active ingredient, including the s- isomer", () => {
    expect(isResidual({ name: "Anything", activeIngredient: "S-metolachlor 82.4%" })).toBe(true);
    expect(isResidual({ name: "Anything", activeIngredient: "Atrazine; mesotrione" })).toBe(true);
  });
  it("falls back to the product name when no active ingredient is recorded", () => {
    expect(isResidual({ name: "Dual II Magnum" })).toBe(true);
    expect(isResidual({ name: "Prowl H2O" })).toBe(true);
  });
  it("does not flag foliar-only products or partial words", () => {
    expect(isResidual({ name: "Roundup PowerMax", activeIngredient: "glyphosate" })).toBe(false);
    expect(isResidual({ name: "Liberty", activeIngredient: "glufosinate" })).toBe(false);
    expect(isResidual({ name: "Redual" })).toBe(false);   // "dual" only as a whole word
    expect(isResidual(null)).toBe(false);
    expect(isResidual({})).toBe(false);
  });
});

describe("countFieldFilters / ticketProducts", () => {
  it("counts each group in use once", () => {
    expect(countFieldFilters(EMPTY_FIELD_FILTERS)).toBe(0);
    expect(countFieldFilters(filters({ crops: ["Cotton", "Corn"], residual: "no", planned: "yes", notSprayedDays: "14" }))).toBe(5);
  });
  it("lists named products only", () => {
    expect(ticketProducts({ chemicals: [{ name: "A" }, { name: "" }, {}] })).toEqual(["A"]);
    expect(ticketProducts({})).toEqual([]);
  });
});

describe("lastSprayedByField", () => {
  it("counts an office-only ticket as sprayed on its ticket date", () => {
    const t = { date: "2026-06-01", selectedFields: sel(1, 2), chemicals: [] };
    expect(lastSprayedByField([t])).toEqual({ 1: "2026-06-01", 2: "2026-06-01" });
  });
  it("counts a cab field only once it has a stop time, on its stop date", () => {
    const t = {
      date: "2026-06-01", team_view: true, queue_status: "in_progress", selectedFields: sel(1, 2),
      fieldSchedule: [{ id: 1, actualTimeEnd: "09:30", actualDateEnd: "2026-06-03" }, { id: 2 }],
    };
    expect(lastSprayedByField([t])).toEqual({ 1: "2026-06-03" });
  });
  it("treats a completed cab ticket as a record for every field", () => {
    const t = { date: "2026-06-02", team_view: true, queue_status: "completed", selectedFields: sel(1, 2), fieldSchedule: [] };
    expect(lastSprayedByField([t])).toEqual({ 1: "2026-06-02", 2: "2026-06-02" });
  });
  it("ignores future dates and keeps the latest past one", () => {
    const tickets = [
      { date: "2026-05-01", selectedFields: sel(1) },
      { date: "2026-06-10", selectedFields: sel(1) },
      { date: "2026-07-01", selectedFields: sel(1, 2) },
    ];
    expect(lastSprayedByField(tickets)).toEqual({ 1: "2026-06-10" });
    expect(sprayedDaysAgo(lastSprayedByField(tickets), 1)).toBe(5);
    expect(sprayedDaysAgo(lastSprayedByField(tickets), 2)).toBe(null);
  });
});

describe("lastProductByField", () => {
  const tickets = [
    { date: "2026-03-01", selectedFields: sel(1), chemicals: [{ name: "Prowl H2O" }] },
    { date: "2026-06-05", selectedFields: sel(1, 2), chemicals: [{ name: "Roundup PowerMax", activeIngredient: "glyphosate" }] },
    { date: "2025-11-01", selectedFields: sel(2), chemicals: [{ name: "Prowl H2O" }] },
  ];
  it("finds the latest application of a chosen product inside the window", () => {
    expect(lastProductByField(tickets, filters({ products: ["Prowl H2O"], productWindow: "year" })))
      .toEqual({ 1: { names: ["Prowl H2O"], date: "2026-03-01" } });
    expect(lastProductByField(tickets, filters({ products: ["Prowl H2O"], productWindow: "any" })))
      .toEqual({ 1: { names: ["Prowl H2O"], date: "2026-03-01" }, 2: { names: ["Prowl H2O"], date: "2025-11-01" } });
    expect(lastProductByField(tickets, filters({ products: ["Prowl H2O"], productWindow: "30" }))).toEqual({});
  });
  it("residual 'yes' matches any residual product, not just the chosen ones", () => {
    expect(Object.keys(lastProductByField(tickets, filters({ residual: "yes", productWindow: "any" })))).toEqual(["1", "2"]);
  });
});

describe("makeFieldFilter", () => {
  const ctx = (tickets = []) => ({ tickets, cropSeasons: { Cotton: "pre_season" } });

  it("passes every field when no filter is set", () => {
    expect(fields.filter(makeFieldFilter(EMPTY_FIELD_FILTERS, ctx()))).toHaveLength(3);
  });
  it("crop and season: any-of within a group, all groups must match; uncropped fields fail a season filter", () => {
    expect(fields.filter(makeFieldFilter(filters({ crops: ["Cotton", "Corn"] }), ctx())).map(f => f.id)).toEqual([1, 2]);
    // Corn has no season set, so it counts as in season.
    expect(fields.filter(makeFieldFilter(filters({ seasons: ["in_season"] }), ctx())).map(f => f.id)).toEqual([2]);
    expect(fields.filter(makeFieldFilter(filters({ crops: ["Cotton"], seasons: ["in_season"] }), ctx()))).toEqual([]);
  });
  it("residual 'no' keeps only fields with no residual in the window", () => {
    const tickets = [{ date: "2026-06-01", selectedFields: sel(1), chemicals: [{ name: "Valor SX" }] }];
    expect(fields.filter(makeFieldFilter(filters({ residual: "no" }), ctx(tickets))).map(f => f.id)).toEqual([2, 3]);
  });
  it("planned: a cab field without a stop time is on an open ticket", () => {
    const tickets = [{
      date: "2026-06-14", team_view: true, queue_status: "queued", selectedFields: sel(1, 2),
      fieldSchedule: [{ id: 1, actualTimeEnd: "10:00", actualDateEnd: "2026-06-14" }, { id: 2 }],
    }];
    expect(fields.filter(makeFieldFilter(filters({ planned: "yes" }), ctx(tickets))).map(f => f.id)).toEqual([2]);
    expect(fields.filter(makeFieldFilter(filters({ planned: "no" }), ctx(tickets))).map(f => f.id)).toEqual([1, 3]);
  });
  it("not sprayed in N days keeps never-sprayed fields and drops recent ones", () => {
    const tickets = [
      { date: "2026-06-10", selectedFields: sel(1) },  // 5 days ago
      { date: "2026-05-01", selectedFields: sel(2) },  // 45 days ago
    ];
    expect(fields.filter(makeFieldFilter(filters({ notSprayedDays: "14" }), ctx(tickets))).map(f => f.id)).toEqual([2, 3]);
  });
});
