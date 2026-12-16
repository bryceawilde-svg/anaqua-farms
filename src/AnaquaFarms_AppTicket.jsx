import React, { useState, useRef, useEffect, useCallback } from "react";
import { supabase, SUPABASE_URL } from "./supabaseClient";
import { fmtAcres, fmtAcresShort, fmtTankVol, fmtGpa, fmtTemp, fmtWindSpeed, areaLabel, tankLabel, sprayRateLabel, windSpeedLabel, tempLabel, AC_TO_HA, GAL_TO_L, LB_TO_KG } from "./utils/units";
import { parseCSV, csvCell } from "./utils/csv";
import FieldMapPicker from "./FieldMapPicker";
import FieldFilter from "./FieldFilter";
import { AttachmentPicker, AttachmentStrip } from "./Attachments";
import { attachmentList } from "./utils/attachments";
import { avoidWinds, hazardLine, splitByWind, groupByWind, windList } from "./utils/drift";
import { DriftEditor, DriftBadge } from "./DriftRisks";
import { EMPTY_FIELD_FILTERS, makeFieldFilter, countFieldFilters, lastSprayedByField, sprayedDaysAgo, lastProductByField, daysAgo } from "./fieldFilters";
import BoundaryAssignMap from "./BoundaryAssignMap";
import ApplicatorView from "./ApplicatorView";
import FieldHistoryMap from "./FieldHistoryMap";
import ScoutingView from "./ScoutingView";
import ScoutingForm from "./ScoutingForm";
import TargetZoneBadge, { isTargetZone } from "./TargetZoneBadge";
import { SetupWizard, GetStartedCard, EmptyLibrary } from "./Onboarding";
import { buildSetupSteps } from "./utils/setupSteps";
import { authRedirectTo } from "./utils/site";
import HelpDrawer from "./HelpDrawer";
import CostButton from "./CostEstimate";
import JSZip from "jszip";
import * as shapefile from "shapefile";
import { QRCodeSVG } from "qrcode.react";
import { buildTheme, ACCENTS, DEFAULT_THEME } from "./utils/theme";
import { trialDaysLeft, aiErrorMessage } from "./utils/plan";
import Landing from "./Landing";

// ── Constants ──────────────────────────────────────────────────────────────────
// Full reference crop list — used as the org crop library default.
// CROP_TRAITS keys (Cotton, Corn, Soybean, Grain, Grain Sorghum) get
// GMO trait checkboxes; all others default to no trait UI.
const CROPS_LIST = [
  // Row Crops
  "Cotton","Corn","Soybean","Grain Sorghum","Forage Sorghum","Sorghum-Sudan",
  "Winter Wheat","Spring Wheat","Durum Wheat","Barley","Oats","Rye","Triticale",
  "Rice","Peanut","Sunflower","Canola","Flaxseed","Safflower","Mustard","Hemp",
  "Millet","Buckwheat","Sugar Beet","Sugarcane",
  // Pulse / Legume
  "Dry Bean","Navy Bean","Pinto Bean","Black Bean","Kidney Bean",
  "Chickpea","Lentil","Field Pea","Faba Bean","Cowpea","Edamame",
  // Forage / Hay
  "Alfalfa","Bermudagrass","Bahiagrass","Orchardgrass","Timothy",
  "Tall Fescue","Ryegrass","Bromegrass","Sudangrass","Clover","Hairy Vetch",
  // Vegetables
  "Tomato","Potato","Sweet Potato","Onion","Garlic","Lettuce","Spinach",
  "Cabbage","Broccoli","Cauliflower","Kale","Sweet Corn","Bell Pepper",
  "Chile Pepper","Cucumber","Squash","Pumpkin","Watermelon","Cantaloupe",
  "Celery","Carrot","Beet","Okra","Asparagus","Eggplant","Green Bean","Lima Bean",
  // Tree Fruits / Nuts
  "Apple","Peach","Pear","Plum","Cherry","Citrus","Pecan","Walnut","Almond","Pistachio","Avocado",
  // Small Fruits
  "Strawberry","Blueberry","Grape","Blackberry","Raspberry","Cranberry",
  // Specialty
  "Hops","Tobacco","Mint","Lavender","Ginseng",
  // Other
  "Fallow","Cover Crop","Pasture","Other",
];
const WIND_DIRS  = ["N","NE","E","SE","S","SW","W","NW"];

// Read the reset-link hash at load, before the supabase client strips it from the
// URL: "type=recovery" means open Set new password; an error means the link is spent.
const RESET_HASH = typeof window !== "undefined" ? new URLSearchParams(window.location.hash.slice(1)) : new URLSearchParams();
const RESET_LINK_OPENED = RESET_HASH.get("type") === "recovery";
// Set once someone signs in on this device, so a returning user's next visit opens
// on the sign-in form instead of the marketing page.
const RETURNING_KEY     = "boomlog:returning";
const markReturning     = () => { try { localStorage.setItem(RETURNING_KEY, "1"); } catch { /* storage blocked */ } };
const RESET_LINK_ERROR  = RESET_HASH.get("error_code") === "otp_expired"
  ? "That reset link has expired or was already used. Request a new one below."
  : (RESET_HASH.get("error_description") || "").replace(/\+/g, " ");

// ── Responsive helpers ────────────────────────────────────────────────────────
function useIsMobile(bp = 640) {
  const [mobile, setMobile] = useState(() => typeof window !== "undefined" ? window.innerWidth < bp : false);
  useEffect(() => {
    const handler = () => setMobile(window.innerWidth < bp);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, [bp]);
  return mobile;
}

// Responsive grid: 1 col on mobile, multi col on desktop
function rGrid(mobileCols, desktopCols, isMobile) {
  const cols = isMobile ? mobileCols : desktopCols;
  return `repeat(${cols}, 1fr)`;
}

const WALES_ORDER  = ["W","A","L","E","S","WDG","WP","D"];

// ── GMO Trait × Herbicide Tolerance Reference ────────────────────────────────
// Keys must match the trait logic in the AI crop-safety prompt.
// label format: "Trait System (Active Ingredient / Brand)"
const CROP_TRAITS = {
  Cotton: [
    { key: "glyphosate",  label: "Glyphosate — RR Flex / XtendFlex / Enlist E3" },
    { key: "glufosinate", label: "Glufosinate — LibertyLink / XtendFlex / Enlist E3 / TwinLink" },
    { key: "2,4-D",       label: "2,4-D Choline — Enlist E3 (Enlist One / Enlist Duo)" },
    { key: "dicamba",     label: "Dicamba — XtendFlex / Xtend (XtendiMax / Engenia / Tavium)" },
  ],
  Corn: [
    { key: "glyphosate",  label: "Glyphosate — Roundup Ready 2 / SmartStax" },
    { key: "glufosinate", label: "Glufosinate — LibertyLink / SmartStax" },
    { key: "2,4-D",       label: "2,4-D Choline — Enlist Corn (Enlist One / Enlist Duo)" },
  ],
  Soybean: [
    { key: "glyphosate",  label: "Glyphosate — Roundup Ready 2 / RR2 Xtend" },
    { key: "glufosinate", label: "Glufosinate — LibertyLink (Ignite / Liberty 280)" },
    { key: "2,4-D",       label: "2,4-D Choline — Enlist E3 (Enlist One / Enlist Duo)" },
    { key: "dicamba",     label: "Dicamba — RR2 Xtend / XtendFlex (XtendiMax / Engenia / Tavium)" },
  ],
  // Grain sorghum (legacy key "Grain" kept for existing DB records)
  // "Grain Sorghum" is the new canonical name — both show the same traits
  Grain: [
    { key: "double-team", label: "Double Team — Quizalofop (Aggressor / Sequence)" },
    { key: "inzen",       label: "Inzen — Nicosulfuron (Zest / Nicosulfuron generics)" },
  ],
  "Grain Sorghum": [
    { key: "double-team", label: "Double Team — Quizalofop (Aggressor / Sequence)" },
    { key: "inzen",       label: "Inzen — Nicosulfuron (Zest / Nicosulfuron generics)" },
  ],
};
// Crops always treated as conventional (no GMO tolerance traits available)
const NON_GMO_CROPS = ["Sorghum","Forage Sorghum","Sorghum-Sudan"];
// Keys that indicate a Grain/Grain Sorghum field is GMO (not conventional)
const GRAIN_GMO_TRAITS = ["double-team", "inzen"];
// All crop names that map to grain sorghum logic (GMO possible but not default)
const GRAIN_SORGHUM_CROPS = ["Grain", "Grain Sorghum"];
const FORM_LABELS  = {
  L:"Liquid Flowable / SC", E:"Emulsifiable Concentrate (EC)", S:"Soluble Liquid (SL)",
  WDG:"Water Dispersible Granule / DF", WP:"Wettable Powder", D:"Dry Flowable", A:"Adjuvant / Surfactant",
};

// ── Helpers ────────────────────────────────────────────────────────────────────
const OZ_PER_GAL = 128;

// Round a raw oz value UP to the nearest ¼ gallon (32 oz), return result in oz.
// Uses a 0.01 oz epsilon snap: if the value is already within 0.01 oz of a
// ¼-gal boundary (floating-point drift from a previously back-calculated rate),
// it snaps DOWN to that boundary instead of rounding up to the next one.
function roundToQtrGal(oz) {
  const QTR = OZ_PER_GAL / 4; // 32 oz per ¼ gal
  const nearest = Math.round(oz / QTR) * QTR;
  if (Math.abs(oz - nearest) < 0.01) return nearest;
  return Math.ceil(oz / QTR) * QTR;
}

// Format oz as fractional gallons (e.g. 37½ gal, 8¼ gal)
function fmtOzAsDecimalGal(totalOz) {
  if (!totalOz || isNaN(totalOz) || totalOz <= 0) return null;
  const gals = totalOz / OZ_PER_GAL;
  // Snap to nearest ¼ gal
  const rounded = Math.round(gals * 4) / 4;
  const whole = Math.floor(rounded);
  const frac  = Math.round((rounded - whole) * 4); // 0,1,2,3 → 0,¼,½,¾
  const fracStr = ["", "¼", "½", "¾"][frac] || "";
  if (whole === 0) return `${fracStr} gal`;
  return fracStr ? `${whole}${fracStr} gal` : `${whole} gal`;
}

// Verified label data sent with every AI request so the model never guesses active ingredients
function chemForAI(c) {
  return { name: c.name, epa: c.epa || "", activeIngredient: c.activeIngredient || "", formType: c.formType || "" };
}

// Spot sprayers only cover part of each acre. The broadcast gal/acre stays on the
// ticket for the operator; every tank and load calculation uses the reduced rate.
function calcGpa({ galPerAcre, targetZone, targetZonePct }) {
  const gpa = parseFloat(galPerAcre)    || 0;
  const pct = parseFloat(targetZonePct) || 0;
  return targetZone && pct > 0 && pct < 100 ? gpa * (1 - pct / 100) : gpa;
}

function calcTotals({ tankSize, galPerAcre, targetZone, targetZonePct, totalAcres, ratePerAcre }) {
  const ts  = parseFloat(tankSize)    || 0;
  const gpa = calcGpa({ galPerAcre, targetZone, targetZonePct });
  const ta  = parseFloat(totalAcres)  || 0;
  const rpa = parseFloat(ratePerAcre) || 0;
  const acreLoads      = ts > 0 && gpa > 0 ? ts / gpa : 0;
  // Use Math.round when ta/acreLoads is within 0.002 of a whole number — avoids
  // floating-point errors when gal/acre was back-calculated from a whole-load target
  const rawLoadCount   = acreLoads > 0 ? ta / acreLoads : 0;
  const fullLoads      = ta > 0 && acreLoads > 0
    ? (Math.abs(rawLoadCount - Math.round(rawLoadCount)) < 0.002
        ? Math.round(rawLoadCount)
        : Math.floor(rawLoadCount))
    : 0;
  const partialAcresRaw = acreLoads > 0 ? ta - fullLoads * acreLoads : 0;
  // Snap to zero if within 0.1 acres — floating-point artifact from back-calculated gal/acre
  const partialAcres   = Math.abs(partialAcresRaw) < 0.1 ? 0 : partialAcresRaw;
  const totalPerTankRaw   = rpa * acreLoads;
  const partialPerTankRaw = rpa * partialAcres;
  return {
    acreLoads:          acreLoads    ? acreLoads.toFixed(2)    : "—",
    fullLoads:          fullLoads    || "—",
    totalPerTank:       totalPerTankRaw ? totalPerTankRaw.toFixed(2) : "—",
    acreLoadsRaw:       acreLoads,
    totalPerTankRaw,
    partialAcres:       partialAcres,
    partialLoads:       (fullLoads > 0 && partialAcres > 0.01) ? 1 : 0,
    partialPerTankRaw,
  };
}

// Format oz total as "X gal Y oz" breakdown
function fmtOzAsTankMeasure(totalOz) {
  if (!totalOz || isNaN(totalOz) || totalOz <= 0) return null;
  const gals = Math.floor(totalOz / OZ_PER_GAL);
  const oz   = Math.round(totalOz % OZ_PER_GAL);
  if (gals === 0) return `${oz} oz`;
  if (oz === 0)   return `${gals} gal`;
  return `${gals} gal ${oz} oz`;
}

// Format dry-oz value as "X lb Y oz" (16 dry oz = 1 lb)
function fmtDryOzAsLbOz(totalDryOz) {
  if (!totalDryOz || isNaN(totalDryOz) || totalDryOz <= 0) return null;
  const lbs = Math.floor(totalDryOz / 16);
  const oz  = Math.round(totalDryOz % 16);
  if (lbs === 0) return `${oz} dry oz`;
  if (oz  === 0) return `${lbs} lb`;
  return `${lbs} lb ${oz} oz`;
}

// Format oz as 2.5-gal jug count (e.g. "3.6 jugs") — legacy per-row checkbox
function fmtJugCount(totalOz) {
  if (!totalOz || isNaN(totalOz) || totalOz <= 0) return null;
  const jugs = (totalOz / OZ_PER_GAL) / 2.5;
  return `${parseFloat(jugs.toFixed(1))} jugs`;
}

const DRY_FORM_TYPES = ["WDG","WP","D","WG"];

// Label formulation codes (as printed on the product) that mix in the same WALES step
// as one of the app's bucket codes. Without this, SC/CS/EC products fall out of the
// printed mixing sequence and sort to the end of the tank.
const FORM_TYPE_ALIASES = { SC:"L", CS:"L", EC:"E" };
const walesKey = (formType) => FORM_TYPE_ALIASES[formType] || formType;

// True when a chemical's container size is measured in lb (not gal).
function chemContainerIsLb(chem) {
  const unitNorm = (chem?.unit || "oz").toLowerCase().replace(/\s+/g, "");
  return unitNorm === "dryoz" || unitNorm === "lb" || unitNorm === "lbs"
    || DRY_FORM_TYPES.includes(chem?.formType);
}

// Container count from library-level containerSize.
// containerSize is in gallons (liquid oz) or lb (dry formulations).
// Returns e.g. "3.8 containers"
function fmtContainerCount(totalRaw, chem) {
  const cs = parseFloat(chem?.containerSize);
  if (!cs || !totalRaw || isNaN(totalRaw) || totalRaw <= 0) return null;
  const unitNorm = (chem.unit || "oz").toLowerCase().replace(/\s+/g, "");
  const isLbContainer = chemContainerIsLb(chem);
  let count;
  if (isLbContainer) {
    // totalRaw is oz (weight) for "oz"/"dryoz" units, or lb for "lb" units
    if (unitNorm === "lb" || unitNorm === "lbs") {
      count = totalRaw / cs;
    } else {
      count = totalRaw / (cs * 16); // oz ÷ (lb * 16 oz/lb)
    }
  } else {
    count = totalRaw / (cs * OZ_PER_GAL); // fl oz ÷ (gal * 128 fl oz/gal)
  }
  return `${parseFloat(count.toFixed(2))} containers`;
}

// ── Cost estimate ─────────────────────────────────────────────────────────────
// Library price is $/gal for liquids and $/lb for dry, the same basis as
// containerSize. It is a planning number only and never goes onto a record.
function parsePrice(v) {
  const n = parseFloat(v);
  return isFinite(n) && n >= 0 ? n : null;
}

// Unit spellings seen in libraries and tickets: "dry oz", "oz (dry)", "fl oz"…
function costUnitKey(unit) {
  const u = (unit || "oz").toLowerCase().replace(/[\s()._-]+/g, "");
  if (u === "dryoz" || u === "ozdry") return "dryoz";
  if (u === "floz" || u === "ozfl" || u === "ozliquid" || u === "liquidoz") return "oz";
  if (u === "lbs") return "lb";
  return u;
}

function priceIsPerLb(chem) {
  const u = costUnitKey(chem?.unit);
  if (["lb", "lbs", "dryoz", "g", "kg"].includes(u)) return true;
  if (["gal", "pt", "qt", "l", "ml"].includes(u)) return false;
  return chemContainerIsLb(chem); // bare "oz" means weight oz on a dry formulation
}

// Rate units → gal (liquid basis) or lb (dry basis).
const TO_GAL = { oz: 1 / OZ_PER_GAL, gal: 1, pt: 1 / 8, qt: 1 / 4, l: 1 / GAL_TO_L, ml: 1 / (GAL_TO_L * 1000) };
const TO_LB  = { oz: 1 / 16, dryoz: 1 / 16, lb: 1, g: 1 / (LB_TO_KG * 1000), kg: 1 / LB_TO_KG };

// $/ac for one product at a rate in `unit`, or null when it can't be priced.
function chemCostPerAcre(ratePerAcre, unit, libChem) {
  const price = parsePrice(libChem?.price);
  const rate  = parseFloat(ratePerAcre);
  if (price == null || !(rate > 0)) return null;
  const chem = { ...libChem, unit: unit || libChem.unit };
  const u = costUnitKey(chem.unit);
  const factor = (priceIsPerLb(chem) ? TO_LB : TO_GAL)[u];
  return factor ? rate * factor * price : null;
}

// A price as it appears on an invoice ($ per `priceUnit`) → the library's basis
// ($/gal or $/lb for this chem). Blank unit means it's already on that basis.
// Returns undefined when the unit can't be converted (e.g. $/lb on a liquid).
function priceToBasis(rawPrice, priceUnit, chem) {
  const price = parsePrice(rawPrice);
  if (price == null) return null;
  if (!priceUnit) return price;
  const factor = (priceIsPerLb(chem) ? TO_LB : TO_GAL)[costUnitKey(priceUnit)];
  return factor ? +(price / factor).toFixed(4) : undefined;
}

// Lines for the $ pop-over. `items` are { name, ratePerAcre, unit }; the library
// is matched by product name, the way history and the WPS posting resolve it.
function costLines(items, library) {
  const byName = new Map((library || []).map(c => [c.name?.trim().toLowerCase(), c]));
  return items.map(it => {
    const lib = byName.get(it.name?.trim().toLowerCase());
    return { name: it.name, costPerAcre: lib ? chemCostPerAcre(it.ratePerAcre, it.unit, lib) : null };
  });
}

// Unified formatter: handles oz (→ gal+oz), dry oz (→ lb+oz), and other units
function fmtTankAmount(rawValue, unit) {
  const v = parseFloat(rawValue) || 0;
  if (!v) return "—";
  const u = (unit||"oz").toLowerCase().replace(/\s+/g,"");
  if (u === "oz")      return fmtOzAsTankMeasure(v) || "—";
  if (u === "dryoz")   return fmtDryOzAsLbOz(v) || "—";
  if (u === "gal")     return `${v % 1 === 0 ? v : v.toFixed(2)} gal`;
  if (u === "lb" || u === "lbs") return `${Math.round(v * 10)/10} lb`;
  if (u === "pt")  return `${Math.round(v * 10)/10} pt`;
  if (u === "qt")  return `${Math.round(v * 10)/10} qt`;
  return `${Math.round(v * 10)/10} ${unit}`;
}

// Normalise a unit string to a canonical lowercase key
function canonicalUnit(u) {
  const s = (u||"oz").trim().toLowerCase().replace(/\s+/g,"");
  if (s === "dryoz" || s === "dry oz" || s === "dry_oz") return "dry oz";
  if (s === "oz") return "oz";
  if (s === "lb" || s === "lbs") return "lb";
  return u; // pass through anything else
}

// Back-calc rate/acre from amount per tank.
// For liquid oz chemicals: amount is in gallons → multiply by OZ_PER_GAL.
// For dry/lb chemicals: amount is already in the rate unit (oz or lb) → no conversion.
function rateFromGalPerTank(galPerTank, acreLoads, isDryUnit) {
  if (!galPerTank || !acreLoads || acreLoads <= 0) return "";
  const factor = isDryUnit ? 1 : OZ_PER_GAL;
  return ((parseFloat(galPerTank) * factor) / acreLoads).toFixed(2);
}


function addMinutes(timeStr, minutes) {
  if (!timeStr) return "";
  const [h, m] = timeStr.split(":").map(Number);
  const total = h * 60 + m + Math.round(minutes);
  const hh = Math.floor(total / 60) % 24;
  const mm = total % 60;
  return `${String(hh).padStart(2,"0")}:${String(mm).padStart(2,"0")}`;
}

function fmtTime(t) {
  if (!t) return "—";
  const [h, m] = t.split(":").map(Number);
  const ampm = h >= 12 ? "PM" : "AM";
  const h12  = h % 12 || 12;
  return `${h12}:${String(m).padStart(2,"0")} ${ampm}`;
}

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({length: m+1}, (_, i) =>
    Array.from({length: n+1}, (_, j) => i === 0 ? j : j === 0 ? i : 0)
  );
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] = a[i-1] === b[j-1] ? dp[i-1][j-1]
        : 1 + Math.min(dp[i-1][j], dp[i][j-1], dp[i-1][j-1]);
  return dp[m][n];
}
function fmSimilarity(a, b) {
  const maxLen = Math.max(a.length, b.length);
  return maxLen === 0 ? 1 : (maxLen - levenshtein(a.toLowerCase(), b.toLowerCase())) / maxLen;
}

// Returns array of { id, name, acres, timeStart, timeEnd } in application order
function buildFieldSchedule(fields, globalStart, acresPerHour = 75) {
  let cursor = globalStart || "";
  return fields.map(f => {
    const start    = cursor;
    const minutes  = (parseFloat(f.acres) / acresPerHour) * 60;
    const end      = cursor ? addMinutes(cursor, minutes) : "";
    cursor         = end;
    return { id: f.id, name: f.name, acres: f.acres, timeStart: start, timeEnd: end, actualTimeStart: "", actualTimeEnd: "" };
  });
}

// Shared helper: resolves effective rate + calc totals for a chem row
function resolveChemRow(r, chem, acreLoadsRaw, form, totalAcres) {
  const unitNorm    = (chem.unit || "oz").toLowerCase().replace(/\s+/g, "");
  const isOzUnit    = unitNorm === "oz";
  const isDryOzUnit = unitNorm === "dryoz";
  let effRate = r.ratePerAcre;
  if (r.inputMode === "galtank" && r.galPerTank) {
    effRate = rateFromGalPerTank(r.galPerTank, acreLoadsRaw, chemContainerIsLb(chem));
  }
  const roundQtr = !!(r.roundQtrGal && isOzUnit);
  if (roundQtr && acreLoadsRaw > 0) {
    const calc0 = calcTotals({ ...form, totalAcres, ratePerAcre: effRate });
    if (calc0.totalPerTankRaw > 0) {
      effRate = (roundToQtrGal(calc0.totalPerTankRaw) / acreLoadsRaw).toFixed(4);
    }
  }
  const calc = calcTotals({ ...form, totalAcres, ratePerAcre: effRate });
  return { effRate, isOzUnit, isDryOzUnit, roundQtr, calc };
}

function printTicket(form, chemicals, totalAcres, fieldSchedule, orgName, isMetric) {
  // Unit helpers (module-level import not available here — inline conversions)
  const acDisp  = (ac) => isMetric ? `${(parseFloat(ac||0)*0.404686).toFixed(2)} ha` : `${parseFloat(ac||0).toFixed(2)} ac`;
  const galDisp = (g)  => isMetric ? `${(parseFloat(g||0)*3.78541).toFixed(0)} L`    : `${g} gal`;
  const gpaDisp = (g)  => isMetric ? `${(parseFloat(g||0)*3.78541/0.404686).toFixed(1)} L/ha` : `${g} gal/ac`;
  const tmpDisp = (f)  => isMetric ? `${(((parseFloat(f)||0)-32)*5/9).toFixed(1)}°C` : `${f}°F`;
  const wndDisp = (m)  => isMetric ? `${(parseFloat(m||0)*1.60934).toFixed(1)} km/h` : `${m} mph`;
  const { acreLoads, fullLoads, acreLoadsRaw, partialAcres } = calcTotals({ ...form, totalAcres });
  const hasPartial      = parseFloat(partialAcres) > 0.01;
  // Less acres than one full tank — only show the "this load" amount, no full-tank recipe
  const lessThanOneTank = parseFloat(totalAcres) > 0 && acreLoadsRaw > 0 && parseFloat(totalAcres) <= acreLoadsRaw;

  // Build resolved chem data once
  const chemRows = (form.chemRows || []).filter(r => r.chemId && (r.ratePerAcre || (r.inputMode === "galtank" && r.galPerTank)));
  const resolvedChems = chemRows.map(r => {
    const chem = chemicals.find(c => c.id === r.chemId);
    if (!chem) return null;
    const { effRate, isOzUnit, isDryOzUnit, roundQtr, calc } = resolveChemRow(r, chem, acreLoadsRaw, form, totalAcres);
    const fmtFull = (oz) => roundQtr && isOzUnit ? (fmtOzAsDecimalGal(oz) || "—") : fmtTankAmount(oz, chem.unit);
    // When lessThanOneTank but floating-point snapping rounds fullLoads up to 1 and collapses
    // partialAcres to 0, partialPerTankRaw becomes 0 — fall back to totalPerTankRaw for "this load."
    const partRaw = r.inputMode === "galtank"
      ? calc.totalPerTankRaw
      : (calc.partialPerTankRaw > 0 ? calc.partialPerTankRaw : (lessThanOneTank ? calc.totalPerTankRaw : 0));
    const fullFmt = fmtFull(calc.totalPerTankRaw);
    const partFmt = fmtFull(partRaw);
    const fullLbOz = isDryOzUnit ? fmtDryOzAsLbOz(calc.totalPerTankRaw) : null;
    const partLbOz = isDryOzUnit ? fmtDryOzAsLbOz(partRaw) : null;
    const useLibContainer = !!chem.containerSize;
    const jug2_5gal = !!(r.jug2_5gal && isOzUnit && !useLibContainer);
    const fullJugs = useLibContainer
      ? fmtContainerCount(calc.totalPerTankRaw, chem)
      : (jug2_5gal ? fmtJugCount(calc.totalPerTankRaw) : null);
    const partJugs = useLibContainer
      ? (partRaw > 0 ? fmtContainerCount(partRaw, chem) : null)
      : (jug2_5gal && partRaw > 0 ? fmtJugCount(partRaw) : null);
    return { chem, effRate, fullFmt, partFmt, fullLbOz, partLbOz, calc, roundQtr, isOzUnit, isDryOzUnit, jug2_5gal, fullJugs, partJugs };
  }).filter(Boolean);

  // Field list rows — no times
  const fieldRows = (form.selectedFields || []).map((f, i) => {
    const mapsUrl = f.centroid_lat && f.centroid_lng
      ? `https://maps.google.com/?q=${f.centroid_lat},${f.centroid_lng}&z=15`
      : null;
    const nameCell = mapsUrl
      ? `<a href="${mapsUrl}" style="color:#1a6fbe;text-decoration:underline;">${i+1}. ${f.name} 📍</a>`
      : `${i+1}. ${f.name}`;
    return `
    <tr>
      <td>${nameCell}</td>
      <td class="num">${parseFloat(f.acres).toFixed(2)}</td>
    </tr>`;
  }).join("");

  // Actual tank size for the "this load" case.
  // When partialAcres snapped to 0 (totalAcres ≈ acreLoadsRaw), treat as a full tank fill.
  const thisLoadTankGal = lessThanOneTank
    ? (!hasPartial ? String(parseFloat(form.tankSize || 0)) : (parseFloat(totalAcres) * calcGpa(form)).toFixed(2))
    : null;

  // Chem rows for when total acres < one full tank — use partial calc (= total acres × rate)
  // Sort chems in WALES order for mixing sequence
  const walesOrder2 = ["A","L","E","S","WDG","WP","D"];
  const circleColors2 = { A:"#4a7a20",L:"#2a5c0f",E:"#6a3a00",S:"#1a4a6a",WDG:"#5a3a7a",WP:"#7a3a00",D:"#4a4a00" };
  const sortByWales2 = (arr) => [...arr].sort((a,b) => {
    const ai = walesOrder2.indexOf(walesKey(a.chem.formType)); const bi = walesOrder2.indexOf(walesKey(b.chem.formType));
    return (ai===-1?99:ai) - (bi===-1?99:bi);
  });
  const colHdr = (isPartial) => `<tr>
    <th style="width:36px;text-align:center;padding:5px 4px;font-size:9px;color:#2a5c0f;background:#e6f5d0;text-transform:uppercase;">Step</th>
    <th style="padding:5px 8px;font-size:9px;color:#2a5c0f;background:#e6f5d0;text-transform:uppercase;">Product</th>
    <th style="padding:5px 8px;font-size:9px;color:${isPartial?"#c05000":"#1a7a20"};background:#e6f5d0;text-align:right;text-transform:uppercase;">Add to Tank</th>
  </tr>`;
  const fillRow2 = (target) => `<tr style="background:#e6f5d0">
    <td style="text-align:center;padding:7px 4px"><div style="background:#2a5c0f;color:#fff;font-size:12px;font-weight:900;border-radius:50%;width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;">✓</div></td>
    <td colspan="3" style="padding:7px 10px;font-size:13px;font-weight:900;color:#2a5c0f">
      Fill to ${target} gal
    </td>
  </tr>`;
  const buildRows = (chems, amtFn, lbOzFn, jugFn) => {
    const sorted = sortByWales2(chems);
    const water = `<tr style="background:#eef6ff">
      <td style="text-align:center;padding:7px 4px"><div style="background:#1a3a6a;color:#fff;font-size:11px;font-weight:900;border-radius:50%;width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;">1</div></td>
      <td colspan="3" style="padding:7px 10px;font-weight:700;font-size:12px;color:#1a3a6a">
        Fill tank ½ full — begin agitation
      </td>
    </tr>`;
    const rowTints = { A:"#f3faf0",L:"#f3faf0",E:"#fdf5f0",S:"#f0f5fa",WDG:"#f5f0fa",WP:"#faf0f0",D:"#f5f5f0" };
    return water + sorted.map(({ chem, effRate, roundQtr, isOzUnit, isDryOzUnit, ...rest }, i) => {
      const cc = circleColors2[walesKey(chem.formType)] || "#555";
      const rowBg = rowTints[walesKey(chem.formType)] || "#fff";
      const rateLabel = parseFloat(effRate||0).toFixed(2) + " " + chem.unit + "/ac"
        + (roundQtr && isOzUnit ? " ↑¼gal" : "");
      const lbOzLine = lbOzFn ? lbOzFn({ chem, effRate, roundQtr, isOzUnit, isDryOzUnit, ...rest }) : null;
      const jugLine  = jugFn  ? jugFn({ chem, effRate, roundQtr, isOzUnit, isDryOzUnit, ...rest }) : null;
      return `<tr style="background:${rowBg}">
        <td style="text-align:center;padding:8px 4px;border-bottom:1px solid #dde;border-left:3px solid ${cc}"><div style="background:${cc};color:#fff;font-size:11px;font-weight:900;border-radius:50%;width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;">${i+2}</div></td>
        <td style="padding:8px 10px;font-weight:700;font-size:12px;border-bottom:1px solid #dde">${chem.name}<div style="font-size:9px;font-weight:400;color:#aaa;margin-top:1px">${rateLabel}</div></td>
        <td style="padding:8px 10px;text-align:right;font-size:20px;font-weight:900;border-bottom:1px solid #dde">
          ${amtFn({ chem, effRate, roundQtr, isOzUnit, isDryOzUnit, ...rest })}
          ${lbOzLine ? `<div style="font-size:10px;font-weight:400;color:#888;margin-top:1px">${lbOzLine}</div>` : ""}
          ${jugLine  ? `<div style="font-size:10px;font-weight:700;color:#7a3a9a;margin-top:1px">${jugLine}</div>` : ""}
        </td>
      </tr>`;
    }).join("");
  };

  const thisLoadChemRows = buildRows(
    resolvedChems,
    ({partFmt,fullFmt}) => `<span style="color:#c05000">${partFmt||fullFmt}</span>`,
    ({isDryOzUnit,partLbOz,fullLbOz}) => isDryOzUnit ? (partLbOz||fullLbOz) : null,
    ({partJugs,fullJugs}) => partJugs || fullJugs || null
  ) + fillRow2(thisLoadTankGal||"—");
  const fullChemRows = buildRows(
    resolvedChems,
    ({fullFmt}) => `<span style="color:#2a5c0f">${fullFmt}</span>`,
    ({isDryOzUnit,fullLbOz}) => isDryOzUnit ? fullLbOz : null,
    ({fullJugs}) => fullJugs || null
  ) + fillRow2(form.tankSize||"—");

  const partialTankGal  = hasPartial ? (parseFloat(partialAcres) * calcGpa(form)).toFixed(2) : "0";
  const partialChemCompact = hasPartial
    ? resolvedChems.map(({ chem, effRate, calc, roundQtr, isOzUnit, isDryOzUnit, jug2_5gal, partJugs }, pi) => {
        const amt = roundQtr && isOzUnit
          ? (fmtOzAsDecimalGal(calc.partialPerTankRaw) || "—")
          : fmtTankAmount(calc.partialPerTankRaw, chem.unit);
        const lbOzSub = isDryOzUnit ? fmtDryOzAsLbOz(calc.partialPerTankRaw) : null;
        return `<tr${pi%2===1?' style="background:#fff8f4;"':''}>
          <td style="padding:3px 6px;font-size:9px;color:#111;border-bottom:1px solid #f0c090">${chem.name}</td>
          <td style="padding:3px 6px;font-size:9px;color:#111;text-align:right;border-bottom:1px solid #f0c090;white-space:nowrap">
            ${amt}
            ${lbOzSub ? `<div style="font-size:7.5px;color:#888">${lbOzSub}</div>` : ""}
            ${jug2_5gal && partJugs ? `<div style="font-size:7.5px;font-weight:700;color:#7a3a9a">${partJugs}</div>` : ""}
          </td>
        </tr>`;
      }).join("")
    : "";
  const partialCard = hasPartial ? `
  <div style="flex:1;min-width:0;">
    <div style="font-size:8px;font-weight:900;color:#fff;background:#c05000;padding:2px 7px;border-radius:3px 3px 0 0;text-transform:uppercase;letter-spacing:.06em;">Last Load &mdash; ${acDisp(partialAcres)}</div>
    <table style="border-collapse:collapse;width:100%;border:1.5px solid #f0c090;border-top:none;">
      <thead><tr>
        <th style="padding:3px 6px;font-size:8px;color:#c05000;background:#fff5ee;text-transform:uppercase;text-align:left;">Product</th>
        <th style="padding:3px 6px;font-size:8px;color:#c05000;background:#fff5ee;text-transform:uppercase;text-align:right;white-space:nowrap;">Amount</th>
      </tr></thead>
      <tbody>
        ${partialChemCompact}
        <tr style="background:#eef6ff;">
          <td style="padding:3px 6px;font-size:9px;color:#1a3a6a;border-top:1px solid #dde;">Water</td>
          <td style="padding:3px 6px;text-align:right;font-size:9px;color:#1a3a6a;border-top:1px solid #dde;white-space:nowrap;">Fill to ${galDisp(partialTankGal)}</td>
        </tr>
      </tbody>
    </table>
  </div>` : "";

  // Tank Setup section: compact card (~1/3 width), sits beside the chemical mix table
  // tdL = label cell (nowrap so labels stay on one line), tdV = value cell (wraps freely)
  const tdL  = `padding:4px 8px;border-bottom:1px solid #eef5e8;white-space:nowrap;color:#555;`;
  const tdV  = `padding:4px 8px;border-bottom:1px solid #eef5e8;text-align:right;color:#111;`;
  const tdLZ = `padding:4px 8px;white-space:nowrap;color:#555;`;
  const tdVZ = `padding:4px 8px;text-align:right;color:#111;`;
  const tintA = `background:#f3faf0;`;
  const tankSetupHtml = `<div style="border:1px solid #c8dbb0;">
    <div style="background:#2a5c0f;color:#fff;font-size:9px;font-weight:900;padding:3px 8px;letter-spacing:.06em;text-transform:uppercase;">Tank Setup</div>
    <table style="font-size:11px;font-weight:700;border-collapse:collapse;width:100%;">
      ${lessThanOneTank ? `
      <tr style="${tintA}"><td style="${tdL}">${isMetric?"L / ha":"Gal / Acre"}</td><td style="${tdV}">${isMetric?gpaDisp(form.galPerAcre):(form.galPerAcre||"—")}</td></tr>
      <tr><td style="${tdL}">${isMetric?"Total Area":"Total Acres"}</td><td style="${tdV}">${acDisp(totalAcres)}</td></tr>
      <tr style="${tintA}"><td style="${tdL}">Fill Tank To</td><td style="${tdV}color:#c05000;">${galDisp(thisLoadTankGal)}</td></tr>
      <tr><td style="${tdLZ}">Pressure</td><td style="${tdVZ}">${form.pressure||"—"} PSI</td></tr>
      ` : `
      <tr style="${tintA}"><td style="${tdL}">Tank Size</td><td style="${tdV}">${galDisp(form.tankSize)}</td></tr>
      <tr><td style="${tdL}">${isMetric?"L / ha":"Gal / Acre"}</td><td style="${tdV}">${isMetric?gpaDisp(form.galPerAcre):(form.galPerAcre||"—")}</td></tr>
      <tr style="${tintA}"><td style="${tdL}">${isMetric?"ha / Load":"Acres / Load"}</td><td style="${tdV}">${acreLoads}</td></tr>
      <tr><td style="${tdL}"># of Loads</td><td style="${tdV}">${fullLoads} full${hasPartial?` <span style="color:#c05000;">+ partial</span>`:""}</td></tr>
      <tr style="${tintA}"><td style="${tdLZ}">Pressure</td><td style="${tdVZ}">${form.pressure||"—"} PSI</td></tr>
      `}
    </table>
  </div>`;

  // WALES Mixing Order
  const walesSteps = [
    { key:"A",   color:"#4a7a20", label:"ADJUVANTS / SURFACTANTS",         detail:"Add adjuvants, surfactants, or compatibility agents" },
    { key:"L",   color:"#2a5c0f", label:"LIQUID FLOWABLES / SC / CS",      detail:"Add liquid flowables, suspension concentrates" },
    { key:"E",   color:"#6a3a00", label:"EMULSIFIABLE CONCENTRATES (EC)",  detail:"Add EC formulations with continuous agitation" },
    { key:"S",   color:"#1a4a6a", label:"SOLUBLE LIQUIDS (SL)",            detail:"Add soluble liquids and soluble concentrates" },
    { key:"WDG", color:"#5a3a7a", label:"WATER DISPERSIBLE GRANULES / DF", detail:"Pre-mix WDGs/DFs in small water first, then add" },
    { key:"WP",  color:"#7a3a00", label:"WETTABLE POWDERS",                detail:"Pre-slurry wettable powders before adding" },
    { key:"D",   color:"#4a4a00", label:"DRY FLOWABLES",                   detail:"Add dry flowables last" },
  ];
  const usedTypes = [...new Set(resolvedChems.map(r => walesKey(r.chem.formType)).filter(Boolean))];
  const walesRows = walesSteps
    .filter(s => usedTypes.includes(s.key))
    .map((s, i) => {
      const chems = resolvedChems.filter(r => walesKey(r.chem.formType) === s.key);
      const names = chems.map(r => {
        const fmtAmt = r.roundQtr && r.isOzUnit
          ? (fmtOzAsDecimalGal(r.calc.totalPerTankRaw) || "—")
          : fmtTankAmount(r.calc.totalPerTankRaw, r.chem.unit);
        const lbOzSub = r.isDryOzUnit ? fmtDryOzAsLbOz(r.calc.totalPerTankRaw) : null;
        const jugSub  = r.fullJugs || (r.jug2_5gal ? fmtJugCount(r.calc.totalPerTankRaw) : null);
        return `${r.chem.name} — ${fmtAmt}${lbOzSub ? ` <span style="font-size:9px;color:#888">(${lbOzSub})</span>` : ""}${jugSub ? ` <span style="font-size:9px;font-weight:700;color:#7a3a9a">(${jugSub})</span>` : ""}`;
      }).join("<br/>");
      return `<tr>
        <td style="padding:7px 8px;text-align:center;border-bottom:1px solid #dde;vertical-align:middle;"><div style="background:${s.color};color:#fff;font-size:12px;font-weight:900;border-radius:50%;width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;">${i+2}</div></td>
        <td style="padding:7px 8px;border-bottom:1px solid #dde;font-size:12px;font-weight:700;" colspan="2">${names}</td>
      </tr>`;
    }).join("");
  const walesSectionHtml = usedTypes.length ? `
  <h3 style="background:#1a3a6a;margin-top:14px">WALES MIXING ORDER — FOLLOW THIS SEQUENCE</h3>
  <table style="width:100%;border-collapse:collapse;border:1.5px solid #b0c8e8;border-top:none;font-size:11px;">
    <thead><tr style="background:#e8f0ff;">
      <th style="width:44px;padding:5px 8px;font-size:9px;font-weight:900;color:#1a3a6a;text-transform:uppercase;text-align:center;">Step</th>
      <th style="padding:5px 8px;font-size:9px;font-weight:900;color:#1a3a6a;text-transform:uppercase;" colspan="2">Mix Step</th>
    </tr></thead>
    <tbody>
      <tr style="background:#f0f8ff;">
        <td style="padding:7px 8px;text-align:center;border-bottom:1px solid #dde;vertical-align:middle;"><div style="background:#1a3a6a;color:#fff;font-size:12px;font-weight:900;border-radius:50%;width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;">1</div></td>
        <td style="padding:7px 8px;border-bottom:1px solid #dde;vertical-align:middle;"><div style="font-size:10px;font-weight:900;color:#1a3a6a;text-transform:uppercase;letter-spacing:.05em;">WATER — Start Here</div><div style="font-size:9px;color:#888;margin-top:1px;">Fill tank ½ full &mdash; begin agitation</td>
      </tr>
      ${walesRows}
      <tr style="background:#e6f5d0;">
        <td style="padding:7px 8px;text-align:center;vertical-align:middle;"><div style="background:#2a5c0f;color:#fff;font-size:14px;font-weight:900;border-radius:50%;width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;">✓</div></td>
        <td style="padding:7px 8px;vertical-align:middle;"><div style="font-size:10px;font-weight:900;color:#2a5c0f;text-transform:uppercase;letter-spacing:.05em;">Fill to ${galDisp(lessThanOneTank ? thisLoadTankGal : (form.tankSize||"0"))}</td>
      </tr>
    </tbody>
  </table>` : "";

  // Chem section heading and content depend on scenario
  const chemSectionHtml = lessThanOneTank ? `
  <div style="display:flex;gap:10px;align-items:flex-start;margin-bottom:8px;">
    <div style="flex:3;min-width:0;border-top:3px solid #2a5c0f;border-radius:3px 3px 0 0;">
      <h3 style="font-size:9px;display:block;border-radius:0;width:100%;">Chemical Mix &mdash; This Load (${acDisp(totalAcres)} &mdash; ${galDisp(thisLoadTankGal)})</h3>
      <table><thead>${colHdr(true)}</thead><tbody>${thisLoadChemRows}</tbody></table>
    </div>
    <div style="flex:1;min-width:0;border-top:3px solid #2a5c0f;border-radius:3px 3px 0 0;">${tankSetupHtml}</div>
  </div>` : `
  <div style="display:flex;gap:10px;align-items:flex-start;margin-bottom:8px;">
    <div style="flex:3;min-width:0;border-top:3px solid #2a5c0f;border-radius:3px 3px 0 0;">
      <h3 style="font-size:9px;display:block;border-radius:0;width:100%;">Chemical Mix &mdash; Full Tank (${galDisp(form.tankSize)})</h3>
      <table><thead>${colHdr(false)}</thead><tbody>${fullChemRows}</tbody></table>
    </div>
    <div style="flex:1;min-width:0;border-top:3px solid #2a5c0f;border-radius:3px 3px 0 0;">${tankSetupHtml}</div>
  </div>`;

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"/>
<title>${orgName || "BoomLog"} – Application Ticket</title>
<style>
  * { box-sizing:border-box; margin:0; padding:0; }
  body { font-family:system-ui,-apple-system,"Helvetica Neue",Arial,sans-serif; font-size:9.5px; color:#111; background:#fff; }
  .page { padding:10px 14px; max-width:700px; margin:0 auto; }

  .header { display:flex; justify-content:space-between; align-items:center;
    background:#fff; color:#111; border-radius:7px; padding:6px 12px; margin-bottom:7px;
    border:1.5px solid #ddd; }
  .farm { font-size:15px; font-weight:900; color:#111; letter-spacing:.02em; }
  .farm-sub { font-size:8px; color:#555; margin-top:1px; }
  .ticket-title { font-size:11px; font-weight:700; text-align:right; color:#111; }
  .ticket-meta  { font-size:8px; color:#555; text-align:right; margin-top:2px; }
  .ticket-num   { font-size:22px; font-weight:900; color:#111; font-family:monospace;
    background:rgba(0,0,0,.06); border-radius:5px; padding:1px 10px; }

  .prime-box { background:#fff8e0; border:1.5px solid #e0a020; border-radius:6px;
    padding:6px 10px; margin-bottom:7px; display:flex; gap:8px; align-items:flex-start; }
  .prime-title { font-size:11px; font-weight:900; color:#7a5000; }
  .prime-sub   { font-size:8px; font-weight:400; color:#a07030; margin-left:4px; }
  .prime-body  { font-size:9px; color:#7a5000; margin-top:2px; }

  .conditions { display:flex; margin-bottom:7px; border:1px solid #c8dbb0; border-radius:5px; overflow:hidden; }
  .cond { flex:1; padding:5px 5px; text-align:center; border-right:1px solid #c8dbb0; }
  .cond:last-child { border-right:none; }
  .cond-lbl { font-size:7px; font-weight:900; color:#999; text-transform:uppercase; letter-spacing:.06em; display:block; }
  .cond-val { font-size:12px; font-weight:900; color:#111; line-height:1.1; margin-top:1px; }
  .cond-sub { font-size:8px; color:#888; }

  .sec { font-size:8px; font-weight:900; color:#fff; background:#2a5c0f;
    padding:3px 8px; letter-spacing:.08em; text-transform:uppercase;
    border-radius:4px 4px 0 0; margin-top:8px; display:block; }

  table { width:100%; border-collapse:collapse; }
  .bordered { border:1px solid #c8dbb0; border-top:none; border-radius:0 0 5px 5px; }
  th { background:#e6f5d0; color:#2a5c0f; font-size:8px; font-weight:900; padding:3px 6px;
       text-align:left; text-transform:uppercase; letter-spacing:.04em; border-bottom:1px solid #2a5c0f; }
  td { padding:4px 6px; border-bottom:1px solid #eee; vertical-align:middle; }
  .num { text-align:right; }
  .amt { font-weight:700; color:#2a5c0f; font-size:11px; }
  .partial { color:#c05000 !important; }
  .total-row td { background:#e6f5d0 !important; font-weight:900; color:#2a5c0f; }

  .tank-row { display:grid; grid-template-columns:repeat(4,1fr);
    border:1px solid #c8dbb0; border-top:none; background:#e6f5d0; }
  .tank-box { padding:7px 6px; text-align:center; border-right:1px solid #b8d8a0; }
  .tank-box:last-child { border-right:none; }
  .tank-lbl { font-size:7px; font-weight:900; color:#4a7a20; text-transform:uppercase;
    letter-spacing:.05em; display:block; margin-bottom:2px; }
  .tank-big  { font-size:20px; font-weight:900; color:#2a5c0f; line-height:1; }
  .tank-unit { font-size:10px; font-weight:400; }
  .ptag { color:#c05000; font-size:9px; font-weight:900; margin-top:2px; }
  .psi-bar { border:1px solid #c8dbb0; border-top:none; border-radius:0 0 5px 5px;
    padding:3px 10px; font-size:9px; color:#555; background:#fafff7; }

  .step-circle { width:20px; height:20px; border-radius:50%; display:inline-flex;
    align-items:center; justify-content:center; color:#fff; font-size:10px; font-weight:900; }
  .water-row td { background:#eef6ff !important; }
  .fill-row  td { background:#e6f5d0 !important; }
  .chem-amt  { font-size:16px; font-weight:900; color:#2a5c0f; }
  .chem-rate { font-size:9px; color:#888; }
  .chem-rei  { font-size:9px; font-weight:700; color:#c05000; }
  .bili { font-size:8px; color:#888; font-style:italic; margin-top:1px; }

  .partial-card { border:2px solid #e0a020; border-radius:5px; margin-top:8px; overflow:hidden; }
  .partial-hdr  { background:#e0a020; color:#fff; font-size:9px; font-weight:900;
    padding:4px 10px; letter-spacing:.03em; }
  .partial-sub  { font-size:8px; font-weight:400; color:rgba(255,255,255,.8); margin-left:3px; }
  .partial-card th { background:#fff4e0; color:#8a4800; }
  .partial-card td { border-bottom:1px solid #fce8c0; }
  .partial-amt  { font-size:16px; font-weight:900; color:#c05000; }

  .notes-box { border:1px solid #c8dbb0; border-radius:5px; padding:6px 10px;
    margin-top:8px; background:#f9fdf5; }
  .notes-lbl { font-size:7px; font-weight:900; color:#2a5c0f; text-transform:uppercase;
    letter-spacing:.1em; display:block; margin-bottom:2px; }

  .flush-box { background:#e8f4ff; border:1.5px solid #1a6a8a; border-radius:6px;
    padding:6px 10px; margin-top:8px; display:flex; gap:8px; align-items:flex-start; }
  .flush-title { font-size:11px; font-weight:900; color:#0e3a5c; }
  .flush-sub   { font-size:8px; font-weight:400; color:#4a8aaa; margin-left:4px; }

  /* Legacy classes kept for compatibility */
  .tank-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:6px; margin:6px 0 4px;
    background:#e6f5d0; border-radius:5px; padding:7px 10px; }
  .tank-item label { display:block; font-size:8px; font-weight:900; color:#4a7a20;
    text-transform:uppercase; letter-spacing:.05em; }
  .tank-item .bigval { font-size:18px; font-weight:900; color:#2a5c0f; line-height:1.1; }
  .tank-item .sub { font-size:8px; color:#7aaa40; }
  .tank-partial-tag { color:#c05000; font-size:9px; font-weight:900; margin-top:2px; }
  .partial-card-hdr { background:#e0a020; color:#fff; font-size:9px; font-weight:900;
    padding:4px 10px; }
  .notes-row { margin-top:8px; padding:5px 8px; background:#f9fdf5; border:1px solid #c8dbb0;
    border-radius:4px; font-size:9px; }
  .notes-row label { font-weight:700; color:#3a6b1a; font-size:8px; text-transform:uppercase;
    letter-spacing:.06em; display:block; margin-bottom:2px; }

  .footer { margin-top:8px; font-size:8px; color:#aaa; display:flex; justify-content:space-between;
    border-top:1px solid #eee; padding-top:4px; }
  @media print {
    body { font-size:9px; }
    .page { padding:6px 10px; }
    @page { margin:6mm 8mm; size:letter; }
    a[href] { color:#1a6fbe !important; text-decoration:underline !important; }
  }
</style>
</head>
<body>
<div class="page">

  <div class="header">
    <div>
      <div class="farm">${orgName || ""}</div>
    </div>
    <div>
      <div class="ticket-title">Application Ticket${form.ticketNumber ? ` #${String(form.ticketNumber).padStart(3,'0')}` : ''}${isTargetZone(form) ? ` <span style="display:inline-block;background:#f3eefc;color:#4a2a7a;border:1.5px solid #7a4ab0;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:900;letter-spacing:.04em;vertical-align:middle;">SPOT SPRAY</span>` : ""}</div>
      <div class="ticket-meta">Date: ${form.date || "___________"} &nbsp;|&nbsp; ${form.crop||""} &nbsp;|&nbsp; Printed: ${new Date().toLocaleDateString()}</div>
    </div>
  </div>

  ${(form.primeBoom || form.flushCleanout) ? `<div style="display:flex;gap:8px;margin-bottom:8px;">
    ${form.primeBoom ? `<div style="background:#fff8e0;border:1.5px solid #e0a020;border-radius:5px;padding:5px 10px;font-size:10px;font-weight:900;color:#7a5000;">⚠ PRIME BOOM</div>` : ""}
    ${form.flushCleanout ? `<div style="background:#e8f4ff;border:1.5px solid #1a6a8a;border-radius:5px;padding:5px 10px;font-size:10px;font-weight:900;color:#0e3a5c;">🚿 FLUSH REQUIRED</div>` : ""}
  </div>` : ""}

  ${chemSectionHtml}

  ${(() => {
    const fields = form.selectedFields || [];
    const PER_COL = 10;
    const COLS = 3;
    const chunkCount = Math.ceil(fields.length / (PER_COL * COLS)) || 1;
    let html = `<div style="margin-bottom:6px;">
      <div style="font-size:8px;font-weight:900;color:#fff;background:#2a5c0f;padding:2px 7px;border-radius:3px 3px 0 0;text-transform:uppercase;letter-spacing:.06em;display:inline-block;">Field List &mdash; ${acDisp(totalAcres)}</div>`;
    for (let chunk = 0; chunk < chunkCount; chunk++) {
      const start = chunk * PER_COL * COLS;
      const rowFields = fields.slice(start, start + PER_COL * COLS);
      html += `<div style="display:flex;gap:6px;margin-bottom:4px;">`;
      for (let col = 0; col < COLS; col++) {
        const colFields = rowFields.slice(col * PER_COL, col * PER_COL + PER_COL);
        if (!colFields.length) { html += `<div style="flex:1;"></div>`; continue; }
        html += `<div style="flex:1;min-width:0;">
          <table style="border-collapse:collapse;width:100%;border:1px solid #c8dbb0;font-size:8.5px;">
            <thead><tr>
              <th style="padding:2px 5px;background:#e6f5d0;color:#2a5c0f;text-align:left;">Field</th>
              <th style="padding:2px 5px;background:#e6f5d0;color:#2a5c0f;text-align:right;">Ac</th>
            </tr></thead>
            <tbody>${colFields.map((f, j) => {
              const globalIdx = start + col * PER_COL + j;
              const mapsUrl = f.centroid_lat && f.centroid_lng
                ? `https://maps.google.com/?q=${f.centroid_lat},${f.centroid_lng}&z=15` : null;
              const nameCell = mapsUrl
                ? `<a href="${mapsUrl}" style="color:#1a6fbe;text-decoration:underline;">${globalIdx+1}. ${f.name} 📍</a>`
                : `${globalIdx+1}. ${f.name}`;
              return `<tr style="border-top:1px solid #eef5e8;${j%2===1?'background:#f8fcf4;':''}">
                <td style="padding:2px 5px;">${nameCell}</td>
                <td style="padding:2px 5px;text-align:right;">${parseFloat(f.acres).toFixed(1)}</td>
              </tr>`;
            }).join("")}</tbody>
          </table>
        </div>`;
      }
      html += `</div>`;
    }
    html += `</div>`;
    return html;
  })()}

  <div style="display:flex;gap:10px;margin-bottom:8px;align-items:flex-start;">
    ${resolvedChems.length ? `<div style="flex:1;min-width:0;">
      <div style="font-size:8px;font-weight:900;color:#fff;background:#1a3a6a;padding:2px 7px;border-radius:3px 3px 0 0;text-transform:uppercase;letter-spacing:.06em;">Total Chemical Needed</div>
      <table style="border-collapse:collapse;width:100%;border:1.5px solid #b0c8e8;border-top:none;">
        <thead><tr>
          <th style="padding:3px 6px;font-size:8px;color:#1a3a6a;background:#e8f0ff;text-transform:uppercase;text-align:left;">Product</th>
          <th style="padding:3px 6px;font-size:8px;color:#1a3a6a;background:#e8f0ff;text-transform:uppercase;text-align:right;white-space:nowrap;">Total</th>
        </tr></thead>
        <tbody>${resolvedChems.map((r, ri) => {
          const allLoadsOz = r.calc.totalPerTankRaw * (parseInt(fullLoads)||0) + (hasPartial ? r.calc.partialPerTankRaw : 0);
          const fmt = r.roundQtr && r.isOzUnit
            ? (fmtOzAsDecimalGal(allLoadsOz) || "—")
            : fmtTankAmount(allLoadsOz, r.chem.unit);
          const lbOzSub = r.isDryOzUnit ? fmtDryOzAsLbOz(allLoadsOz) : null;
          const jugSub  = r.chem.containerSize ? fmtContainerCount(allLoadsOz, r.chem) : (r.jug2_5gal ? fmtJugCount(allLoadsOz) : null);
          return `<tr${ri%2===1?' style="background:#f4f7ff;"':''}>
            <td style="padding:3px 6px;font-size:9px;color:#111;">${r.chem.name}</td>
            <td style="padding:3px 6px;text-align:right;font-size:9px;color:#111;white-space:nowrap;">
              ${fmt}
              ${lbOzSub ? `<div style="font-size:7.5px;color:#888">${lbOzSub}</div>` : ""}
              ${jugSub  ? `<div style="font-size:7.5px;font-weight:700;color:#7a3a9a">${jugSub}</div>` : ""}
            </td>
          </tr>`;
        }).join("")}</tbody>
      </table>
    </div>` : `<div style="flex:1;"></div>`}
    ${hasPartial ? partialCard : ""}
  </div>

  ${form.notes ? `<div class="notes-row"><label>Notes</label>${form.notes}</div>` : ""}

  <div class="footer">
    <span>${orgName || "BoomLog"} &mdash; Application Ticket</span>
    <span>Printed ${new Date().toLocaleString()}</span>
  </div>
</div>
</body>
</html>`;

  const blob = new Blob([html], { type:"text/html" });
  const url  = URL.createObjectURL(blob);
  const w    = window.open(url, "_blank");
  if (!w) URL.revokeObjectURL(url);
}

// Only EPA-registered pesticides belong on TDA/REI records: drop adjuvants and anything
// without an EPA number. Keep in sync with supabase/functions/sheets-export.
// Ticket snapshots don't carry the formulation, so classify by name against the library.
const hasEpaNumber = (epa) => !/^(|n\/?a|none|-+|—)$/i.test((epa ?? "").trim());

function reportableTickets(tickets, chemicals) {
  const adjuvants = new Set(chemicals.filter(c => c.formType === "A").map(c => c.name?.trim().toLowerCase()));
  return tickets.flatMap(t => {
    const listed = t.chemicals.filter(c => hasEpaNumber(c.epa) && !adjuvants.has(c.name?.trim().toLowerCase()));
    if (t.chemicals.length && !listed.length) return []; // nothing reportable was applied
    return [{ ...t, chemicals: listed }];
  });
}

function downloadCSV(allTickets, orgName, isMetric, chemicals) {
  const tickets = reportableTickets(allTickets, chemicals);
  if (!tickets.length) return;
  const areaH  = isMetric ? "ha"    : "ac";
  const windH  = isMetric ? "km/h"  : "mph";
  const tempH  = isMetric ? "C"     : "F";
  const tankH  = isMetric ? "L"     : "gal";
  const spdH   = isMetric ? "L/ha"  : "gal/ac";
  const header = [
    "App Date","Actual Start","Actual Stop",`Location/Field`,`Area (${areaH})`,"Crop/Site","Target Pest",
    `Field Wind Speed (${windH})`,"Field Wind Dir",`Field Air Temp (${tempH})`,
    `Tank Size (${tankH})`,"Pressure (PSI)",spdH,"Target Zone %","Acre Loads","Full Loads",`Partial Load (${areaH})`,
    "Equipment","Licensed Applicator","Non-Licensed Applicator",
    "Product Name","Active Ingredient","EPA Reg #","REI","Rate/Acre","Unit","Total Applied","Notes"
  ].map(csvCell).join(",");

  const rows = tickets.flatMap(t => {
    const schedule = t.fieldSchedule || buildFieldSchedule(t.selectedFields, t.timeStart, t.acresPerHour || 75);
    const chems    = t.chemicals.length ? t.chemicals : [{ name:"", activeIngredient:"", epa:"", rei:"", ratePerAcre:"", unit:"", totalPerTank:"" }];
    return schedule.flatMap(fs =>
      chems.map(c => [
        fs.actualDateEnd || fs.actualDateStart || t.date,
        fs.actualTimeStart || fs.timeStart || "",
        fs.actualTimeEnd   || fs.timeEnd   || "",
        fs.name, fs.acres,
        t.crop, t.targetPest||"",
        (fs.fieldWeather?.windSpeed ?? t.windSpeed) || "",
        (fs.fieldWeather?.windDir   ?? t.windDir)   || "",
        (fs.fieldWeather?.airTemp   ?? t.airTemp)   || "",
        t.tankSize, t.pressure, t.galPerAcre, isTargetZone(t) ? parseFloat(t.targetZonePct) : "", t.acreLoads, t.fullLoads, t.partialAcres||"0",
        t.equipmentType||"", t.licensedApplicant||"", t.nonLicensedApplicant||"",
        c.name||"", c.activeIngredient||"", c.epa||"", c.rei||"",
        c.ratePerAcre||"", c.unit||"",
        (() => { const r = parseFloat(c.ratePerAcre), a = parseFloat(fs.acres); return (!isNaN(r) && r > 0 && !isNaN(a) && a > 0) ? `${(r * a).toFixed(2)} ${c.unit||""}`.trim() : ""; })(),
        t.notes||""
      ].map(csvCell).join(","))
    );
  });

  const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href = url;
  a.download = `${(orgName || "BoomLog").replace(/\s+/g,"_")}_TDA_Records_${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// Active ingredient strings are free text off a label; escape before interpolating into HTML.
function escHtml(v) {
  return String(v ?? "").replace(/[&<>"']/g, ch => (
    { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]
  ));
}

// Round-trip export of the chemical library: edit in Excel, re-import to update in place.
function downloadChemLibraryCSV(chemicals, orgName) {
  if (!chemicals.length) return;
  const header = ["ID","Chemical Name","EPA #","REI","Unit","Formulation Type","Container Size","Active Ingredient","Price","Price Unit"];
  const rows = chemicals.map(c => {
    const price = parsePrice(c.price);
    return [
      c.id, c.name || "", c.epa || "NA", c.rei || "", c.unit || "oz",
      c.formType || "L", c.containerSize ?? "", c.activeIngredient || "",
      price ?? "", price == null ? "" : (priceIsPerLb(c) ? "lb" : "gal"),
    ].map(csvCell).join(",");
  });
  const blob = new Blob([[header.map(csvCell).join(","), ...rows].join("\n")], { type: "text/csv" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href = url;
  a.download = `${(orgName || "Farm").replace(/\s+/g,"_")}_Chemical_Library_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// Blank CSV carrying exactly the columns handleChemCSV reads, so a list filled in
// off the labels imports with no column mapping. Header only, on purpose: an
// example row would import as a real chemical, and this library feeds filed records.
function downloadChemTemplateCSV() {
  const header = ["Chemical Name","EPA #","REI","Unit","Formulation Type","Container Size","Active Ingredient","Price","Price Unit"];
  const blob = new Blob([header.map(csvCell).join(",") + "\n"], { type: "text/csv" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href = url;
  a.download = "BoomLog_Chemical_Library_TEMPLATE.csv";
  a.click();
  URL.revokeObjectURL(url);
}

function downloadTDAReport(allTickets, orgName, chemicals) {
  const tickets = reportableTickets(allTickets, chemicals);
  if (!tickets.length) return;
  const rows = tickets.flatMap(t => {
    const schedule = t.fieldSchedule || buildFieldSchedule(t.selectedFields, t.timeStart, t.acresPerHour || 75);
    const chems    = t.chemicals.length ? t.chemicals : [{ name:"—", epa:"—", rei:"—", ratePerAcre:"—", unit:"—", totalPerTank:"—" }];
    return schedule.flatMap(fs =>
      chems.map(c => {
        const rateNum  = parseFloat(c.ratePerAcre);
        const acresNum = parseFloat(fs.acres);
        const totalAmt = (!isNaN(rateNum) && rateNum > 0 && !isNaN(acresNum) && acresNum > 0)
          ? `${(rateNum * acresNum).toFixed(2)} ${c.unit || ""}`.trim()
          : "—";
        const pest = Array.isArray(t.targetPest) ? t.targetPest.join(", ") : (t.targetPest || "—");
        return `
      <tr>
        <td>${fs.actualDateEnd || fs.actualDateStart || ""}</td>
        <td class="nowrap">${fmtTime(fs.actualTimeStart || fs.timeStart)}<br/><span class="sub">to ${fmtTime(fs.actualTimeEnd || fs.timeEnd)}</span></td>
        <td><strong>${fs.name}</strong></td>
        <td>${parseFloat(fs.acres).toFixed(2)} ac</td>
        <td>${t.crop}</td>
        <td>${pest}</td>
        <td>${c.name||"—"}</td>
        <td>${escHtml(c.activeIngredient)||"—"}</td>
        <td>${c.epa||"—"}</td>
        <td>${c.ratePerAcre||"—"} ${c.unit||""}/ac</td>
        <td><strong>${totalAmt}</strong></td>
        <td class="nowrap">${t.windSpeed||"—"} mph ${t.windDir||""}</td>
        <td>${t.airTemp||"—"}°F</td>
        <td>${t.equipmentType||"—"}</td>
        <td>${t.licensedApplicant||"—"}<br/><span class="sub">${t.licensedApplicantLicense||""}</span></td>
        <td>${t.nonLicensedApplicant||"—"}</td>
        <td>${t.notes||"—"}</td>
      </tr>`;
      })
    );
  }).join("");

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"/>
<title>${orgName || "BoomLog"} – TDA Pesticide Application Records</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Arial, sans-serif; font-size: 11px; color: #111; background: #fff; }
  .page { padding: 24px 28px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #2a5c0f; padding-bottom: 10px; margin-bottom: 16px; }
  .farm-name { font-size: 20px; font-weight: 700; color: #2a5c0f; }
  .farm-sub { font-size: 11px; color: #555; margin-top: 2px; }
  .report-title { font-size: 13px; font-weight: 700; text-align: right; color: #2a5c0f; }
  .report-meta { font-size: 10px; color: #777; text-align: right; margin-top: 2px; }
  .tda-note { background: #f0f7e8; border-left: 4px solid #2a5c0f; padding: 7px 12px; font-size: 10px; color: #3a6b1a; margin-bottom: 14px; border-radius: 0 4px 4px 0; }
  table { width: 100%; border-collapse: collapse; font-size: 10px; }
  thead tr { background: #2a5c0f; color: #fff; }
  th { padding: 6px 5px; text-align: left; font-size: 9px; text-transform: uppercase; letter-spacing: 0.04em; white-space: nowrap; }
  td { padding: 5px 5px; border-bottom: 1px solid #ddd; vertical-align: top; }
  tr:nth-child(even) td { background: #f7fbf4; }
  .sub { color: #888; font-size: 9px; }
  .nowrap { white-space: nowrap; }
  .footer { margin-top: 18px; border-top: 1px solid #ccc; padding-top: 8px; font-size: 9px; color: #888; display: flex; justify-content: space-between; }
  @media print { body { font-size: 10px; } .page { padding: 10px; } }
</style>
</head>
<body>
<div class="page">
  <div class="header">
    <div>
      <div class="farm-name">${orgName || ""}</div>
    </div>
    <div>
      <div class="report-title">TDA Pesticide Application Records</div>
      <div class="report-meta">Generated: ${new Date().toLocaleDateString()} · ${tickets.length} application(s)</div>
    </div>
  </div>
  <div class="tda-note">
    ⚠ Texas Department of Agriculture (TDA) Recordkeeping Report — Chapter 76, Texas Agriculture Code.
    Records must be retained for <strong>2 years</strong> from date of application.
  </div>
  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th>Time</th>
        <th>Location / Field</th>
        <th>Acres</th>
        <th>Crop / Site</th>
        <th>Target Pest</th>
        <th>Product Name</th>
        <th>Active Ingredient</th>
        <th>EPA Reg #</th>
        <th>Rate/Acre</th>
        <th>Total Applied</th>
        <th>Wind</th>
        <th>Air Temp</th>
        <th>Equipment</th>
        <th>Licensed Applicator / License</th>
        <th>Non-Licensed Applicator</th>
        <th>Notes</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="footer">
    <span>${orgName || "BoomLog"} · TDA Pesticide Application Records</span>
    <span>Printed: ${new Date().toLocaleString()}</span>
  </div>
</div>
</body>
</html>`;

  const blob = new Blob([html], { type: "text/html" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href = url;
  a.download = `${(orgName || "Farm").replace(/\s+/g,"_")}_TDA_Report_${new Date().toISOString().slice(0,10)}.html`;
  a.click();
  URL.revokeObjectURL(url);
}

// ── Styles ─────────────────────────────────────────────────────────────────────
const inp = {
  border:"1.5px solid #c8dbb0", borderRadius:6, padding:"10px 10px",
  fontSize:16, fontFamily:"inherit", background:"#f9fdf5", outline:"none", width:"100%",
  boxSizing:"border-box", WebkitAppearance:"none"
};
const sel  = { ...inp };
// App shadows inp/sel with themed mobile versions; these keep the originals reachable.
const inpBase = inp, selBase = sel;
const td   = { padding:"8px 8px", borderBottom:"1px solid #eef5e8", verticalAlign:"middle" };
const th   = { padding:"8px", background:"#2a5c0f", color:"#fff", fontSize:12, fontWeight:700, textAlign:"left", letterSpacing:"0.04em" };
const labelStyle  = { fontSize:14, fontWeight:700, color:"#3a6b1a", display:"block", marginBottom:4, letterSpacing:"0.03em" };
const card = { border:"1.5px solid #c8dbb0", borderRadius:8, padding:"14px 16px", background:"#f4fbee", marginBottom:16 };
const sectionTitle = { fontSize:11, fontWeight:800, color:"#2a5c0f", letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:10, borderBottom:"2px solid #c8dbb0", paddingBottom:4 };

// ── REI posting (public QR) ────────────────────────────────────────────────────

// 24 base64url chars ≈ 144 bits. Matches the token shape the rei_links CHECK and
// the /r/<token> route in main.jsx both enforce.
function newReiToken() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const reiPostingUrl = (token) => `${window.location.origin}/r/${token}`;

// 43 base64url chars (32 bytes). Longer than a posting token because this one is a
// credential: it pulls the full TDA record, licence numbers included.
function newExportToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const appsScriptSnippet = (token) => `// BoomLog TDA export — paste over the sign-in part of your Apps Script.
// Keep this token secret: it reads your full spray records.
const BOOMLOG_TOKEN = '${token}';

function fetchBoomLogRows() {
  const res = UrlFetchApp.fetch('${SUPABASE_URL}/functions/v1/sheets-export', {
    method: 'post',
    headers: { Authorization: 'Bearer ' + BOOMLOG_TOKEN },
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    throw new Error('BoomLog export failed: ' + res.getContentText());
  }
  return JSON.parse(res.getContentText()); // { headers, rows }
}`;

const BROWSER_TZ = (() => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; }
})();

const TIMEZONES = (() => {
  try { return Intl.supportedValuesOf("timeZone"); } catch {
    return ["America/Chicago","America/New_York","America/Denver","America/Phoenix",
            "America/Los_Angeles","America/Anchorage","Pacific/Honolulu","UTC"];
  }
})();

// Field-gate poster: sized to read from a vehicle, bilingual because the people
// who need it most often aren't reading the English line.
function printReiPoster(orgName, url, qrSvg) {
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>REI Posting — ${escHtml(orgName)}</title>
<style>
  @page { size: letter portrait; margin: 0.5in; }
  * { box-sizing: border-box; }
  body { margin:0; font-family: system-ui, 'Segoe UI', Roboto, sans-serif; color:#16211b;
         display:flex; flex-direction:column; align-items:center; text-align:center; }
  .farm  { font-size:26px; font-weight:800; margin:4px 0 0; }
  .kicker{ font-size:13px; font-weight:800; letter-spacing:.14em; text-transform:uppercase; color:#167a45; }
  h1     { font-size:42px; font-weight:800; margin:14px 0 2px; line-height:1.05; }
  h2     { font-size:25px; font-weight:700; margin:0 0 16px; color:#54635a; }
  .qr    { border:3px solid #16211b; border-radius:14px; padding:16px; line-height:0; }
  .qr svg{ width:3.5in; height:3.5in; }
  .scan  { font-size:23px; font-weight:800; margin:18px 0 2px; }
  .scan2 { font-size:19px; font-weight:600; color:#54635a; margin:0 0 14px; }
  .url   { font-family: ui-monospace, Consolas, monospace; font-size:14px; color:#54635a;
           border:1.5px solid #dbe1d6; border-radius:8px; padding:7px 13px; }
  .note  { font-size:13px; color:#54635a; line-height:1.5; max-width:5.6in; margin-top:16px; }
  .foot  { margin-top:auto; padding-top:18px; font-size:11px; color:#94a399; }
</style></head>
<body>
  <div class="kicker">Restricted-entry posting</div>
  <div class="farm">${escHtml(orgName || "BoomLog")}</div>
  <h1>Which fields<br/>are safe to enter?</h1>
  <h2>¿Cuáles campos se pueden entrar?</h2>
  <div class="qr">${qrSvg}</div>
  <div class="scan">Scan with your phone camera</div>
  <div class="scan2">Escanee con la cámara de su teléfono</div>
  <div class="url">${escHtml(url)}</div>
  <div class="note">
    Shows every field sprayed recently and the time each one becomes safe to enter.
    Updates on its own — no app and no password needed.<br/>
    <em>Muestra cada campo aplicado y la hora en que se puede entrar. Se actualiza solo.</em>
  </div>
  <div class="foot">${escHtml(orgName || "BoomLog")} · posted ${new Date().toLocaleDateString()} · generated by BoomLog</div>
</body></html>`;

  const blob = new Blob([html], { type: "text/html" });
  const u    = URL.createObjectURL(blob);
  const w    = window.open(u, "_blank");
  if (!w) URL.revokeObjectURL(u);
}

// ── Sub-components ─────────────────────────────────────────────────────────────
function FieldTag({ field, onRemove, onAcresChange, isMobile = false, theme = DEFAULT_THEME }) {
  const [editing, setEditing] = React.useState(false);
  const [val, setVal]         = React.useState("");
  const origAcres = field._origAcres ?? field.acres;
  const modified  = parseFloat(field.acres) !== parseFloat(origAcres);

  const startEdit = (e) => {
    e.stopPropagation();
    setVal(String(field.acres));
    setEditing(true);
  };
  const commit = () => {
    const parsed = parseFloat(val);
    if (!isNaN(parsed) && parsed > 0) onAcresChange(parsed);
    setEditing(false);
  };
  const onKey = (e) => {
    if (e.key === "Enter") commit();
    if (e.key === "Escape") setEditing(false);
  };

  return (
    <span style={{
      display:"inline-flex", alignItems:"center", gap:5,
      background: modified ? theme.tintAmber : theme.tintGreen,
      color: theme.onGreen, borderRadius:8,
      border: `1.5px solid ${modified ? theme.amber : "transparent"}`,
      padding:"4px 8px", fontSize:12.5, fontWeight:600, margin:"2px 4px 2px 0"
    }}>
      <span>{field.name}</span>
      {editing ? (
        <input
          autoFocus
          value={val}
          onChange={e => setVal(e.target.value)}
          onBlur={commit}
          onKeyDown={onKey}
          onClick={e => e.stopPropagation()}
          type="number" min="0.1" step="0.1"
          style={{
            width: isMobile ? 64 : 54, fontSize: isMobile ? 16 : 12, fontWeight:700,
            border:`1.5px solid ${theme.green}`, borderRadius:6,
            padding:"1px 4px", background: theme.input, color: theme.ink,
            outline:"none", fontFamily:"inherit"
          }}
        />
      ) : (
        <span
          onClick={startEdit}
          title={modified ? `Original: ${origAcres} ac — tap to edit` : "Tap to edit acres"}
          style={{
            opacity: modified ? 1 : 0.72, fontSize:11,
            cursor:"pointer", borderBottom:`1px dashed ${modified ? theme.amber : theme.onGreen}`,
            color: modified ? theme.amber : theme.onGreen, fontFamily:"'Space Grotesk',monospace",
            fontWeight: modified ? 700 : 600
          }}
        >({parseFloat(field.acres).toFixed(2)} ac{modified ? " ✎" : ""})</span>
      )}
      <button onClick={onRemove} aria-label={`Remove ${field.name}`} style={{
        background:"none", border:"none", cursor:"pointer",
        color: theme.onGreen, fontWeight:700, fontSize:15, lineHeight:1, padding:0, marginLeft:1
      }}>×</button>
    </span>
  );
}

function ChemTag({ chem, onRemove }) {
  return (
    <span style={{
      display:"inline-flex", alignItems:"center", gap:4,
      background:"#c8e0f8", color:"#0e3a6a", borderRadius:5,
      padding:"3px 9px", fontSize:12, fontWeight:600, margin:"2px 3px 2px 0",
      whiteSpace:"nowrap"
    }}>
      <span>{chem.name}</span>
      <button onClick={onRemove} style={{
        background:"none", border:"none", cursor:"pointer",
        color:"#0e3a6a", fontWeight:700, fontSize:13, lineHeight:1, padding:0, marginLeft:2
      }}>×</button>
    </span>
  );
}

function ChemicalRow({ chem, chemicals, tankSize, galPerAcre, totalAcres, onChange, onRemove, isMobile, theme }) {
  const t_ = theme || {
    card:"#f9fdf5", inputLine:"#c8dbb0", ink:"#1a3c08", ink2:"#555", mut:"#888",
    green:"#2a5c0f", onGreen:"#2a5c0f", tintGreen:"#e6f5d0", fill:"#f1f4ee",
    blue:"#1a6a8a", tintBlue:"#e8f4ff", input:"#fff", amber:"#7a3a9a", tintAmber:"#f5eeff",
  };
  const selected    = chemicals.find(c => c.id === chem.chemId);
  const baseUnit    = selected?.unit || "oz";          // library unit
  const inputMode   = chem.inputMode || "rate";        // "rate" | "galtank"
  const roundQtr    = !!chem.roundQtrGal;              // ¼ gal rounding toggle
  const unitNorm    = (baseUnit||"oz").toLowerCase().replace(/\s+/g,"");
  const isOzUnit    = unitNorm === "oz";               // liquid oz → gal+oz display
  const isDryOzUnit = unitNorm === "dryoz";            // dry oz → lb+oz display
  const jug2_5      = !!(chem.jug2_5gal && isOzUnit); // 2.5-gal jug display
  const { acreLoadsRaw } = calcTotals({ tankSize, galPerAcre, totalAcres, ratePerAcre: 0 });

  const isDryUnit = chemContainerIsLb(selected);

  // Effective rate/acre — either entered directly or back-calculated from amt/tank
  let effectiveRate = chem.ratePerAcre;
  if (inputMode === "galtank" && chem.galPerTank) {
    effectiveRate = rateFromGalPerTank(chem.galPerTank, acreLoadsRaw, isDryUnit);
  }

  // For the oz/ac label in gal/tank mode: if this is a partial-only load (totalAcres <
  // one full tank), back-calc from the actual acres being sprayed so the displayed
  // rate reflects what's going on the ground, not what a full tank would yield.
  const ta = parseFloat(totalAcres) || 0;
  const galtankLabelAcres = (inputMode === "galtank" && chem.galPerTank && ta > 0 && acreLoadsRaw > 0 && ta < acreLoadsRaw)
    ? ta : acreLoadsRaw;
  const galtankLabelRate = (inputMode === "galtank" && chem.galPerTank)
    ? rateFromGalPerTank(chem.galPerTank, galtankLabelAcres, isDryUnit)
    : effectiveRate;

  // When rounding is active: round the full-tank oz up to nearest ¼ gal,
  // then back-calculate a new effectiveRate from that rounded amount
  let roundedOzPerTank = null;
  let roundedEffectiveRate = effectiveRate;
  if (roundQtr && isOzUnit && acreLoadsRaw > 0) {
    const calc0    = calcTotals({ tankSize, galPerAcre, totalAcres, ratePerAcre: effectiveRate });
    const rawOz    = calc0.totalPerTankRaw;
    if (rawOz > 0) {
      roundedOzPerTank      = roundToQtrGal(rawOz);
      // back-calc rate so the rounded amount is used for all displays
      roundedEffectiveRate  = (roundedOzPerTank / acreLoadsRaw).toFixed(4);
    }
  }

  const displayRate = roundQtr && isOzUnit ? roundedEffectiveRate : effectiveRate;
  const calc        = calcTotals({ tankSize, galPerAcre, totalAcres, ratePerAcre: displayRate });
  const tankRaw     = calc.totalPerTankRaw;
  // galtank mode: amount is fixed per tank, not rate-based — partial load uses same quantity
  const partialRaw  = inputMode === "galtank" ? calc.totalPerTankRaw : calc.partialPerTankRaw;
  const partialAc   = calc.partialAcres;

  // Display helpers
  const fmtFull    = (rawVal) => roundQtr && isOzUnit
    ? (fmtOzAsDecimalGal(rawVal) || "—")
    : fmtTankAmount(rawVal, baseUnit);
  const fmtPartial = (rawVal) => roundQtr && isOzUnit
    ? (fmtOzAsDecimalGal(rawVal) || "—")
    : fmtTankAmount(rawVal, baseUnit);

  const tankDisplay    = fmtFull(tankRaw);
  const partialDisplay = partialAc > 0.01 ? fmtPartial(partialRaw) : null;
  // For dry oz: show lbs+oz conversion as sub-line
  const dryOzSubline   = isDryOzUnit && tankRaw > 0
    ? fmtDryOzAsLbOz(tankRaw) : null;
  // Container count — from library containerSize (takes priority) or legacy jug checkbox
  const hasLibraryContainer = !!(selected?.containerSize);
  const containerLabel      = hasLibraryContainer
    ? fmtContainerCount(tankRaw, selected)
    : (jug2_5 && isOzUnit && tankRaw > 0 ? fmtJugCount(tankRaw) : null);
  const containerLabelPartial = hasLibraryContainer
    ? fmtContainerCount(partialRaw, selected)
    : (jug2_5 && isOzUnit && partialRaw > 0 ? fmtJugCount(partialRaw) : null);

  // ── Card layout: left half = controls, right half = full tank ────────────────
  const lessThanOneTank = parseFloat(totalAcres) > 0 && acreLoadsRaw > 0 && parseFloat(totalAcres) <= acreLoadsRaw;
  const galtankLabel = isDryUnit ? (unitNorm === "lb" || unitNorm === "lbs" ? "lb/tank" : "oz/tank") : "gal/tank";

  if (isMobile) {
    const totalStr = lessThanOneTank ? (partialDisplay || tankDisplay) : tankDisplay;
    return (
      <div style={{ border:`1.5px solid ${t_.inputLine}`, borderRadius:13, padding:"11px 12px", background: t_.card }}>
        <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:9 }}>
          <span style={{ width:24, height:24, borderRadius:7, background: t_.tintBlue, color: t_.blue, fontSize:9, fontWeight:800, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
            {selected?.formType || "—"}
          </span>
          <span style={{ flex:1, fontSize:13.5, fontWeight:700, color: t_.ink, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{selected?.name || "—"}</span>
          <button onClick={onRemove} style={{ background:"none", border:"none", color: t_.mut, fontSize:20, lineHeight:1, cursor:"pointer", padding:"0 2px" }}>×</button>
        </div>

        <div style={{ display:"flex", alignItems:"center", gap:6, background: t_.fill, borderRadius:10, padding:3, marginBottom:9, width:"fit-content" }}>
          <button onClick={() => onChange("inputMode","rate")}
            style={{ padding:"6px 12px", border:"none", borderRadius:8, cursor:"pointer", fontSize:12, fontWeight:700,
              background: inputMode==="rate" ? t_.card : "transparent", color: inputMode==="rate" ? t_.ink : t_.mut }}>Rate / ac</button>
          <button onClick={() => onChange("inputMode","galtank")}
            style={{ padding:"6px 12px", border:"none", borderRadius:8, cursor:"pointer", fontSize:12, fontWeight:700,
              background: inputMode==="galtank" ? t_.card : "transparent", color: inputMode==="galtank" ? t_.ink : t_.mut }}>{galtankLabel}</button>
        </div>

        <div style={{ display:"flex", alignItems:"center", gap:10 }}>
          {inputMode === "rate" ? (
            <div style={{ display:"flex", alignItems:"center", gap:6 }}>
              <input value={chem.ratePerAcre} onChange={e => onChange("ratePerAcre", e.target.value)}
                style={{ width:70, border:`1.5px solid ${t_.inputLine}`, borderRadius:9, padding:8, fontSize:16, fontWeight:700, color: t_.ink, background: t_.input, textAlign:"center", fontFamily:"'Space Grotesk',monospace" }}
                placeholder="0" type="number" min="0" step="0.1"/>
              <span style={{ fontSize:12, color: t_.mut, fontWeight:600 }}>{baseUnit}/ac</span>
            </div>
          ) : (
            <div style={{ display:"flex", alignItems:"center", gap:6 }}>
              <input value={chem.galPerTank||""} onChange={e => onChange("galPerTank", e.target.value)}
                style={{ width:70, border:`1.5px solid ${t_.inputLine}`, borderRadius:9, padding:8, fontSize:16, fontWeight:700, color: t_.ink, background: t_.input, textAlign:"center", fontFamily:"'Space Grotesk',monospace" }}
                placeholder="0" type="number" min="0" step="0.01"/>
              <span style={{ fontSize:12, color: t_.mut, fontWeight:600 }}>{galtankLabel}</span>
            </div>
          )}
          <div style={{ flex:1, textAlign:"right" }}>
            <span style={{ fontSize:11, color: t_.mut }}>total </span>
            <span style={{ fontFamily:"'Space Grotesk',monospace", fontSize:13.5, fontWeight:700, color: t_.onGreen }}>{totalStr}</span>
          </div>
        </div>
        {inputMode === "galtank" && galtankLabelRate && (
          <div style={{ fontSize:10.5, color: t_.mut, marginTop:4 }}>= {parseFloat(galtankLabelRate).toFixed(2)} {baseUnit}/ac</div>
        )}

        {(isOzUnit || dryOzSubline || containerLabel) && (
          <div style={{ display:"flex", alignItems:"center", gap:8, marginTop:9, flexWrap:"wrap" }}>
            {isOzUnit && (
              <button onClick={() => onChange("roundQtrGal", !roundQtr)} style={{
                padding:"4px 9px", borderRadius:7, border:"none", cursor:"pointer", fontSize:11, fontWeight:700,
                background: roundQtr ? t_.tintBlue : t_.fill, color: roundQtr ? t_.blue : t_.mut,
              }}>↑ Round to ¼ gal</button>
            )}
            {isOzUnit && !selected?.containerSize && (
              <button onClick={() => onChange("jug2_5gal", !jug2_5)} style={{
                padding:"4px 9px", borderRadius:7, border:"none", cursor:"pointer", fontSize:11, fontWeight:700,
                background: jug2_5 ? t_.tintAmber : t_.fill, color: jug2_5 ? t_.amber : t_.mut,
              }}>2.5 gal jugs</button>
            )}
            {(containerLabelPartial || containerLabel) && (
              <span style={{ display:"flex", alignItems:"center", gap:5, fontSize:11, color: t_.mut, fontWeight:600 }}>
                📦 {lessThanOneTank ? (containerLabelPartial || containerLabel) : containerLabel}
              </span>
            )}
          </div>
        )}
        {!lessThanOneTank && partialDisplay && (
          <div style={{ marginTop:9, paddingTop:8, borderTop:`1px dashed ${t_.inputLine}`, display:"flex", justifyContent:"space-between", alignItems:"baseline" }}>
            <span style={{ fontSize:10.5, color: t_.amber, fontWeight:700, textTransform:"uppercase" }}>Partial ({partialAc.toFixed(1)} ac)</span>
            <span style={{ fontFamily:"'Space Grotesk',monospace", fontWeight:700, color: t_.amber, fontSize:14 }}>{partialDisplay}</span>
          </div>
        )}
      </div>
    );
  }

  // Desktop: one wide row — name + controls on the left, the tank amounts on the right.
  const segT = (on) => ({ padding:"5px 11px", border:"none", borderRadius:7, cursor:"pointer", fontSize:12, fontWeight:700, fontFamily:"inherit",
    background: on ? t_.card : "transparent", color: on ? t_.ink : t_.mut, boxShadow: on ? "0 1px 3px rgba(0,0,0,0.14)" : "none" });
  const chipT = (on, fg, bg) => ({ padding:"5px 10px", borderRadius:8, border:"none", cursor:"pointer", fontSize:11.5, fontWeight:700, fontFamily:"inherit",
    background: on ? bg : t_.fill, color: on ? fg : t_.mut });
  const amtLabel = { fontSize:9.5, fontWeight:800, letterSpacing:"0.06em", textTransform:"uppercase" };
  return (
    <div style={{ border:`1.5px solid ${t_.inputLine}`, borderRadius:14, padding:"12px 16px", background: t_.card,
      display:"grid", gridTemplateColumns:"minmax(0,1fr) minmax(150px,210px)", gap:18, alignItems:"center" }}>
      <div style={{ display:"flex", flexDirection:"column", gap:10, minWidth:0 }}>
        <div style={{ display:"flex", alignItems:"center", gap:9 }}>
          <span style={{ minWidth:26, height:26, padding:"0 4px", boxSizing:"border-box", borderRadius:7, background: t_.tintBlue, color: t_.blue, fontSize:9.5, fontWeight:800, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
            {selected?.formType || "—"}
          </span>
          <span style={{ flex:1, fontSize:14.5, fontWeight:700, color: t_.ink, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{selected?.name || "—"}</span>
          <button onClick={onRemove} aria-label={`Remove ${selected?.name || "chemical"}`} title="Remove"
            style={{ background: t_.fill, border:"none", color: t_.red || t_.mut, fontSize:17, lineHeight:1, cursor:"pointer", width:28, height:28, borderRadius:8, flexShrink:0 }}>×</button>
        </div>
        <div style={{ display:"flex", alignItems:"center", gap:12, flexWrap:"wrap" }}>
          <div style={{ display:"flex", alignItems:"center", gap:2, background: t_.fill, borderRadius:10, padding:3 }}>
            <button onClick={() => onChange("inputMode","rate")} style={segT(inputMode==="rate")}>Rate / ac</button>
            <button onClick={() => onChange("inputMode","galtank")} style={segT(inputMode==="galtank")}>{galtankLabel}</button>
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:7 }}>
            {inputMode === "rate" ? (
              <input value={chem.ratePerAcre} onChange={e => onChange("ratePerAcre", e.target.value)}
                style={{ width:84, border:`1.5px solid ${t_.inputLine}`, borderRadius:9, padding:"7px 8px", fontSize:15, fontWeight:700, color: t_.ink, background: t_.input, textAlign:"center", fontFamily:"'Space Grotesk',monospace", outline:"none" }}
                placeholder="0" type="number" min="0" step="0.1"/>
            ) : (
              <input value={chem.galPerTank||""} onChange={e => onChange("galPerTank", e.target.value)}
                style={{ width:84, border:`1.5px solid ${t_.inputLine}`, borderRadius:9, padding:"7px 8px", fontSize:15, fontWeight:700, color: t_.ink, background: t_.input, textAlign:"center", fontFamily:"'Space Grotesk',monospace", outline:"none" }}
                placeholder="0" type="number" min="0" step="0.01"/>
            )}
            <div>
              <div style={{ fontSize:12, color: t_.ink2, fontWeight:600 }}>{inputMode === "rate" ? `${baseUnit}/ac` : galtankLabel}</div>
              {inputMode === "galtank" && galtankLabelRate && (
                <div style={{ fontSize:10.5, color: t_.mut }}>= {parseFloat(galtankLabelRate).toFixed(2)} {baseUnit}/ac</div>
              )}
            </div>
          </div>
          {isOzUnit && (
            <div style={{ display:"flex", gap:6, flexWrap:"wrap", alignItems:"center" }}>
              <button onClick={() => onChange("roundQtrGal", !roundQtr)} style={chipT(roundQtr, t_.blue, t_.tintBlue)} aria-pressed={roundQtr}>↑ Round to ¼ gal</button>
              {!selected?.containerSize && (
                <button onClick={() => onChange("jug2_5gal", !jug2_5)} style={chipT(jug2_5, t_.amber, t_.tintAmber)} aria-pressed={jug2_5}>2.5 gal jugs</button>
              )}
              {roundQtr && roundedEffectiveRate && (
                <span style={{ fontSize:11, color: t_.blue, fontWeight:700 }}>↳ {parseFloat(roundedEffectiveRate).toFixed(2)} {baseUnit}/ac</span>
              )}
            </div>
          )}
        </div>
      </div>

      <div style={{ borderLeft:`1px solid ${t_.divider || t_.inputLine}`, paddingLeft:16, minWidth:0 }}>
        {lessThanOneTank ? (
          <>
            <div style={{ ...amtLabel, color: t_.amber }}>This load</div>
            <div style={{ fontFamily:"'Space Grotesk',monospace", fontWeight:700, color: t_.amber, fontSize:20, lineHeight:1.15 }}>{partialDisplay || tankDisplay}</div>
            {(containerLabelPartial || containerLabel) && <div style={{ fontSize:11, color: t_.mut, fontWeight:600, marginTop:2 }}>📦 {containerLabelPartial || containerLabel}</div>}
          </>
        ) : (
          <>
            <div style={{ ...amtLabel, color: t_.mut }}>Full tank</div>
            <div style={{ fontFamily:"'Space Grotesk',monospace", fontWeight:700, color: t_.onGreen, fontSize:20, lineHeight:1.15 }}>{tankDisplay}</div>
            {roundQtr && isOzUnit && tankRaw > 0 && <div style={{ fontSize:10.5, color: t_.mut }}>{Math.round(tankRaw)} oz</div>}
            {dryOzSubline && <div style={{ fontSize:11, color: t_.mut }}>{dryOzSubline}</div>}
            {containerLabel && <div style={{ fontSize:11, color: t_.mut, fontWeight:600, marginTop:2 }}>📦 {containerLabel}</div>}
            {partialDisplay && (
              <div style={{ marginTop:6, paddingTop:6, borderTop:`1px dashed ${t_.inputLine}` }}>
                <div style={{ ...amtLabel, color: t_.amber }}>Partial ({partialAc.toFixed(1)} ac)</div>
                <div style={{ fontFamily:"'Space Grotesk',monospace", fontWeight:700, color: t_.amber, fontSize:15 }}>{partialDisplay}</div>
                {containerLabelPartial && <div style={{ fontSize:11, color: t_.mut, fontWeight:600 }}>📦 {containerLabelPartial}</div>}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ── Partial Load Calculator ────────────────────────────────────────────────────
// READ-ONLY scratch pad. Tickets are state regulatory records: this panel must
// never write to the ticket, the tickets table, or field_schedule. It takes no
// setTickets and never touches supabase.
function PartialLoadCalc({ ticket, isMetric, isMobile, theme = DEFAULT_THEME, onClose }) {
  // Freeze the field list at open time. refreshTeamTickets polls every 15s and
  // rewrites fieldSchedule, which would move acres under the operator's finger
  // mid-calculation. Length check, not ||: normalizeTicket defaults it to [].
  const [rows] = React.useState(() =>
    ticket.fieldSchedule?.length
      ? ticket.fieldSchedule
      : buildFieldSchedule(ticket.selectedFields || [], ticket.timeStart, ticket.acresPerHour || 75)
  );
  // Both flags: ApplicatorView writes actualTimeEnd + actualDateEnd together,
  // but the saved-ticket table lets you set actualDateEnd alone.
  const isSprayed = (fs) => !!(fs.actualDateEnd || fs.actualTimeEnd);
  // Nothing pre-selected — the operator picks what's actually left. Keyed by
  // array index, since imported fields can arrive without an id.
  const [checkedIdx, setCheckedIdx] = React.useState(() => new Set());
  const [doneAcres, setDoneAcres] = React.useState("");
  const [result,    setResult]    = React.useState(null);

  const areaUnit = areaLabel(isMetric);
  const toDisp   = (ac) => isMetric ? ac * AC_TO_HA : ac;
  const volFmt   = (gal) => fmtTankVol(Math.round((gal || 0) * 10) / 10, isMetric);

  const selectedAcres = rows.reduce((s, fs, i) => checkedIdx.has(i) ? s + (parseFloat(fs.acres) || 0) : s, 0);
  const doneAc        = isMetric ? (parseFloat(doneAcres) || 0) / AC_TO_HA : (parseFloat(doneAcres) || 0);
  const remRaw        = selectedAcres - doneAc;   // may be negative — show this
  const remAc         = Math.max(0, remRaw);      // clamped — feed the math this
  const overEntered   = doneAc > selectedAcres + 0.001;

  const toggle = (i) => {
    setResult(null);
    setCheckedIdx(prev => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i); else next.add(i);
      return next;
    });
  };

  const calculate = () => {
    // Spread the ticket, as the form paths do: calcTotals also reads targetZone
    // / targetZonePct, and a spot-spray ticket mixes on the reduced gal/ac.
    const geom       = calcTotals({ ...ticket, totalAcres: remAc, ratePerAcre: 0 });
    const perLoadAc  = geom.acreLoadsRaw;    // tankSize / galPerAcre
    const leftoverAc = geom.partialAcres;    // pre-snapped to 0 within 0.1 ac
    // Derive the count here, replicating calcTotals' 0.002 snap. geom.fullLoads
    // is the string "—" when zero, and geom.partialLoads reports 0 when under
    // one tank — the common case for this panel. Neither is usable.
    const rawCount   = perLoadAc > 0 ? remAc / perLoadAc : 0;
    const loadCount  = (remAc > 0 && perLoadAc > 0)
      ? (Math.abs(rawCount - Math.round(rawCount)) < 0.002 ? Math.round(rawCount) : Math.floor(rawCount))
      : 0;
    const hasLeftover = leftoverAc > 0.01;
    const gpa = calcGpa(ticket);   // effective rate — reduced on a spot-spray ticket

    // The ticket's stored chemicals, never the chemicals library: the snapshot
    // is the regulatory record. ratePerAcre is already the effective rate.
    const chems = (ticket.chemicals || []).map(c => {
      const rate = parseFloat(c.ratePerAcre) || 0;
      const calc = calcTotals({ ...ticket, totalAcres: remAc, ratePerAcre: rate });
      // Same formatter the save (:2146) and print (:374) paths use: when the
      // ticket set this chemical to ¼ gal, every amount shows that way —
      // partials included — so the panel agrees with the printed ticket.
      const isOzUnit = (c.unit || "oz").toLowerCase().replace(/\s+/g, "") === "oz";
      const roundQtr = !!(c.roundQtrGal && isOzUnit);
      const fmtFull  = (oz) => roundQtr ? (fmtOzAsDecimalGal(oz) || "—") : fmtTankAmount(oz, c.unit);
      const totalRaw = rate * remAc;
      return {
        name: c.name,
        unit: c.unit,
        rate,
        roundQtr,
        totalRaw,
        totalFmt:    rate > 0 ? fmtFull(totalRaw) : "—",
        // Stored string, so the full-load figure matches the printed ticket.
        fullFmt:     c.totalPerTankFmt || (rate > 0 ? fmtFull(calc.totalPerTankRaw) : "—"),
        leftoverFmt: (rate > 0 && hasLeftover) ? fmtFull(calc.partialPerTankRaw) : null,
      };
    });

    setResult({
      remAc, perLoadAc, leftoverAc, loadCount, hasLeftover, chems,
      waterGal:      remAc * gpa,
      leftoverWater: leftoverAc * gpa,
      tankGal:       parseFloat(ticket.tankSize) || 0,
    });
  };

  // Phones get a bottom sheet; desktop a docked panel. Both use the theme.
  const statLabel = { fontSize:9.5, color: theme.mut, fontWeight:700, textTransform:"uppercase", letterSpacing:"0.06em" };
  const headT  = { fontSize:14, fontWeight:800, color: theme.ink, marginBottom:10 };
  const cardC  = { background: theme.card, border:`1px solid ${theme.line}`, borderRadius:14 };
  const numF   = "'Space Grotesk',monospace";
  const ink    = theme.onGreen;
  const warn   = theme.amber;

  return (
    <>
      <div style={{ position:"fixed", inset:0, zIndex:1000, background: isMobile ? "rgba(10,20,14,0.45)" : "transparent" }} onClick={onClose} />
      <div style={{
        position:"fixed",
        bottom: isMobile ? 0 : 24,
        right:  isMobile ? 0 : 24,
        // Pin both edges on mobile rather than width:100vw — index.css gives
        // #root a fixed 1126px, so the page overflows and 100vw runs past the
        // visible viewport, cutting off the close button.
        left:   isMobile ? 0 : "auto",
        width:  isMobile ? "auto" : 420,
        maxHeight: isMobile ? "88vh" : "calc(100vh - 108px)",
        zIndex: 1001,
        background: theme.canvas,
        borderRadius: isMobile ? "26px 26px 0 0" : 18,
        boxShadow: isMobile ? "0 -12px 40px rgba(0,0,0,0.28)" : "0 18px 50px -12px rgba(10,30,18,0.35)",
        border: isMobile ? "none" : `1px solid ${theme.line}`,
        display:"flex", flexDirection:"column", overflow:"hidden",
        fontFamily: "'Hanken Grotesk',system-ui,sans-serif",
      }}>
        {/* Header */}
          <div style={{ padding: isMobile ? "10px 16px 12px" : "16px 16px 12px", flexShrink:0 }}>
            {isMobile && <div style={{ width:40, height:4, borderRadius:999, background: theme.dash, margin:"0 auto 12px" }} />}
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:10 }}>
              <div style={{ minWidth:0 }}>
                <div style={statLabel}>Partial load</div>
                <div style={{ fontSize:19, fontWeight:800, color: theme.ink, display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
                  Ticket No. {String(ticket.ticketNumber || "?").padStart(3,"0")}
                  <TargetZoneBadge ticket={ticket} size={10} />
                </div>
              </div>
              <button onClick={onClose} aria-label="Close"
                style={{ background: theme.fill, border:"none", width:32, height:32, borderRadius:10, color: theme.ink2,
                  fontSize:19, lineHeight:1, cursor:"pointer", flexShrink:0 }}>×</button>
            </div>
          </div>

        {/* Body */}
        <div style={{ flex:1, overflowY:"auto", padding: isMobile ? "2px 16px calc(22px + env(safe-area-inset-bottom))" : "2px 16px 18px" }}>
          <div style={headT}>Fields left to spray</div>
          {rows.length === 0 ? (
            <div style={{ fontSize:12, color: theme.mut, marginBottom:12 }}>No fields on this ticket.</div>
          ) : (
            <div style={{ display:"flex", flexDirection:"column", gap: 7, marginBottom: 16}}>
              {rows.map((fs, i) => {
                const on = checkedIdx.has(i);
                return (
                  <label key={i} style={{
                    display:"flex", alignItems:"center", gap:10, cursor:"pointer",
                    background: (on ? theme.tintGreen : theme.card),
                    border: `1.5px solid ${on ? theme.green : theme.line}`,
                    borderRadius: 12, padding: "11px 12px",
                  }}>
                    <input type="checkbox" checked={on} onChange={() => toggle(i)}
                      style={{ width:20, height:20, accentColor: theme.green, flexShrink:0, margin:0 }} />
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ fontSize: 14, fontWeight:700, color: (on ? theme.ink : theme.ink2),
                        overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{fs.name}</div>
                      <div style={{ fontSize:11, color: theme.mut }}>
                        {fmtAcresShort(fs.acres, isMetric)}
                        {isSprayed(fs) && (<span style={{ marginLeft:6, background: theme.tintGreen, color: theme.onGreen, borderRadius:5, padding:"1px 6px", fontSize:10, fontWeight:700 }}>Sprayed</span>)}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )}

          <label style={{ ...statLabel, display:"block", marginBottom:5 }}>Already sprayed on current field ({areaUnit})</label>
          <input type="number" inputMode="decimal" step="any" min="0" value={doneAcres} placeholder="0"
            onChange={e => { setResult(null); setDoneAcres(e.target.value); }}
            style={{ ...inp, marginBottom:12, borderRadius:12, background: theme.input, color: theme.ink, borderColor: theme.inputLine }} />

          {/* Remaining — live, independent of the Calculate button */}
          <div style={{ ...cardC, marginBottom:12, padding:"11px 14px", textAlign:"center" }}>
            <div style={statLabel}>Remaining</div>
            <div style={{ fontSize: 30, fontWeight:700, lineHeight:1.15, fontFamily: numF, color: remRaw < 0 ? warn : (theme.ink) }}>
              {toDisp(remRaw).toFixed(1)} {areaUnit}
            </div>
            {overEntered && (
              <div style={{ fontSize:11, color: warn, fontWeight:700, marginTop:3 }}>
                More than selected ({fmtAcresShort(selectedAcres, isMetric)})
              </div>
            )}
          </div>

          <button onClick={calculate} disabled={remAc <= 0}
            style={{
              width:"100%", background: remAc > 0 ? theme.green : theme.fill, color: remAc > 0 ? "#fff" : theme.mut, border:"none",
              borderRadius:14, padding:"14px 16px", fontSize:16, fontWeight:800, fontFamily:"inherit",
              cursor: remAc > 0 ? "pointer" : "default", marginBottom:12,
            }}>Calculate</button>

          {!result ? (
            <div style={{ fontSize:12, color: theme.mut, textAlign:"center", padding:"8px 0 4px" }}>
              {checkedIdx.size === 0
                ? "Check the fields you have left to spray."
                : "Tap Calculate for chemical amounts."}
            </div>
          ) : (
            <>
              <div style={{ ...headT, marginTop: 6}}>Add to finish {fmtAcresShort(result.remAc, isMetric)}</div>

              {result.perLoadAc > 0 ? (
                <div style={{ display:"flex", gap:5, flexWrap:"wrap", marginBottom:9 }}>
                  {result.loadCount > 0 && (
                    <span style={{ background: theme.tintGreen, borderRadius: 7, padding: "4px 9px", fontSize:11, color: theme.onGreen, fontWeight:700, whiteSpace:"nowrap" }}>
                      {result.loadCount} full load{result.loadCount > 1 ? "s" : ""} &middot; {volFmt(result.tankGal)}
                    </span>
                  )}
                  {result.hasLeftover && (
                    <span style={{ background: theme.tintAmber, borderRadius: 7, padding: "4px 9px", fontSize:11, color: theme.amber, fontWeight:700, whiteSpace:"nowrap" }}>
                      1 partial &middot; {toDisp(result.leftoverAc).toFixed(1)} {areaUnit} &middot; {volFmt(result.leftoverWater)}
                    </span>
                  )}
                </div>
              ) : (
                <div style={{ fontSize:11, color: theme.mut, marginBottom:9 }}>
                  No tank size on this ticket — totals only.
                </div>
              )}

              {result.chems.length === 0 && (
                <div style={{ fontSize:12, color: theme.mut, marginBottom:9 }}>No chemicals on this ticket.</div>
              )}

              {result.chems.map((c, i) => (
                <div key={i} style={{ ...cardC, padding:"11px 13px", marginBottom:8 }}>
                  {/* Product left, total right — the left/right split ChemicalRow uses (:1274) */}
                  <div style={{ display:"flex", alignItems:"flex-start", justifyContent:"space-between", gap:10 }}>
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ fontSize: 14, fontWeight:700, color: theme.ink }}>{c.name}</div>
                      <div style={{ fontSize: 11, color: theme.mut }}>
                        {c.rate > 0 ? `${c.rate.toFixed(2)} ${c.unit}/ac` : "no rate on ticket"}
                      </div>
                    </div>
                    <div style={{ textAlign:"right", flexShrink:0 }}>
                      <div style={statLabel}>Total for remaining</div>
                      <div style={{ fontSize: 21, fontWeight:700, color: ink, lineHeight:1.1, fontFamily: numF }}>{c.totalFmt}</div>
                      {/* Exact oz under the rounded figure, as ChemicalRow does (:1286) */}
                      {c.roundQtr && c.totalRaw > 0 && (
                        <div style={{ fontSize:9, color: theme.mut }}>{Math.round(c.totalRaw)} oz exact</div>
                      )}
                    </div>
                  </div>
                  {/* Only worth breaking down once there's a full load: with
                      loadCount 0 the total IS the single partial load. */}
                  {c.rate > 0 && result.loadCount > 0 && (
                    <div style={{ marginTop:6, paddingTop:6, borderTop: `1px dashed ${theme.dash}`, display:"flex", gap:16, flexWrap:"wrap" }}>
                      <div>
                        <div style={statLabel}>Per full load &times;{result.loadCount}</div>
                        <div style={{ fontSize:14, fontWeight:700, color: ink, fontFamily: numF }}>{c.fullFmt}</div>
                      </div>
                      {c.leftoverFmt && (
                        <div>
                          <div style={{ ...statLabel, color: theme.amber }}>Partial ({toDisp(result.leftoverAc).toFixed(1)} {areaUnit})</div>
                          <div style={{ fontSize:14, fontWeight:700, color: theme.amber, fontFamily: numF }}>{c.leftoverFmt}</div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}

              <div style={{ ...cardC, marginBottom:0, padding:"10px 14px", display:"flex", alignItems:"center", justifyContent:"space-between" }}>
                <div>
                  <div style={statLabel}>Water / carrier</div>
                  {isTargetZone(ticket) && (
                    <div style={{ fontSize: 10, color: theme.purple, fontWeight:700, marginTop:2 }}>
                      at {fmtGpa(calcGpa(ticket).toFixed(2), isMetric)} effective
                    </div>
                  )}
                </div>
                <span style={{ fontSize: 18, fontWeight:700, color: ink, fontFamily: numF }}>{volFmt(result.waterGal)}</span>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}

// A ticket stored as "completed" that still has fields without a stop time was
// reopened (fields added after it finished), so it belongs back in the cab queue.
function effectiveQueueStatus(tk) {
  const stored = tk.queue_status || "queued";
  if (stored !== "completed") return stored;
  const fields = tk.selected_fields || tk.selectedFields || [];
  const sched  = tk.field_schedule  || tk.fieldSchedule  || [];
  const pending = fields.filter(f => !sched.find(fs => fs.id === f.id)?.actualTimeEnd);
  if (!pending.length) return "completed";
  return sched.some(fs => fs.actualTimeStart || fs.actualTimeEnd) ? "in_progress" : "queued";
}

function normalizeTicket(tk) {
  return {
    ...tk,
    ticketNumber:             tk.ticket_number              || tk.ticketNumber,
    selectedFields:           tk.selected_fields            || tk.selectedFields            || [],
    chemRows:                 tk.chem_rows                  || tk.chemRows                  || [],
    fieldSchedule:            tk.field_schedule             || tk.fieldSchedule             || [],
    chemicals:                tk.chemicals                  || [],
    timeStart:                tk.time_start                 || tk.timeStart                 || "",
    timeEnd:                  tk.time_end                   || tk.timeEnd                   || "",
    galPerAcre:               tk.gal_per_acre               || tk.galPerAcre                || "",
    targetZone:               tk.target_zone                ?? tk.targetZone                ?? false,
    targetZonePct:            tk.target_zone_pct != null ? String(tk.target_zone_pct) : (tk.targetZonePct || ""),
    tankSize:                 tk.tank_size                  || tk.tankSize                  || "",
    windSpeed:                tk.wind_speed                 || tk.windSpeed                 || "",
    windDir:                  tk.wind_dir                   || tk.windDir                   || "",
    airTemp:                  tk.air_temp                   || tk.airTemp                   || "",
    primeBoom:                tk.prime_boom                 ?? tk.primeBoom                 ?? false,
    flushCleanout:            tk.flush_cleanout             ?? tk.flushCleanout             ?? false,
    equipmentType:            tk.equipment_type             || tk.equipmentType             || "",
    acresPerHour:             tk.acres_per_hour             || tk.acresPerHour              || 75,
    licensedApplicant:        tk.licensed_applicant         || tk.licensedApplicant         || "",
    licensedApplicantLicense: tk.licensed_applicant_license || tk.licensedApplicantLicense  || "",
    nonLicensedApplicant:     tk.non_licensed_applicant     || tk.nonLicensedApplicant      || "",
    team_view:                tk.team_view                  ?? false,
    queue_status:             effectiveQueueStatus(tk),
    attachments:              attachmentList(tk.attachments),
    waitWinds:                tk.wait_winds                 || tk.waitWinds                 || [],
    totalAcres:               tk.total_acres                || tk.totalAcres                || "0",
    fullLoads:                tk.full_loads                 || tk.fullLoads                 || "—",
    partialAcres:             tk.partial_acres              || tk.partialAcres              || null,
    acreLoads:                tk.acre_loads                 || tk.acreLoads                 || "—",
    targetPest: (() => {
      const raw = tk.target_pest ?? tk.targetPest;
      if (Array.isArray(raw)) return raw;
      if (!raw) return [];
      try { return JSON.parse(raw); } catch { return typeof raw === "string" ? raw.split(", ").filter(Boolean) : []; }
    })(),
  };
}

// ── Main App ───────────────────────────────────────────────────────────────────
export default function App() {
  const isMobile        = useIsMobile();
  // Desktop under 1100px: the office sidebar collapses to an icon rail.
  const isNarrowDesk    = useIsMobile(1100);
  const sideW           = isNarrowDesk ? 76 : 236;
  // New Ticket form: two columns (details | tank setup) once the content area is wide enough.
  const formTwoCol      = !useIsMobile(980);

  // ── Auth state
  const [session,      setSession]      = useState(null);
  const [authLoading,  setAuthLoading]  = useState(true);
  // First-time visitors see the marketing page; anyone who has signed in on this
  // device before, or followed a link to /?signin, goes straight to the form.
  // /?welcome always opens the page, and the sign-in form links back to it.
  const [authView,     setAuthView]     = useState(() => {
    if (RESET_LINK_ERROR) return "forgot";
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.has("welcome")) return "landing";
      if (q.has("signin")) return "login";
      if (localStorage.getItem(RETURNING_KEY)) return "login";
    } catch { /* storage blocked: show the page */ }
    return "landing";
  });
  const [authEmail,    setAuthEmail]    = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authError,    setAuthError]    = useState(RESET_LINK_ERROR);
  const [authWorking,  setAuthWorking]  = useState(false);
  const [authNotice,   setAuthNotice]   = useState("");
  const [pwRecovery,   setPwRecovery]   = useState(RESET_LINK_OPENED);
  const [newPassword,  setNewPassword]  = useState("");
  const [newPassword2, setNewPassword2] = useState("");
  const [pwChangeOpen, setPwChangeOpen] = useState(false);

  // ── Org state
  const [currentOrg,    setCurrentOrg]    = useState(null);
  const [userRole,      setUserRole]      = useState(null);
  const [orgMembers,    setOrgMembers]    = useState([]);
  const [showOrgCreate, setShowOrgCreate] = useState(false);
  const [newOrgName,    setNewOrgName]    = useState("");
  const [orgWorking,    setOrgWorking]    = useState(false);
  const [inviteEmail,      setInviteEmail]      = useState("");
  const [inviteRole,       setInviteRole]       = useState("member");
  const [editingOrgName,   setEditingOrgName]   = useState(false);
  const [orgNameDraft,     setOrgNameDraft]     = useState("");
  const [farmZipDraft,     setFarmZipDraft]     = useState("");
  const [farmZipSaving,    setFarmZipSaving]    = useState(false);
  const [cropInput,        setCropInput]        = useState("");
  const [cropListOpen,     setCropListOpen]     = useState(false);
  const [reiLinks,         setReiLinks]         = useState([]);
  const [reiWorking,       setReiWorking]       = useState(false);
  const [reiWindowDays,    setReiWindowDays]    = useState(30);
  const [tzDraft,          setTzDraft]          = useState("");
  const [contactDraft,     setContactDraft]     = useState(null);
  const [contactSaving,    setContactSaving]    = useState(false);
  const [tzSaving,         setTzSaving]         = useState(false);
  const [exportTokens,     setExportTokens]     = useState([]);
  const [exportWorking,    setExportWorking]    = useState(false);
  const [revealedToken,    setRevealedToken]    = useState(null);
  const [resetAction,      setResetAction]      = useState(null);   // "fields" | "chemicals" | "account"
  const [resetConfirm,     setResetConfirm]     = useState("");
  const [resetWorking,     setResetWorking]     = useState(false);
  // First-run setup. wizardOpen is decided once the org and its libraries have
  // loaded (see the effect below) so an established org never sees the wizard.
  const [wizardOpen,       setWizardOpen]       = useState(false);
  const [wizardSkipped,    setWizardSkipped]    = useState(false);
  const [helpOpen,         setHelpOpen]         = useState(false);

  const [fieldLibrary,  setFieldLibrary]  = useState([]);
  const [chemicals,     setChemicals]     = useState([]);
  const [pestLibrary,   setPestLibrary]   = useState([]);
  const [newPestName,   setNewPestName]   = useState("");
  const [pestInput,     setPestInput]     = useState("");
  const [equipment,     setEquipment]     = useState([]);
  const [licensed,      setLicensed]      = useState([]);
  const [nonLicensed,   setNonLicensed]   = useState([]);
  const [tickets,       setTickets]       = useState([]);
  const [cropSeasons,   setCropSeasons]   = useState({});
  const [view,          setView]          = useState("log"); // open on the Tickets list
  const [expandedTicket, setExpandedTicket] = useState(null);  // ticket id
  const [calcTicketId,  setCalcTicketId]  = useState(null);  // partial-load calculator
  const [editingActualTime, setEditingActualTime] = useState(null); // { ticketId, fieldIdx, key }
  const [tdaFrom,       setTdaFrom]       = useState("");
  const [tdaTo,         setTdaTo]         = useState("");
  const [logFieldSearch, setLogFieldSearch] = useState("");
  const [logChemSearch,  setLogChemSearch]  = useState("");
  const [dbLoading,     setDbLoading]     = useState(true);
  const [darkMode,      setDarkMode]      = useState(() => localStorage.getItem("boomlog_dark") === "1");
  const [accent,        setAccent]        = useState(() => localStorage.getItem("boomlog_accent") || ACCENTS[0]);
  useEffect(() => { localStorage.setItem("boomlog_dark", darkMode ? "1" : "0"); }, [darkMode]);
  useEffect(() => { localStorage.setItem("boomlog_accent", accent); }, [accent]);
  const theme = buildTheme(darkMode, accent);
  useEffect(() => {
    document.body.style.background = theme.canvas;
    // index.css (which zeroes this) isn't imported, so the browser's default 8px body
    // margin would eat a phone's width and offset the desktop sidebar.
    document.body.style.margin = "0";
    // Browser chrome / Android status bar color follows the header it sits above.
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.header);
  }, [darkMode, accent, isMobile]);
  // Mobile Library sub-nav: "equip" and "people" both live under view==="equipMgr",
  // this just tracks which half of that view to show on mobile.
  const [libTab,        setLibTab]        = useState("chems");
  const [addPersonOpen, setAddPersonOpen] = useState(false);
  const [addPersonDraft,setAddPersonDraft]= useState({ name:"", licensed:true, license:"" });
  // Themed card/section/label chrome, shared by the phone layout and the desktop office layout.
  const cardT = {
    background: theme.card, border: `${isMobile ? 1.5 : 1}px solid ${theme.line}`, borderRadius: isMobile ? 18 : 16,
    padding: isMobile ? 15 : "18px 20px", marginBottom: 18, breakInside: "avoid",
    boxShadow: darkMode
      ? "0 8px 22px -8px rgba(0,0,0,0.55)"
      : isMobile ? "0 8px 20px -8px rgba(20,40,26,0.28)" : "0 6px 18px -9px rgba(20,40,26,0.16)",
  };
  const sectionTitleT = { fontSize: isMobile ? 14 : 15, fontWeight:800, color: theme.ink, marginBottom:12 };
  // Sets the whole `border` shorthand (overriding the call site's border:"1.5px solid")
  // — mixing it with borderWidth trips React's style warning.
  const pillBtn = (active) => ({
    border:      `${active ? 2 : 1.5}px solid ${active ? theme.green : "transparent"}`,
    background:  active ? theme.tintGreen : theme.fill,
    color:       active ? theme.green     : theme.ink2,
    borderRadius: 10,
  });
  const labelT = {
    fontSize: isMobile ? 9.5 : 10, fontWeight:700, letterSpacing:"0.06em", color: theme.mut,
    display:"block", marginBottom: isMobile ? 4 : 5, textTransform:"uppercase",
  };
  // Themed inputs (legible in dark mode). Phones keep 16px so iOS doesn't zoom on focus.
  // Declared before any JSX in App uses them.
  const inp = { ...inpBase, background: theme.input, color: theme.ink, borderColor: theme.inputLine, borderRadius:10,
    ...(isMobile ? null : { fontSize:14, padding:"9px 11px" }) };
  const sel = { ...inp };
  // Desktop table header / cell (shadow the module-level originals).
  const th = { padding:"10px 12px", background:"transparent", color: theme.mut, fontSize:10.5, fontWeight:800, textAlign:"left",
    letterSpacing:"0.06em", textTransform:"uppercase", borderBottom:`1px solid ${theme.divider}`, whiteSpace:"nowrap" };
  const td = { padding:"10px 12px", borderBottom:`1px solid ${theme.divider}`, verticalAlign:"middle", color: theme.ink };
  // Mobile helper text under a section title (Account page cards).
  const noteT = { fontSize:12.5, color: theme.ink2, lineHeight:1.45 };
  // Mobile secondary button (Rename, Cancel, CSV…).
  const softBtnT = { background: theme.fill, color: theme.ink2, border:"none", borderRadius:10, padding:"8px 13px", cursor:"pointer", fontSize:13, fontWeight:700, whiteSpace:"nowrap", fontFamily:"inherit" };
  // A Pro feature on the free plan: shown as it is, grayed out and unclickable,
  // under a strip that says it's Pro and how to get it. `inert` also keeps it out
  // of keyboard focus. Opacity only (no filter) so fixed-position children inside
  // still place against the viewport.
  const proStrip = (
    <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, flexWrap:"wrap",
      background: theme.tintGreen, color: theme.onGreen, borderRadius:12, padding:"8px 12px", marginBottom:8, fontSize:13, fontWeight:700 }}>
      <span>🔒 Pro feature</span>
      <a href="mailto:bryce@boomlog.app?subject=Upgrade%20to%20BoomLog%20Pro"
        style={{ color: theme.onGreen, fontWeight:800, textDecoration:"underline" }}>Contact us to upgrade</a>
    </div>
  );
  const proLock = (node, noStrip = false) => isPro ? node : (
    <div style={{ breakInside:"avoid" }}>
      {!noStrip && proStrip}
      <div inert aria-disabled="true" style={{ opacity:0.45, pointerEvents:"none", userSelect:"none" }}>{node}</div>
    </div>
  );
  // Account page: grouped sections under small labels, one card style throughout.
  const acctCardT = {
    ...cardT, padding: isMobile ? "16px" : "18px 20px", marginBottom: isMobile ? 12 : 16,
    border:`1px solid ${theme.line}`,
    boxShadow: darkMode ? "none" : "0 1px 2px rgba(20,40,26,0.06), 0 4px 14px -8px rgba(20,40,26,0.14)",
  };
  const acctLabelT = { fontSize:11.5, fontWeight:800, letterSpacing:"0.08em", textTransform:"uppercase",
    color: theme.mut, margin: isMobile ? "22px 6px 8px" : "28px 4px 10px" };
  const acctColsT = isMobile ? undefined : { columnCount: isNarrowDesk ? 1 : 2, columnGap:16 };
  // Account sections: a plain label on desktop; on phones a tappable row that
  // opens the section, so the page is a short list instead of six screens.
  const acctHead = (key, title, summary) => !isMobile ? <div style={acctLabelT}>{title}</div> : (
    <button onClick={() => setAcctOpen(o => ({ ...o, [key]: !o[key] }))} aria-expanded={!!acctOpen[key]} style={{
      ...acctCardT, width:"100%", display:"flex", alignItems:"center", justifyContent:"space-between", gap:10,
      padding:"14px 16px", marginBottom:10, cursor:"pointer", fontFamily:"inherit", textAlign:"left",
    }}>
      <span style={{ minWidth:0 }}>
        <span style={{ display:"block", fontSize:15, fontWeight:800, color: theme.ink }}>{title}</span>
        <span style={{ display:"block", fontSize:12.5, color: theme.mut, marginTop:2 }}>{summary}</span>
      </span>
      <span aria-hidden="true" style={{ color: theme.mut, fontSize:22, lineHeight:1, transform: acctOpen[key] ? "rotate(90deg)" : "none", transition:"transform 0.15s" }}>›</span>
    </button>
  );
  // A tappable settings row (phone): label on the left, chevron on the right.
  const acctRow = (label, onClick, { danger = false, open = false } = {}) => (
    <button onClick={onClick} style={{
      width:"100%", display:"flex", alignItems:"center", justifyContent:"space-between", gap:10,
      background:"none", border:"none", borderTop:`1px solid ${theme.line}`, padding:"14px 16px",
      fontSize:15, fontWeight:600, fontFamily:"inherit", textAlign:"left", cursor:"pointer",
      color: danger ? theme.red : theme.ink,
    }}>
      <span>{label}</span>
      {!danger && <span aria-hidden="true" style={{ color: theme.mut, fontSize:18, lineHeight:1, transform: open ? "rotate(90deg)" : "none", transition:"transform 0.15s" }}>›</span>}
    </button>
  );
  // Mobile status badge (import review: auto / suggested / new / add / replace …).
  const badgeT = (bg, fg) => ({ background:bg, color:fg, borderRadius:6, padding:"2px 8px", fontSize:11, fontWeight:700, whiteSpace:"nowrap" });
  // Mobile 32px delete (×) button on library cards; theme red so it reads in dark mode.
  const delBtnT = { width:38, height:38, borderRadius:9, background: theme.fill, border:"none", cursor:"pointer", color: theme.red,
    fontSize:18, lineHeight:1, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 };
  // Mobile primary "+ Add" button beside an input.
  const addBtnT = (enabled = true) => ({
    background: enabled ? theme.green : theme.fill, color: enabled ? "#fff" : theme.mut, border:"none", borderRadius:10,
    padding:"0 14px", minHeight:42, cursor: enabled ? "pointer" : "default", fontSize:13, fontWeight:700, whiteSpace:"nowrap", fontFamily:"inherit",
  });
  // Mobile checkbox card (Target Zone / Prime / Flush): neutral fill when off,
  // tinted with its own color when on.
  const toggleCardT = (on, color, tint, extra) => ({
    display:"flex", alignItems:"center", gap:10, cursor:"pointer",
    background: on ? tint : theme.fill,
    border:`1.5px solid ${on ? color : "transparent"}`,
    borderRadius:12, padding:"12px 13px", ...extra,
  });

  // ── Form state
  // The applicator and sprayer this org last actually filed a ticket with, kept
  // per org on this device. It replaces the hardcoded names that used to sit in
  // blank(): a remembered choice is one someone here made, and it's re-checked
  // against the current library before being offered again.
  const lastUsedKey = () => `boomlog_last_used_${currentOrg?.id || "none"}`;
  const readLastUsed = () => {
    try { return JSON.parse(localStorage.getItem(lastUsedKey())) || {}; }
    catch { return {}; }
  };
  const rememberLastUsed = (t) => {
    try {
      localStorage.setItem(lastUsedKey(), JSON.stringify({
        equipmentType: t.equipmentType || "",
        licensedApplicant: t.licensedApplicant || "",
        licensedApplicantLicense: t.licensedApplicantLicense || "",
      }));
    } catch { /* private browsing, or storage full — the defaults just stay blank */ }
  };

  const blank = () => {
    const last = readLastUsed();
    // Only offer a remembered name that is still in the library; otherwise fall
    // back to the single obvious choice, and otherwise to nothing. These land on
    // a filed TDA record, so a blank the user must fill beats a guess.
    const lastEquip = equipment.find(e => e.name === last.equipmentType);
    const lastLic   = licensed.find(l => l.name === last.licensedApplicant);
    const equip = lastEquip || (equipment.length === 1 ? equipment[0] : null);
    const lic   = lastLic   || (licensed.length === 1  ? licensed[0]  : null);
    return {
    date: new Date().toISOString().slice(0,10),
    timeStart: (() => {
      const d = new Date(); d.setHours(d.getHours() + 1);
      return `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
    })(),
    timeEnd: "",
    selectedFields: [],
    crop: "",
    targetPest: [],
    windSpeed: "",
    windDir: "SE",
    airTemp: "85",
    tankSize: "",
    pressure: "",
    galPerAcre: "",
    targetZone: false,
    targetZonePct: "28",
    primeBoom: false,
    flushCleanout: false,
    equipmentType: equip?.name || "",
    equipmentTypeCustom: "",
    licensedApplicant: lic?.name || "",
    licensedApplicantLicense: lic?.license || "",
    nonLicensedApplicant: "",
    notes: "",
    attachments: [],
    waitWinds: [],   // set when fields were split off for drift: the winds this ticket waits for
    chemRows: [],
    };
  };
  const [form,        setForm]        = useState(blank());
  // Held fields split off for drift, each group saved as its own ticket after this one.
  const [pendingSplits, setPendingSplits] = useState([]);
  const [fieldSearch,     setFieldSearch]     = useState("");
  const [fieldCropFilter, setFieldCropFilter] = useState("");
  // Field Library: name search, and the crop-season panel folded away on phones
  // so a long field list starts near the top of the screen.
  const [libFieldSearch,  setLibFieldSearch]  = useState("");
  const [seasonsOpen,     setSeasonsOpen]     = useState(false);
  const [acctOpen,        setAcctOpen]        = useState({});
  // New ticket on phones: the time/weather grid and Notes & photos fold to one
  // line each, since both are usually already right or left empty.
  const [whenOpen,        setWhenOpen]        = useState(false);
  const [notesOpen,       setNotesOpen]       = useState(false);
  // Long libraries render a page at a time; a phone drawing 400 field cards at
  // once is slow to open and a long way to scroll.
  const LIB_PAGE = 50;
  const [libFieldLimit, setLibFieldLimit] = useState(LIB_PAGE);
  useEffect(() => { setLibFieldLimit(LIB_PAGE); }, [libFieldSearch, fieldCropFilter]);
  const [libChemSearch, setLibChemSearch] = useState("");
  const [libChemLimit,  setLibChemLimit]  = useState(LIB_PAGE);
  useEffect(() => { setLibChemLimit(LIB_PAGE); }, [libChemSearch]);
  const libChemMatch = c => {
    const q = libChemSearch.trim().toLowerCase();
    return !q || [c.name, c.activeIngredient, c.epa].some(v => (v || "").toString().toLowerCase().includes(q));
  };
  const libFieldMatch = f => (!fieldCropFilter || f.crop === fieldCropFilter)
    && (!libFieldSearch.trim() || (f.name || "").toLowerCase().includes(libFieldSearch.trim().toLowerCase()));
  const [showDrop,    setShowDrop]    = useState(false);
  // Filter button above the field picker: narrows the list and map by crop, season,
  // product sprayed and whether a field is already on an open ticket.
  const [fieldFilters, setFieldFilters] = useState(EMPTY_FIELD_FILTERS);
  const [fieldMapView, setFieldMapView] = useState(false);
  const [chemSearch,  setChemSearch]  = useState({});   // keyed by chemRow.id
  const [showChemDrop,setShowChemDrop]= useState({});   // keyed by chemRow.id
  const [manualTank,     setManualTank]     = useState(false);
  const [manualGpa,      setManualGpa]      = useState(false);
  const [manualPsi,      setManualPsi]      = useState(false);
  const [showTankGear,   setShowTankGear]   = useState(false);
  const [tankPresets,    setTankPresets]    = useState(() => {
    try { return JSON.parse(localStorage.getItem("bl_tankPresets")) || [1600,1200,1000]; } catch { return [1600,1200,1000]; }
  });
  const [psiPresets,     setPsiPresets]     = useState(() => {
    try { return JSON.parse(localStorage.getItem("bl_psiPresets"))  || [30,40,45,50]; }   catch { return [30,40,45,50]; }
  });
  const [gpaPresets,     setGpaPresets]     = useState(() => {
    try { return JSON.parse(localStorage.getItem("bl_gpaPresets"))  || [8,10,12]; }        catch { return [8,10,12]; }
  });
  const [acresOverride,  setAcresOverride]  = useState("");   // empty = use auto-sum
  const [showAcresInput, setShowAcresInput] = useState(false);
  const [wxLoading,   setWxLoading]   = useState(false);
  const [wxError,     setWxError]     = useState("");
  const [editingId,   setEditingId]   = useState(null);
  const [isSaving,    setIsSaving]    = useState(false);
  const [toast,       setToast]       = useState(null);

  // ── AI state
  const [aiCompatWarning,  setAiCompatWarning]  = useState(null);
  const [aiCompatLoading,  setAiCompatLoading]  = useState(false);
  const [aiSuggestions,    setAiSuggestions]    = useState([]);
  const [aiSuggestLoading, setAiSuggestLoading] = useState(false);
  const compatDebounceRef      = useRef(null);
  const cropSafetyDebounceRef  = useRef(null);
  const adjuvantDebounceRef    = useRef(null);
  // Phone header height, for the page's top padding. Measured through a callback
  // ref so it starts the moment the header mounts — the app's first render is the
  // loading screen, and an effect that ran then never saw the header and left the
  // 74px guess in place, so the top of each screen sat under the header.
  const headerStopRef          = useRef(null);
  const headerRef = useCallback((el) => {
    headerStopRef.current?.();
    headerStopRef.current = null;
    if (!el) return;
    const measure = () => setHeaderH(el.offsetHeight);
    measure();
    // iOS home-screen app: env(safe-area-inset-top) can resolve after the first
    // layout, which grows the padding but not the content box — watch the border box.
    let ro;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(measure);
      try { ro.observe(el, { box: "border-box" }); } catch { ro.observe(el); }
    }
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    const late = setTimeout(measure, 400);
    headerStopRef.current = () => {
      ro?.disconnect(); clearTimeout(late);
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
    };
  }, []);
  const [headerH, setHeaderH]  = useState(74);
  // The cab fills this slot with the open ticket's header instead of "Cab".
  const [cabHeaderEl,  setCabHeaderEl]  = useState(null);
  const [cabDetailOpen, setCabDetailOpen] = useState(false);
  const [aiCropSafety,        setAiCropSafety]        = useState(null);
  const [aiCropSafetyLoading, setAiCropSafetyLoading] = useState(false);
  const [aiAdjuvants,         setAiAdjuvants]         = useState(null);
  const [aiAdjuvantsLoading,  setAiAdjuvantsLoading]  = useState(false);
  const [chatOpen,     setChatOpen]     = useState(false);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput,    setChatInput]    = useState("");
  const [chatLoading,  setChatLoading]  = useState(false);
  const chatBottomRef = useRef(null);


  // Mobile: start each tab (and Library sub-tab) at the top. Otherwise the previous
  // tab's scroll position carries over and the new page opens partway down, with its
  // first items (e.g. "+ Add chemical") hidden above the fixed header.
  useEffect(() => {
    if (isMobile) window.scrollTo(0, 0);
  }, [view, libTab]);

  // Each ticket opened on a phone starts with time/weather and notes folded.
  useEffect(() => { setWhenOpen(false); setNotesOpen(false); }, [view, editingId]);

  const showToast = (message, type = "error") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  };

  async function callAI(action, payload) {
    const { data, error } = await supabase.functions.invoke("ai-assistant", {
      body: { action, ...payload },
    });
    if (error) throw new Error(await aiErrorMessage(error));
    return JSON.parse(data.result);
  }

  // ── Auth effects & handlers
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) markReturning();
      setAuthLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setSession(session);
      if (session) markReturning();
      if (event === "PASSWORD_RECOVERY") setPwRecovery(true);
      if (!session) setPwRecovery(false);
      if (!session) { setCurrentOrg(null); setUserRole(null); setOrgMembers([]); setShowOrgCreate(false); }
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    // Fast path: check for active membership without claiming first (saves one RPC round-trip for existing users)
    supabase.from("org_memberships")
      .select("org_id, role, organizations(id, name, plan, trial_ends_at, features, unit_system, farm_zip, farm_lat, farm_lng, crops, timezone, posting_contacts)")
      .eq("user_id", session.user.id)
      .eq("status", "active")
      .limit(1)
      .single()
      .then(async ({ data }) => {
        if (data?.organizations) {
          setCurrentOrg(data.organizations);
          setUserRole(data.role);
        } else {
          // No active org — claim pending invites (new user or invite recipient) then re-check
          await supabase.rpc("claim_pending_invites");
          const { data: claimed } = await supabase.from("org_memberships")
            .select("org_id, role, organizations(id, name, plan, trial_ends_at, features, unit_system, farm_zip, farm_lat, farm_lng, crops, timezone, posting_contacts)")
            .eq("user_id", session.user.id)
            .eq("status", "active")
            .limit(1)
            .single();
          if (claimed?.organizations) {
            setCurrentOrg(claimed.organizations);
            setUserRole(claimed.role);
          } else {
            setShowOrgCreate(true);
          }
        }
      });
  }, [session]);

  useEffect(() => {
    if (!currentOrg) return;
    supabase.from("org_memberships")
      .select("id, role, status, invited_email, user_id")
      .eq("org_id", currentOrg.id)
      .order("created_at")
      .then(({ data }) => { if (data) setOrgMembers(data); });
  }, [currentOrg]);

  // REI posting links for this org. Revoked ones are kept so an owner can see that
  // a printed poster has been retired rather than wondering why a QR stopped working.
  useEffect(() => {
    if (!currentOrg) return;
    supabase.from("rei_links")
      .select("id, token, label, window_days, created_at, expires_at, revoked_at")
      .eq("org_id", currentOrg.id)
      .order("created_at", { ascending: false })
      .then(({ data }) => { if (data) setReiLinks(data); });
  }, [currentOrg]);

  // Export tokens are owner-only by RLS, so a member's query simply comes back empty.
  useEffect(() => {
    if (!currentOrg) return;
    supabase.from("export_tokens")
      .select("id, token, label, created_at, last_used_at, expires_at, revoked_at")
      .eq("org_id", currentOrg.id)
      .order("created_at", { ascending: false })
      .then(({ data }) => { if (data) setExportTokens(data); });
  }, [currentOrg]);

  const createExportToken = async () => {
    if (!currentOrg?.id || !session?.user?.id) return;
    setExportWorking(true);
    const token = newExportToken();
    const { data, error } = await supabase.from("export_tokens").insert({
      org_id: currentOrg.id, token, created_by: session.user.id, label: "Google Sheets",
    }).select("id, token, label, created_at, last_used_at, expires_at, revoked_at").single();
    setExportWorking(false);
    if (error) { showToast("Could not create export token: " + error.message); return; }
    setExportTokens(ts => [data, ...ts]);
    setRevealedToken(data.id);
    showToast("Export token created. Paste the snippet into your Apps Script.", "success");
  };

  const revokeExportToken = async (id) => {
    const { error } = await supabase.from("export_tokens")
      .update({ revoked_at: new Date().toISOString() }).eq("id", id);
    if (error) { showToast("Could not revoke: " + error.message); return; }
    setExportTokens(ts => ts.map(t => t.id === id ? { ...t, revoked_at: new Date().toISOString() } : t));
    showToast("Export token revoked.", "success");
  };

  const saveOrgTimezone = async (tz) => {
    if (!tz || !currentOrg?.id) return;
    setTzSaving(true);
    const { error } = await supabase.from("organizations").update({ timezone: tz }).eq("id", currentOrg.id);
    setTzSaving(false);
    if (error) { showToast("Could not save time zone: " + error.message); return; }
    setCurrentOrg(o => ({ ...o, timezone: tz }));
    setTzDraft("");
    showToast(`Re-entry times will be shown in ${tz}.`, "success");
  };

  // The posting has to carry an emergency medical facility and the state
  // pesticide regulator alongside the application information. Both are the
  // farm's to supply: the nearest operating facility is a local fact, and a
  // guessed phone number on an emergency display is worse than a blank one.
  const saveOrgContacts = async (next) => {
    if (!currentOrg?.id) return;
    setContactSaving(true);
    const { error } = await supabase.from("organizations")
      .update({ posting_contacts: next }).eq("id", currentOrg.id);
    setContactSaving(false);
    if (error) { showToast("Could not save posting contacts: " + error.message); return; }
    setCurrentOrg(o => ({ ...o, posting_contacts: next }));
    setContactDraft(null);
    showToast("Posting contacts saved.", "success");
  };

  const createReiLink = async () => {
    if (!currentOrg?.id || !session?.user?.id) return;
    // Without the farm's zone every re-entry instant would be computed in UTC, so
    // the posting would be hours wrong. Make it a precondition, not a footnote.
    if (!currentOrg.timezone) { showToast("Set your farm time zone first."); return; }
    setReiWorking(true);
    const token = newReiToken();
    const { data, error } = await supabase.from("rei_links").insert({
      org_id: currentOrg.id, token, window_days: reiWindowDays, created_by: session.user.id,
    }).select("id, token, label, window_days, created_at, expires_at, revoked_at").single();
    setReiWorking(false);
    if (error) { showToast("Could not create posting link: " + error.message); return; }
    setReiLinks(ls => [data, ...ls]);
    showToast("Posting link created. Print the poster for the field gate.", "success");
  };

  const revokeReiLink = async (id) => {
    const { error } = await supabase.from("rei_links")
      .update({ revoked_at: new Date().toISOString() }).eq("id", id);
    if (error) { showToast("Could not revoke: " + error.message); return; }
    setReiLinks(ls => ls.map(l => l.id === id ? { ...l, revoked_at: new Date().toISOString() } : l));
    showToast("Link revoked. Any printed QR for it now shows nothing.", "success");
  };

  async function handleSignIn() {
    setAuthWorking(true); setAuthError("");
    const { error } = await supabase.auth.signInWithPassword({ email: authEmail, password: authPassword });
    if (error) setAuthError(error.message);
    setAuthWorking(false);
  }

  async function handleSignUp() {
    setAuthWorking(true); setAuthError("");
    // emailRedirectTo pins the confirmation link to boomlog.app. Supabase only
    // honours it if the URL is on the project's redirect allow-list; otherwise it
    // quietly falls back to the Site URL, so both have to be set in the dashboard.
    const { error } = await supabase.auth.signUp({
      email: authEmail,
      password: authPassword,
      options: { emailRedirectTo: authRedirectTo() },
    });
    if (error) setAuthError(error.message);
    else setAuthError("Check your email for a confirmation link — it may land in spam.");
    setAuthWorking(false);
  }

  async function handleForgotPassword() {
    setAuthWorking(true); setAuthError(""); setAuthNotice("");
    // Same redirect rule as sign-up: the link opens boomlog.app, which must be on
    // the project's redirect allow-list in the Supabase dashboard.
    const { error } = await supabase.auth.resetPasswordForEmail(authEmail.trim(), { redirectTo: authRedirectTo() });
    if (error) setAuthError(error.message);
    else setAuthNotice("If that email has a BoomLog account, a reset link is on its way. Check spam too.");
    setAuthWorking(false);
  }

  async function handleSetNewPassword() {
    if (newPassword.length < 6) { setAuthError("Use at least 6 characters."); return; }
    if (newPassword !== newPassword2) { setAuthError("The two passwords don't match."); return; }
    setAuthWorking(true); setAuthError("");
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setAuthWorking(false);
    if (error) { setAuthError(error.message); return; }
    setPwRecovery(false); setPwChangeOpen(false); setNewPassword(""); setNewPassword2("");
    showToast("Password updated.", "success");
  }

  // Pro features are on for a paid Pro plan or during a new farm's 30-day trial.
  // The database and the ai-assistant function apply the same rule.
  const isPaidPro  = currentOrg?.plan === "pro";
  const trialLeft  = isPaidPro ? 0 : trialDaysLeft(currentOrg);
  const isPro      = isPaidPro || trialLeft > 0;
  const isOwner    = userRole === "owner";
  const isViewer   = userRole === "viewer" || userRole === "applicator";
  const isMetric   = currentOrg?.unit_system === "metric";
  // Opt-in specialty features, enabled per org by the owner in the Team tab
  const orgFeatures       = currentOrg?.features || {};
  const targetZoneEnabled = !!orgFeatures.targetZone;

  // Org crop list — falls back to crops already assigned to fields if org list is empty
  const orgCrops = React.useMemo(() => {
    const saved = Array.isArray(currentOrg?.crops) ? currentOrg.crops : [];
    if (saved.length) return saved;
    return [...new Set(fieldLibrary.map(f => f.crop).filter(Boolean))].sort();
  }, [currentOrg?.crops, fieldLibrary]);

  // Viewers land in applicator view and can't navigate away
  useEffect(() => {
    if (isViewer) setView("applicator");
  }, [isViewer]); // eslint-disable-line

  // ── First-run setup ─────────────────────────────────────────────────────────
  // Progress is derived from real row counts rather than a stored flag, so the
  // checklist can't claim a step is done when the library behind it is empty.
  const setupSteps = React.useMemo(() => buildSetupSteps({
    fields:    fieldLibrary.length,
    chemicals: chemicals.length,
    equipment: equipment.length,
    licensed:  licensed.length,
    tickets:   tickets.length,
  }), [fieldLibrary.length, chemicals.length, equipment.length, licensed.length, tickets.length]);
  const setupComplete = setupSteps.every(s => s.done);
  const showSetupCard = isOwner && !setupComplete && !orgFeatures.setupHidden;

  // The wizard is only for a genuinely untouched org — an established one is
  // never interrupted by it, whether or not it has the flag.
  //
  // This re-checks on every render rather than only when the org id appears. The
  // org-create screen sets currentOrg straight from the RPC instead of reloading
  // it, so "the org exists" and "the libraries have settled" land on different
  // renders; keyed only on the org, this missed its one window and the wizard
  // showed up on the next visit instead. wizardSkipped and setupDone are what
  // stop it coming back, so widening the deps can't make it nag.
  useEffect(() => {
    if (dbLoading || !currentOrg || !isOwner || wizardSkipped || wizardOpen) return;
    if (orgFeatures.setupDone) return;
    const untouched = !fieldLibrary.length && !chemicals.length && !equipment.length
      && !licensed.length && !tickets.length;
    if (untouched) setWizardOpen(true);
  }, [dbLoading, currentOrg?.id, isOwner, orgFeatures.setupDone, wizardSkipped, wizardOpen, fieldLibrary.length, chemicals.length, equipment.length, licensed.length, tickets.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const markSetupDone = async (patch) => {
    const next = { ...orgFeatures, ...patch };
    const { error } = await supabase.from("organizations").update({ features: next }).eq("id", currentOrg.id);
    if (error) { showToast("Couldn't save that: " + error.message); return; }
    setCurrentOrg(prev => ({ ...prev, features: next }));
  };

  // Everything the wizard collected, saved in one pass. Each library write is
  // reported on its own so a failure names the thing that didn't land.
  const completeWizard = async (data) => {
    const patch = {
      unit_system: data.unitSystem,
      crops: data.crops,
      features: { ...orgFeatures, setupDone: true },
    };
    if (data.farmLat != null) {
      patch.farm_zip = data.farmZip;
      patch.farm_lat = data.farmLat;
      patch.farm_lng = data.farmLng;
    }
    const { error } = await supabase.from("organizations").update(patch).eq("id", currentOrg.id);
    if (error) { showToast("Couldn't save your setup: " + error.message); return; }
    setCurrentOrg(prev => ({ ...prev, ...patch }));

    if (data.equipment) {
      // The database assigns the id; read it back so the local record matches the row.
      const rec = { name: data.equipment.name, acresPerHour: data.equipment.acresPerHour };
      const { data: eqRow, error: eqErr } = await supabase.from("equipment").insert({
        name: rec.name, acres_per_hour: rec.acresPerHour,
        user_id: session.user.id, org_id: currentOrg.id,
      }).select("id").single();
      if (eqErr) showToast("The sprayer didn't save: " + eqErr.message);
      else setEquipment([{ ...rec, id: eqRow.id }]);
    }
    if (data.licensed) {
      const rec = { name: data.licensed.name, license: data.licensed.license };
      const { data: licRow, error: licErr } = await supabase.from("licensed_applicators").insert({
        ...rec, user_id: session.user.id, org_id: currentOrg.id,
      }).select("id").single();
      if (licErr) showToast("The applicator didn't save: " + licErr.message);
      else setLicensed([{ ...rec, id: licRow.id }]);
    }

    setWizardOpen(false);
    setView(data.destination === "fields" ? "fieldMgr" : "log");
  };

  // Checklist "Go" targets map onto the shell's own views.
  const goToSetupStep = (target) => {
    if (target === "newTicket") { setForm(blank()); setEditingId(null); setView("form"); return; }
    if (target === "people")    { setView("equipMgr"); setLibTab("people"); return; }
    if (target === "equipMgr")  { setView("equipMgr"); setLibTab("equip");  return; }
    setView(target);
  };

  const toggleTeamView = async (ticketId, current) => {
    const next = !current;
    setTickets(prev => prev.map(t => t.id === ticketId ? { ...t, team_view: next } : t));
    const { error } = await supabase.from("tickets").update({ team_view: next }).eq("id", ticketId);
    if (error) {
      showToast("Failed to update team view: " + error.message);
      setTickets(prev => prev.map(t => t.id === ticketId ? { ...t, team_view: current } : t));
    }
  };

  const moveField = (index, dir) => {
    const arr = [...form.selectedFields];
    const swap = index + dir;
    if (swap < 0 || swap >= arr.length) return;
    [arr[index], arr[swap]] = [arr[swap], arr[index]];
    set("selectedFields", arr);
  };

  async function submitSectorChat() {
    const question = chatInput.trim();
    if (!question || chatLoading) return;
    setChatMessages(prev => [...prev, { role: "user", content: question }]);
    setChatInput("");
    setChatLoading(true);
    try {
      // Pass last 10 messages as history for multi-turn context
      const history = chatMessages.slice(-10).map(m => ({ role: m.role, content: m.content }));
      const { data, error } = await supabase.functions.invoke("ai-assistant", {
        // The advisor looks up the operation's records itself, scoped by the user's login
        body: { action: "advisor", question, history },
      });
      if (error) throw new Error(await aiErrorMessage(error));
      const parsed = JSON.parse(data.result);
      setChatMessages(prev => [...prev, { role: "assistant", content: parsed.answer ?? "No response received." }]);
    } catch (e) {
      setChatMessages(prev => [...prev, { role: "assistant", content: "Error: " + e.message }]);
    } finally {
      setChatLoading(false);
    }
  }

  function renderReportMarkdown(text) {
    const inlineBold = (str, keyPrefix) => str.split(/(\*\*[^*]+\*\*)/g).map((p, j) =>
      p.startsWith("**") && p.endsWith("**") ? <strong key={`${keyPrefix}-${j}`}>{p.slice(2,-2)}</strong> : p
    );
    // Mobile reads from the theme so replies stay legible in dark mode.
    const body = theme.ink;
    const fs   = isMobile ? 13.5 : 12;
    return text.split("\n").map((line, i) => {
      if (line.startsWith("## "))
        return <div key={i} style={{ fontSize:13, fontWeight:800, color: theme.onGreen, letterSpacing:"0.06em", textTransform:"uppercase", borderBottom:`1.5px solid ${theme.line}`, paddingBottom:3, marginTop:12, marginBottom:4 }}>{line.slice(3)}</div>;
      if (line.startsWith("### "))
        return <div key={i} style={{ fontSize: isMobile ? 13 : 12, fontWeight:700, color: theme.ink, marginTop:8, marginBottom:2 }}>{line.slice(4)}</div>;
      if (line.startsWith("---"))
        return <hr key={i} style={{ border:"none", borderTop:`1px solid ${theme.line}`, margin:"8px 0" }} />;
      if (line.startsWith("* ") || line.startsWith("- "))
        return <div key={i} style={{ fontSize: fs, color: body, paddingLeft:14, position:"relative", marginBottom:2, lineHeight: isMobile ? 1.5 : undefined }}><span style={{ position:"absolute", left:2 }}>•</span>{inlineBold(line.slice(2), i)}</div>;
      if (/^\d+\.\s/.test(line))
        return <div key={i} style={{ fontSize: fs, color: body, paddingLeft:14, marginBottom:2, lineHeight: isMobile ? 1.5 : undefined }}>{inlineBold(line, i)}</div>;
      if (line.trim() === "")
        return <div key={i} style={{ height:4 }} />;
      return <div key={i} style={{ fontSize: fs, color: body, lineHeight:1.6, marginBottom:1 }}>{inlineBold(line, i)}</div>;
    });
  }

  useEffect(() => {
    if (chatOpen && chatBottomRef.current)
      chatBottomRef.current.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages, chatOpen]);

  // ── Load all data from Supabase on session change + Realtime subscription
  useEffect(() => {
    if (!session) return;

    async function loadAll() {
      setDbLoading(true);
      const [f, c, p, e, la, nla, t, cs] = await Promise.all([
        supabase.from("fields").select("*, boundary_geojson").order("name"),
        supabase.from("chemicals").select("*").order("name"),
        supabase.from("pests").select("*").order("name"),
        supabase.from("equipment").select("*").order("name"),
        supabase.from("licensed_applicators").select("*").order("name"),
        supabase.from("non_licensed_applicators").select("*").order("name"),
        supabase.from("tickets").select("*").order("created_at", { ascending: false }),
        supabase.from("crop_seasons").select("*"),
      ]);
      setFieldLibrary((f.data || []).map(x => ({ ...x, traits: x.traits || [] })));
      if (cs.data?.length) {
        const seasons = {};
        cs.data.forEach(r => { seasons[r.crop_name] = r.season; });
        setCropSeasons(seasons);
      }
      setChemicals((c.data || []).map(ch => ({ ...ch, formType: ch.form_type || ch.formType || "L", containerSize: ch.container_size ?? ch.containerSize ?? null, activeIngredient: ch.active_ingredient ?? ch.activeIngredient ?? "", sdsUrl: ch.sds_url ?? ch.sdsUrl ?? "" })));
      setPestLibrary(p.data || []);
      setEquipment((e.data || []).map(eq => ({ ...eq, acresPerHour: eq.acres_per_hour || eq.acresPerHour || 75 })));
      setLicensed(la.data || []);
      setNonLicensed(nla.data || []);
      setTickets((t.data || []).map(normalizeTicket));
      setDbLoading(false);
      // Loaded on its own so a problem here never holds up the rest of the app.
      const dh = await supabase.from("drift_hazards").select("*");
      if (!dh.error) setDriftHazards(dh.data || []);
    }
    loadAll();

    const channel = supabase
      .channel(`tickets-sync-${session.user.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "tickets" }, ({ new: row }) => {
        setTickets(prev => prev.find(t => t.id === row.id) ? prev : [normalizeTicket(row), ...prev]);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "tickets" }, ({ new: row }) => {
        setTickets(prev => prev.map(t => t.id === row.id ? normalizeTicket(row) : t));
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "tickets" }, ({ old: row }) => {
        setTickets(prev => prev.filter(t => t.id !== row.id));
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [session?.user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Poll queued tickets every 15 s — WebSockets drop silently on mobile,
  // so realtime alone isn't reliable when the screen locks or network switches.
  // Only fetches id + field_schedule — ~1-3 KB per ticket vs 15-50 KB for select("*")
  const refreshTeamTickets = React.useCallback(async () => {
    if (!session?.user?.id) return;
    const { data } = await supabase.from("tickets")
      .select("id, field_schedule")
      .eq("team_view", true);
    if (data) {
      setTickets(prev => prev.map(t => {
        const fresh = data.find(r => r.id === t.id);
        if (!fresh) return t;
        const sched = fresh.field_schedule || t.fieldSchedule || [];
        return { ...t, fieldSchedule: sched, field_schedule: sched };
      }));
    }
  }, [session?.user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Poll only when the applicator view is active; 30 s interval keeps data
  // fresh without burning metered mobile data (≈ 150 KB/hr vs 8 MB/hr).
  useEffect(() => {
    // Poll when applicator view is open (any role) OR when owner/member is on
    // the saved-tickets tab and there are active queued tickets to watch.
    const hasActiveQueue = tickets.some(t => t.team_view);
    const shouldPoll = session?.user?.id && (
      view === "applicator" ||
      (view === "log" && hasActiveQueue)
    );
    if (!shouldPoll) return;
    const id = setInterval(refreshTeamTickets, 30000);
    return () => clearInterval(id);
  }, [refreshTeamTickets, view, tickets.some(t => t.team_view)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Total acres auto-computed from selected fields
  const autoAcres         = form.selectedFields.reduce((s, f) => s + (parseFloat(f.acres) || 0), 0);
  const totalAcres        = acresOverride !== "" ? (parseFloat(acresOverride) || 0) : autoAcres;
  const totalAcresDisplay = totalAcres > 0 ? totalAcres.toFixed(2) : "0";

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  // Crop Season Status ties the field picker to what is actually in the ground: a crop
  // marked Pre-Season or Post-Harvest isn't planted, so its fields count as fallow.
  const fallowCrop = [...orgCrops, ...fieldLibrary.map(f => f.crop)].find(c => /^fallow$/i.test(c || "")) || "Fallow";
  const isFallowCrop = (c) => /^fallow$/i.test(c || "");
  const isOffSeason  = (c) => !!c && !isFallowCrop(c) && (cropSeasons[c] || "in_season") !== "in_season";
  const offSeasonCrops = [...new Set(fieldLibrary.map(f => f.crop).filter(isOffSeason))];
  const siteForField = (field) => !field.crop ? "" : isOffSeason(field.crop) ? fallowCrop : field.crop;
  const fieldMatchesSite = (field, site) => !!site && (isFallowCrop(site)
    ? (isFallowCrop(field.crop) || isOffSeason(field.crop))
    : field.crop === site);
  const SEASON_LABEL = { pre_season: "pre-season", post_harvest: "post-harvest" };

  // The ticket's crop/site comes from its fields: each field's library crop, or Fallow
  // when that crop is out of season. Several sites are listed together ("Cotton, Fallow").
  // A saved ticket being edited keeps the crop it was sprayed under, so changing the
  // season later doesn't rewrite old records.
  const siteFieldKey = form.selectedFields.map(sf => sf.id).join(",");
  const derivedSite = [...new Set(form.selectedFields
    .map(sf => siteForField(fieldLibrary.find(fl => fl.id === sf.id) || sf))
    .filter(Boolean))].sort().join(", ");
  useEffect(() => {
    if (editingId && form.crop) return;
    if (form.crop !== derivedSite) setForm(f => ({ ...f, crop: derivedSite }));
  }, [siteFieldKey, derivedSite, editingId]); // eslint-disable-line react-hooks/exhaustive-deps

  const libraryCrops = [...new Set(fieldLibrary.map(f => f.crop).filter(Boolean))].sort();
  const fieldCropFromSearch = (q) => {
    const t = (q || "").trim().toLowerCase();
    return t ? (libraryCrops.find(c => c.toLowerCase().startsWith(t)) || null) : null;
  };

  const addField    = (field) => {
    if (form.selectedFields.find(f => f.id === field.id)) return;
    setForm(f => ({ ...f, selectedFields: [...f.selectedFields, field] }));
    // Keep a crop search (or chip) in place so several fields can be tapped in a row;
    // a search for a field's own name is cleared once that field is added.
    if (!fieldCropFromSearch(fieldSearch)) setFieldSearch("");
  };
  const removeField = (id) => set("selectedFields", form.selectedFields.filter(f => f.id !== id));

  const updateCropSeason = async (cropName, season) => {
    const prev = cropSeasons[cropName];
    setCropSeasons(s => ({ ...s, [cropName]: season }));
    const { error } = await supabase.from("crop_seasons").upsert(
      { crop_name: cropName, season, user_id: session.user.id, org_id: currentOrg?.id },
      { onConflict: "org_id,crop_name" }
    );
    if (error) {
      setCropSeasons(s => ({ ...s, [cropName]: prev }));
      showToast(isOwner
        ? "Couldn't save crop season: " + error.message
        : "Only the org owner can change crop seasons.");
    }
  };

  const addChemRow    = (chemId) => {
    // Newest on top, so the row just added sits right under the picker.
    setForm(f => ({ ...f, chemRows: [{ id: crypto.randomUUID(), chemId: chemId||'', ratePerAcre: "", inputMode:"rate", galPerTank:"" }, ...f.chemRows] }));
  };
  const removeChemRow = (id)       => setForm(f => ({ ...f, chemRows: f.chemRows.filter(r => r.id !== id) }));
  const updateChemRow = (id, k, v) => setForm(f => ({ ...f, chemRows: f.chemRows.map(r => r.id===id ? {...r,[k]:v} : r) }));

  const { acreLoads, fullLoads } = calcTotals({ ...form, totalAcres });

  const selectedEquip = equipment.find(e => e.name === form.equipmentType);
  const acresPerHour  = selectedEquip?.acresPerHour || 75;

  // Convert wind degrees to compass direction
  const degreesToDir = (deg) => {
    const dirs = ["N","NE","E","SE","S","SW","W","NW"];
    return dirs[Math.round(deg / 45) % 8];
  };

  // 78569 = Mission/McAllen TX area — geocoded coords
  // Use org-configured farm location; fall back to central McAllen if not set
  const WX_LAT = currentOrg?.farm_lat  || 26.2159;
  const WX_LON = currentOrg?.farm_lng  || -98.3253;

  const fetchWeather = async () => {
    setWxLoading(true);
    setWxError("");
    try {
      // Open-Meteo: free, no API key, CORS-friendly
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${WX_LAT}&longitude=${WX_LON}&current=temperature_2m,wind_speed_10m,wind_direction_10m&temperature_unit=fahrenheit&wind_speed_unit=mph`;
      const res  = await fetch(url);
      const data = await res.json();
      const cur  = data.current;
      set("windSpeed", String(Math.round(cur.wind_speed_10m)));
      set("windDir",   degreesToDir(Math.round(cur.wind_direction_10m)));
      set("airTemp",   String(Math.round(cur.temperature_2m)));
      setWxError("");
    } catch (err) {
      setWxError("Weather unavailable. Check your internet connection and try again.");
    } finally {
      setWxLoading(false);
    }
  };

  // Stable key of only EPA-having chemical IDs — no-EPA chemicals never trigger AI
  const chemIdKey = form.chemRows
    .map(r => r.chemId)
    .filter(id => id && chemicals.find(c => c.id === id)?.epa?.trim())
    .join(",");
  const fieldKey  = form.selectedFields.map(sf => sf.id).join(",");

  // Debounced compatibility check — fires only when the set of chemicals changes
  useEffect(() => {
    if (!isPro) { setAiCompatWarning(null); return; }
    const chemRows = form.chemRows;
    const filledRows = chemRows.filter(r => r.chemId);
    if (filledRows.length < 2) { setAiCompatWarning(null); return; }
    if (compatDebounceRef.current) clearTimeout(compatDebounceRef.current);
    compatDebounceRef.current = setTimeout(async () => {
      setAiCompatLoading(true);
      try {
        const products = filledRows.map(r => {
          const c = chemicals.find(x => x.id === r.chemId);
          return c && c.epa?.trim() ? chemForAI(c) : null;
        }).filter(Boolean);
        if (products.length < 2) { setAiCompatWarning(null); return; }
        const res = await callAI("compatibility", { products });
        setAiCompatWarning(res);
      } catch { setAiCompatWarning(null); }
      finally { setAiCompatLoading(false); }
    }, 600);
  }, [chemIdKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounced crop safety check — fires when chemicals or fields change
  useEffect(() => {
    if (!isPro) { setAiCropSafety(null); return; }
    const chemRows = form.chemRows;
    const filledRows = chemRows.filter(r => r.chemId);
    const fieldsWithTraits = form.selectedFields.map(sf => {
      const f = fieldLibrary.find(x => x.id === sf.id);
      if (!f) return null;
      const crop = f.crop || form.crop || "";
      const fHasGMOTrait = (f.traits || []).some(k => GRAIN_GMO_TRAITS.includes(k));
      const defaultTraits = (NON_GMO_CROPS.includes(f.crop) || (GRAIN_SORGHUM_CROPS.includes(f.crop) && !fHasGMOTrait)) ? ["non-gmo"] : [];
      return { name: f.name, crop, traits: f.traits || defaultTraits, season: cropSeasons[crop] || "in_season" };
    }).filter(Boolean);
    if (!filledRows.length || !fieldsWithTraits.length) { setAiCropSafety(null); return; }
    if (cropSafetyDebounceRef.current) clearTimeout(cropSafetyDebounceRef.current);
    cropSafetyDebounceRef.current = setTimeout(async () => {
      setAiCropSafetyLoading(true);
      try {
        const chems = filledRows.map(r => { const c = chemicals.find(x => x.id === r.chemId); return c && c.epa?.trim() ? chemForAI(c) : null; }).filter(Boolean);
        if (!chems.length) { setAiCropSafety(null); return; }
        const res = await callAI("crop-safety", { fields: fieldsWithTraits, chemicals: chems });
        setAiCropSafety(res);
      } catch { setAiCropSafety(null); }
      finally { setAiCropSafetyLoading(false); }
    }, 800);
  }, [chemIdKey, fieldKey, form.crop, JSON.stringify(cropSeasons)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounced adjuvant recommendation — fires only when the set of chemicals changes
  useEffect(() => {
    if (!isPro) { setAiAdjuvants(null); return; }
    const chemRows = form.chemRows;
    const filledRows = chemRows.filter(r => r.chemId);
    if (!filledRows.length) { setAiAdjuvants(null); return; }
    if (adjuvantDebounceRef.current) clearTimeout(adjuvantDebounceRef.current);
    adjuvantDebounceRef.current = setTimeout(async () => {
      setAiAdjuvantsLoading(true);
      try {
        const products = filledRows.map(r => {
          const c = chemicals.find(x => x.id === r.chemId);
          return c && c.epa?.trim() ? chemForAI(c) : null;
        }).filter(Boolean);
        if (!products.length) { setAiAdjuvants(null); return; }
        const res = await callAI("suggest-adjuvants", { products });
        setAiAdjuvants(res);
      } catch { setAiAdjuvants(null); }
      finally { setAiAdjuvantsLoading(false); }
    }, 700);
  }, [chemIdKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveTicket = async () => {
    if (isSaving) return null;
    if (attachBusy) { showToast("Wait for the photos to finish uploading, then save."); return null; }
    setIsSaving(true);
    const missing = [
      !form.selectedFields.length               && "Fields",
      form.selectedFields.length && !form.crop  && "Crop / site (set a crop on these fields in Library)",
      !(Array.isArray(form.targetPest) ? form.targetPest.length : form.targetPest) && "Target pest/weed/disease",
      !form.windSpeed                           && "Wind speed",
      !form.equipmentType                       && "Equipment",
      !form.licensedApplicant                   && "Applicator",
      !form.tankSize                            && "Tank size",
      !form.pressure                            && "Pressure",
      !form.galPerAcre                          && "Gal/acre",
    ].filter(Boolean);
    if (missing.length) {
      setIsSaving(false);
      return alert("Please complete the following before saving:\n\n• " + missing.join("\n• "));
    }
    const { acreLoadsRaw } = calcTotals({ ...form, totalAcres });
    const chemDetails = form.chemRows
      .filter(r => r.chemId && (r.ratePerAcre || (r.inputMode === "galtank" && r.galPerTank)))
      .map(r => {
        const c = chemicals.find(x => x.id === r.chemId);
        if (!c) return null;
        const { effRate, isOzUnit, roundQtr, calc } = resolveChemRow(r, c, acreLoadsRaw, form, totalAcres);
        const fmtFull    = (oz) => roundQtr && isOzUnit ? (fmtOzAsDecimalGal(oz) || "—") : fmtTankAmount(oz, c.unit);
        const partRaw    = r.inputMode === "galtank" ? calc.totalPerTankRaw : calc.partialPerTankRaw;
        const tankFmt    = fmtFull(calc.totalPerTankRaw);
        const partialFmt = calc.partialAcres > 0.01 ? fmtFull(partRaw) : null;
        return {
          name: c.name, epa: c.epa, rei: c.rei, unit: c.unit,
          activeIngredient: c.activeIngredient || "",
          ratePerAcre: parseFloat(effRate||0).toFixed(4),
          roundQtrGal: r.roundQtrGal || false,
          jug2_5gal: r.jug2_5gal || false,
          inputMode: r.inputMode || "rate",
          galPerTank: r.galPerTank || "",
          totalPerTank: calc.totalPerTank,
          totalPerTankFmt: tankFmt,
          partialPerTankFmt: partialFmt,
          partialAcres: calc.partialAcres > 0.01 ? calc.partialAcres.toFixed(1) : null,
        };
      }).filter(Boolean);
    // Build new schedule, then restore actual times/weather for fields still on the ticket.
    // Without this, editing a ticket (e.g. removing fields) wipes all recorded start/stop data.
    const freshSchedule = buildFieldSchedule(form.selectedFields, form.timeStart, acresPerHour);
    const existingSchedule = editingId
      ? (tickets.find(t => t.id === editingId)?.fieldSchedule || [])
      : [];
    const fieldSchedule = freshSchedule.map(fs => {
      const prev = existingSchedule.find(e => e.id === fs.id);
      if (!prev) return fs;
      return {
        ...fs,
        actualTimeStart:  prev.actualTimeStart  ?? fs.actualTimeStart,
        actualTimeEnd:    prev.actualTimeEnd    ?? fs.actualTimeEnd,
        actualDateStart:  prev.actualDateStart  ?? fs.actualDateStart,
        actualDateEnd:    prev.actualDateEnd    ?? fs.actualDateEnd,
        fieldWeather:     prev.fieldWeather     ?? fs.fieldWeather,
      };
    });
    // Re-derive the cab queue status from the new field list. Adding fields to a
    // completed ticket must reopen it, or it stays filed under "Completed" in the cab.
    const allFieldsDone = fieldSchedule.length > 0 && fieldSchedule.every(fs => fs.actualTimeEnd);
    const anyFieldStarted = fieldSchedule.some(fs => fs.actualTimeStart || fs.actualTimeEnd);
    const queueStatus = allFieldsDone ? "completed"
      : anyFieldStarted ? "in_progress"
      : "queued";
    const computedEnd   = fieldSchedule.length ? fieldSchedule[fieldSchedule.length - 1].timeEnd : form.timeEnd;
    const mainCalc = calcTotals({ ...form, totalAcres });
    const resolvedEquipType = form.equipmentType === "__other__" ? (form.equipmentTypeCustom || "") : form.equipmentType;
    const newTicket = {
      ...form, totalAcres: totalAcresDisplay,
      chemicals: chemDetails, acreLoads, fullLoads: mainCalc.fullLoads,
      partialLoads: mainCalc.partialLoads,
      partialAcres: mainCalc.partialAcres > 0.01 ? mainCalc.partialAcres.toFixed(1) : null,
      id: editingId || Date.now(),
      timeStart: form.timeStart, timeEnd: computedEnd || form.timeEnd,
      fieldSchedule,
      queue_status: queueStatus,
      targetPest: Array.isArray(form.targetPest) ? form.targetPest : [],
      airTemp: form.airTemp, primeBoom: form.primeBoom, flushCleanout: form.flushCleanout,
      equipmentType: resolvedEquipType,
      acresPerHour,
      licensedApplicant: form.licensedApplicant,
      licensedApplicantLicense: form.licensedApplicantLicense,
      nonLicensedApplicant: form.nonLicensedApplicant,
    };
    const dbRow = (t) => ({
      id:                         t.id,
      date:                       t.date,
      time_start:                 t.timeStart,
      time_end:                   t.timeEnd,
      crop:                       t.crop,
      target_pest:                JSON.stringify(t.targetPest),
      wind_speed:                 t.windSpeed,
      wind_dir:                   t.windDir,
      air_temp:                   t.airTemp,
      tank_size:                  t.tankSize,
      pressure:                   t.pressure,
      gal_per_acre:               t.galPerAcre,
      target_zone:                !!t.targetZone,
      target_zone_pct:            t.targetZone && parseFloat(t.targetZonePct) > 0 ? parseFloat(t.targetZonePct) : null,
      prime_boom:                 t.primeBoom,
      flush_cleanout:             t.flushCleanout,
      equipment_type:             t.equipmentType,
      acres_per_hour:             t.acresPerHour,
      licensed_applicant:         t.licensedApplicant,
      licensed_applicant_license: t.licensedApplicantLicense,
      non_licensed_applicant:     t.nonLicensedApplicant,
      notes:                      t.notes,
      total_acres:                String(t.totalAcres),
      full_loads:                 String(t.fullLoads),
      partial_loads:              t.partialLoads,
      partial_acres:              t.partialAcres ? String(t.partialAcres) : null,
      acre_loads:                 String(t.acreLoads),
      selected_fields:            t.selectedFields,
      chemicals:                  t.chemicals,
      chem_rows:                  t.chemRows,
      field_schedule:             t.fieldSchedule,
      queue_status:               t.queue_status,
      attachments:                t.attachments || [],
      wait_winds:                 t.waitWinds || [],
    });

    // The phone sometimes never hears back even though the save went through, which left
    // the button stuck on "Saving…". Give each attempt a time limit, then retry with an
    // upsert on the ticket id: it is safe to repeat and also confirms whether the first one landed.
    const withTimeout = (promise, ms) => Promise.race([
      promise,
      new Promise(resolve => setTimeout(() => resolve({ timedOut: true }), ms)),
    ]);
    const isEdit = !!editingId;
    const existingNum = isEdit ? (tickets.find(x => x.id === editingId)?.ticketNumber || 0) : null;
    const row = {
      ...dbRow(newTicket),
      ...(isEdit ? { ticket_number: existingNum } : {}),
      user_id: session.user.id, org_id: currentOrg?.id,
    };

    let assignedTicketNumber;
    try {
      let res = await withTimeout(
        isEdit
          ? supabase.from("tickets").update(row).eq("id", editingId)
          : supabase.from("tickets").insert(row).select("id, ticket_number").single(),
        15000
      );
      if (res.timedOut) {
        res = await withTimeout(
          supabase.from("tickets").upsert(row, { onConflict: "id" }).select("id, ticket_number").single(),
          15000
        );
      }
      if (res.timedOut) {
        showToast("No answer from the server, so the save couldn't be confirmed. Check your signal, then open the Saved tab to see if the ticket is there before saving again.");
        return null;
      }
      if (res.error) { showToast("Failed to save ticket: " + res.error.message); return null; }
      assignedTicketNumber = isEdit ? existingNum : res.data?.ticket_number;
    } catch (e) {
      showToast("Failed to save ticket: " + (e?.message || "unknown error"));
      return null;
    } finally {
      setIsSaving(false);
    }

    const finalTicket = { ...newTicket, ticketNumber: assignedTicketNumber };
    // Realtime may also deliver this row; the subscription guard prevents duplicates
    setTickets(prev => isEdit
      ? prev.map(x => x.id === editingId ? finalTicket : x)
      : [finalTicket, ...prev.filter(x => x.id !== finalTicket.id)]);
    showToast(`Ticket #${String(assignedTicketNumber || "").padStart(3, "0")} ${isEdit ? "updated" : "saved"}`, "success");

    rememberLastUsed(finalTicket);
    // Drift split: open the next group of held fields as a new ticket with the same mix.
    if (pendingSplits.length) {
      const [next, ...rest] = pendingSplits;
      // eslint-disable-next-line no-unused-vars
      const { id: _i, ticketNumber: _n, ticket_number: _tn, fieldSchedule: _fs, field_schedule: _fs2, queue_status: _q, team_view: _tv, ...base } = form;
      setForm({ ...base, selectedFields: next.fields, waitWinds: next.winds });
      setPendingSplits(rest);
      setEditingId(null);
      setAcresOverride(""); setShowAcresInput(false);
      showToast(`Ticket #${String(assignedTicketNumber || "").padStart(3, "0")} saved. Now save the held fields: waiting for a ${windList(next.winds) || "better"} wind.`, "success");
      return assignedTicketNumber;
    }
    setForm(blank());
    setManualTank(false);
    setManualGpa(false);
    setAcresOverride("");
    setShowAcresInput(false);
    setEditingId(null);
    setView("log");
    return assignedTicketNumber;
  };

  const saveActualTime = async (ticket, fieldIdx, key, value) => {
    const updatedSchedule = (ticket.fieldSchedule || []).map((fs, i) => {
      if (i !== fieldIdx) return fs;
      if (key.startsWith("fieldWeather.")) {
        const subKey = key.slice("fieldWeather.".length);
        return { ...fs, fieldWeather: { ...(fs.fieldWeather || {}), [subKey]: value } };
      }
      return { ...fs, [key]: value };
    });
    setTickets(prev => prev.map(t => t.id === ticket.id ? { ...t, fieldSchedule: updatedSchedule } : t));
    const { error } = await supabase.from("tickets")
      .update({ field_schedule: updatedSchedule })
      .eq("id", ticket.id);
    if (error) console.error("Failed to save actual time:", error);
  };

  const saveFieldSchedule = async (ticketId, updatedSchedule) => {
    // Auto-transition queue_status based on schedule state
    const ticket = tickets.find(t => t.id === ticketId);
    const currentStatus = ticket?.queue_status || "queued";
    const anyStarted = updatedSchedule.some(fs => fs.actualTimeStart);
    const allDone    = updatedSchedule.length > 0 && updatedSchedule.every(fs => fs.actualTimeEnd);

    let statusUpdate = {};
    if (allDone && currentStatus !== "completed") {
      statusUpdate = { queue_status: "completed" };
    } else if (anyStarted && currentStatus === "queued") {
      statusUpdate = { queue_status: "in_progress" };
    }

    setTickets(prev => prev.map(t =>
      t.id === ticketId
        ? { ...t, fieldSchedule: updatedSchedule, ...statusUpdate }
        : t
    ));
    const { error } = await supabase.from("tickets")
      .update({ field_schedule: updatedSchedule, ...statusUpdate })
      .eq("id", ticketId);
    if (error) showToast("Failed to save field time: " + error.message);
  };

  const saveFarmZip = async () => {
    const query = farmZipDraft.trim();
    if (!query) return;
    setFarmZipSaving(true);
    try {
      // Nominatim (OpenStreetMap) — works with city names, postal codes, addresses worldwide
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=1`,
        { headers: { "Accept-Language": "en" } }
      );
      if (!res.ok) { alert("Location not found. Try a nearby city or town name."); return; }
      const data = await res.json();
      if (!data.length) { alert("Location not found. Try entering a city name, town, or postal code."); return; }
      const lat = parseFloat(data[0].lat);
      const lng = parseFloat(data[0].lon);
      // Show first 3 parts of display name (e.g. "Lyford, Willacy County, Texas")
      const displayName = data[0].display_name.split(",").slice(0, 3).join(",").trim();
      const { error } = await supabase.from("organizations")
        .update({ farm_zip: query, farm_lat: lat, farm_lng: lng })
        .eq("id", currentOrg.id);
      if (error) { showToast("Failed to save location: " + error.message); return; }
      setCurrentOrg(prev => ({ ...prev, farm_zip: query, farm_lat: lat, farm_lng: lng }));
      setFarmZipDraft("");
      showToast(`Farm location set to ${displayName}.`, "success");
    } catch {
      alert("Could not look up location. Check your connection and try again.");
    } finally { setFarmZipSaving(false); }
  };

  const executeReset = async () => {
    if (resetConfirm !== "DELETE" || !currentOrg?.id) return;
    setResetWorking(true);
    try {
      if (resetAction === "fields") {
        const { error } = await supabase.from("fields").delete().eq("org_id", currentOrg.id);
        if (error) { showToast("Reset failed: " + error.message); return; }
        setFieldLibrary([]);
        showToast("Field library cleared.", "success");
      } else if (resetAction === "chemicals") {
        const { error } = await supabase.from("chemicals").delete().eq("org_id", currentOrg.id);
        if (error) { showToast("Reset failed: " + error.message); return; }
        setChemicals([]);
        showToast("Chemical library cleared.", "success");
      } else if (resetAction === "account") {
        // Delete in dependency order: tickets first, then library data
        const tables = ["tickets", "fields", "chemicals", "equipment",
                        "licensed_applicators", "non_licensed_applicators", "pests"];
        for (const table of tables) {
          const { error } = await supabase.from(table).delete().eq("org_id", currentOrg.id);
          if (error) { showToast(`Reset failed on ${table}: ` + error.message); return; }
        }
        setTickets([]);
        setFieldLibrary([]);
        setChemicals([]);
        setEquipment([]);
        setLicensed([]);
        setNonLicensed([]);
        setPestLibrary([]);
        showToast("Account data cleared.", "success");
      }
      setResetAction(null);
      setResetConfirm("");
    } finally { setResetWorking(false); }
  };

  const runFieldMerge = async () => {
    if (fieldMergeIds.size < 2 || !fieldMergeKeepId || !fieldMergeName.trim()) return;
    setFieldMerging(true);
    const ids = Array.from(fieldMergeIds);
    const { error } = await supabase.rpc("merge_fields_with_boundary", {
      p_source_ids: ids,
      p_new_name:   fieldMergeName.trim(),
      p_keep_id:    fieldMergeKeepId,
      p_org_id:     currentOrg?.id,
    });
    if (error) { showToast("Merge failed: " + error.message); setFieldMerging(false); return; }
    // Refresh field library to get updated boundary_geojson
    const { data } = await supabase.from("fields").select("*, boundary_geojson").order("name");
    if (data) setFieldLibrary(data.map(x => ({ ...x, traits: x.traits || [] })));
    setFieldMergeIds(new Set());
    setFieldMergeName("");
    setFieldMergeKeepId(null);
    setFieldMerging(false);
    showToast(`Fields merged into "${fieldMergeName.trim()}".`, "success");
  };

  const saveOrgCrops = async (newList) => {
    const { error } = await supabase.from("organizations")
      .update({ crops: newList })
      .eq("id", currentOrg.id);
    if (error) showToast("Failed to save crops: " + error.message);
    else setCurrentOrg(prev => ({ ...prev, crops: newList }));
  };

  const addOrgCrop = async () => {
    const name = cropInput.trim();
    if (!name) return;
    if (orgCrops.includes(name)) { setCropInput(""); return; }
    await saveOrgCrops([...orgCrops, name]);
    setCropInput("");
  };

  const removeOrgCrop = (name) => saveOrgCrops(orgCrops.filter(c => c !== name));

  const reorderTicketFields = async (ticketId, newSelectedFields, newFieldSchedule) => {
    setTickets(prev => prev.map(t =>
      t.id === ticketId ? { ...t, selectedFields: newSelectedFields, fieldSchedule: newFieldSchedule } : t
    ));
    const { error } = await supabase.from("tickets")
      .update({ selected_fields: newSelectedFields, field_schedule: newFieldSchedule })
      .eq("id", ticketId);
    if (error) showToast("Failed to save field order: " + error.message);
  };

  // ── Field Manager
  const fieldFileRef = useRef();
  const fieldImportRef = useRef();
  const [csvStage,      setCsvStage]      = useState("idle");
  const [csvHeaders,    setCsvHeaders]    = useState([]);
  const [csvRows,       setCsvRows]       = useState([]);
  const [csvColMap,     setCsvColMap]     = useState({ nameCol:"", acresCol:"", cropCol:"", latCol:"", lngCol:"", coordCol:"" });
  const [csvImporting,  setCsvImporting]  = useState(false);
  const [csvSelected,   setCsvSelected]   = useState(new Set()); // row indices checked for merge
  const [csvMergeGroups,setCsvMergeGroups]= useState([]);        // [{name, indices, acres}]
  const [csvMergeName,  setCsvMergeName]  = useState("");        // name being chosen for pending merge
  const [csvCropMap,    setCsvCropMap]    = useState({});        // { rawCropName: resolvedCropName }
  const [fieldMergeIds, setFieldMergeIds] = useState(new Set()); // field IDs selected to merge
  const [fieldMergeName,setFieldMergeName]= useState("");
  const [fieldMergeKeepId,setFieldMergeKeepId] = useState(null);
  const [fieldMerging,  setFieldMerging]  = useState(false);
  const [fieldMergeMode,setFieldMergeMode]= useState(false);
  const [newField,      setNewField]      = useState({ name:"", acres:"", crop:"", traits:[] });
  const [addFieldOpen,  setAddFieldOpen]  = useState(false);
  const [addFieldMode,  setAddFieldMode]  = useState(null); // null | "manual" | "csv" | "shape"
  const [editingFieldId,       setEditingFieldId]       = useState(null);
  const [editFieldDraft,       setEditFieldDraft]       = useState({});
  const [copyBoundaryTargetId, setCopyBoundaryTargetId] = useState(null);
  const [boundarySearch,       setBoundarySearch]       = useState("");
  const [fmFillMissingOnly,    setFmFillMissingOnly]    = useState(false);
  const [fieldReorderMode,     setFieldReorderMode]     = useState(false);
  const [fmReviewMode,         setFmReviewMode]         = useState("table"); // "table" | "map"
  const [fmDropState,          setFmDropState]          = useState(null);    // { fmid, search } — open dropdown
  const [fmAvailCols,          setFmAvailCols]          = useState([]);
  const [fmColMap,             setFmColMap]             = useState({ nameCol:"", idCol:"", farmCol:"", cropCol:"" });

  // ── Shapefile importer state
  const [fmStage,       setFmStage]       = useState("upload"); // "upload" | "review" | "result"
  const [fmParsing,     setFmParsing]     = useState(false);
  const [fmParseError,  setFmParseError]  = useState("");
  const [fmFeatures,    setFmFeatures]    = useState([]);       // parsed GeoJSON features
  const [fmMatches,     setFmMatches]     = useState({});       // keyed by FLD_FMID → { status, fieldId, confirmed }
  const [fmImporting,   setFmImporting]   = useState(false);
  const [fmImportError, setFmImportError] = useState("");
  const [fmResult,      setFmResult]      = useState(null);     // { updated, created, rows }
  const fmFileRef = useRef();

  // Robust CSV line parser — handles quoted fields containing commas, escaped quotes
  const parseCSVLine = (line) => {
    const result = []; let cur = "", inQ = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') { if (inQ && line[i+1] === '"') { cur += '"'; i++; } else inQ = !inQ; }
      else if (c === ',' && !inQ) { result.push(cur.trim()); cur = ""; }
      else cur += c;
    }
    result.push(cur.trim());
    return result;
  };

  // Strip $, commas, % and parse to float
  const parseNum = (s) => {
    const n = parseFloat(String(s||"").replace(/[$,%\s]/g,"").replace(/,/g,""));
    return isNaN(n) ? null : n;
  };

  // Parse a combined "lat, lng" / "lat lng" / "lat/lng" column into {lat, lng}
  const parseCombinedCoord = (val) => {
    const s = String(val||"").replace(/[()[\]]/g,"").trim();
    const parts = s.split(/[,;\s/|]+/).map(x => x.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const lat = parseFloat(parts[0]), lng = parseFloat(parts[1]);
      if (!isNaN(lat) && !isNaN(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180)
        return { lat, lng };
    }
    return null;
  };

  // Shapefile (.zip) import. Lives at App scope (not inside the importer card) because
  // the always-mounted file input that the mobile sheet triggers needs to reach it.
  const handleFmZip = async (file) => {
    if (!file) return;
    setFmParsing(true); setFmParseError("");
    try {
      const zip = await JSZip.loadAsync(file);
      const shpEntry = Object.values(zip.files).find(f => f.name.toLowerCase().endsWith(".shp"));
      const dbfEntry = Object.values(zip.files).find(f => f.name.toLowerCase().endsWith(".dbf"));
      if (!shpEntry || !dbfEntry) throw new Error("No .shp / .dbf found in zip.");
      const [shpBuf, dbfBuf] = await Promise.all([
        shpEntry.async("arraybuffer"),
        dbfEntry.async("arraybuffer"),
      ]);
      const features = [];
      const source = await shapefile.open(shpBuf, dbfBuf);
      let result = await source.read();
      while (!result.done) { features.push(result.value); result = await source.read(); }

      const firstProps = features[0]?.properties || {};
      const cols = Object.keys(firstProps);

      // Auto-detect which column serves each role
      const detect = (...candidates) => candidates.find(c => cols.includes(c)) || "";
      const detected = {
        nameCol: detect("FLD_NM","NAME","Field Name","FieldName","FIELD_NAME","FIELD_NM","Name","label","Label","FIELDNAME","name"),
        idCol:   detect("FLD_FMID","FIELD_ID","FieldId","GlobalID","GLOBALID","FID","ID","field_id"),
        farmCol: detect("FARM_NM","FARM_NAME","FarmName","Farm","FARMNAME","farm_name","Farm Name","FARM"),
        cropCol: detect("CROP_CYCLE","CROP","Crop","Year","YEAR","Season","SEASON","CropYear","crop"),
      };

      setFmFeatures(features);
      setFmColMap(detected);

      if ("FLD_FMID" in firstProps) {
        // FarmMobile format — skip mapping, build match state and go straight to review
        const ms = {};
        features.forEach(feat => {
          const fmid = feat.properties.FLD_FMID;
          const name = feat.properties.FLD_NM || "";
          if (!fmid) return;
          const byFmid = fieldLibrary.find(f => f.fmid && f.fmid === fmid);
          if (byFmid) { ms[fmid] = { status:"auto", fieldId: byFmid.id, confirmed: true }; return; }
          const byName = fieldLibrary.find(f => f.name.toLowerCase() === name.toLowerCase());
          if (byName) { ms[fmid] = { status:"auto", fieldId: byName.id, confirmed: true }; return; }
          let best = null, bestScore = 0;
          fieldLibrary.forEach(f => { const s = fmSimilarity(name, f.name); if (s > bestScore) { bestScore = s; best = f; } });
          ms[fmid] = best && bestScore >= 0.8
            ? { status:"suggested", fieldId: best.id, confirmed: false }
            : { status:"unmatched", fieldId: "__new__", confirmed: false };
        });
        setFmMatches(ms);
        setFmStage("review");
      } else {
        // Unknown format — show column mapping stage
        setFmAvailCols(cols);
        setFmStage("mapping");
      }
    } catch (err) {
      setFmParseError("Parse error: " + err.message);
    } finally {
      setFmParsing(false);
      if (fmFileRef.current) fmFileRef.current.value = "";
    }
  };

  // Mobile: the add-field sheet only handles picking the file. When an import moves
  // on to column mapping / review, close the sheet so its card (rendered in the
  // Fields view) is visible. Declared after fmStage / csvStage to avoid a TDZ.
  useEffect(() => {
    if (!isMobile) return;
    if (["mapping", "review"].includes(fmStage) || ["mapping", "review"].includes(csvStage)) {
      setAddFieldOpen(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [isMobile, fmStage, csvStage]);

  // One import box for the Fields screen. Boundaries and spreadsheets used to be
  // two cards asking the same question, and you had to know which kind of file you
  // had before you could start. The extension decides instead; both importers keep
  // their own handler and their own mapping flow from there.
  const handleFieldImportFile = (file) => {
    if (!file) return;
    const name = (file.name || "").toLowerCase();
    if (/\.(csv|txt)$/.test(name))     return handleFieldCSV({ target: { files: [file], value: "" } });
    if (/\.(zip|shp|dbf)$/.test(name)) return handleFmZip(file);
    showToast("That file can't be imported — use a zipped shapefile (.zip) or a .csv.");
  };

  const handleFieldCSV = (e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      // Strip UTF-8 BOM if present
      const text = ev.target.result.replace(/^﻿/, "");
      const lines = text.split(/\r?\n/).filter(l => l.trim());
      if (lines.length < 2) { showToast("CSV needs at least a header row and one data row."); return; }

      const headers = parseCSVLine(lines[0]).map(h => h.replace(/^"|"$/g,"").trim());
      const rows = lines.slice(1)
        .map(line => {
          const parts = parseCSVLine(line);
          const obj = {};
          headers.forEach((h, i) => { obj[h] = (parts[i] || "").replace(/^"|"$/g, "").trim(); });
          return obj;
        })
        .filter(r => Object.values(r).some(v => v)); // skip blank rows

      if (!rows.length) { showToast("No data rows found."); return; }

      // Auto-detect columns
      const find = (...terms) => {
        const lowerH = headers.map(h => h.toLowerCase());
        return headers.find((_, i) => terms.some(t => lowerH[i].includes(t))) || "";
      };
      const detected = {
        nameCol:  find("field name","fieldname","name","tract","field","parcel"),
        acresCol: find("acres","area","acreage","size"),
        cropCol:  find("crop","commodity","crop type","croptype","planted"),
        latCol:   find("latitude"," lat ","y_coord"),
        lngCol:   find("longitude"," lng ","long","x_coord"),
        // combined lat/lng column (e.g. "26.4483, -97.9014")
        coordCol: find("coord","coordinates","location","gps","latlong","lat/long","lat,long"),
      };

      setCsvHeaders(headers);
      setCsvRows(rows);
      setCsvColMap(detected);
      setCsvMergeGroups([]);
      setCsvSelected(new Set());
      setCsvCropMap({});
      setCsvStage("mapping");
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const runCSVImport = async () => {
    if (!csvColMap.nameCol) return;
    setCsvImporting(true);
    let addedCount = 0, updatedCount = 0, skippedCount = 0;
    const toAdd = [], toUpdate = [];
    // id is now assigned by the fields_id_seq sequence — don't set it manually

    // Build effective rows: merge groups collapsed to one entry, others as-is
    const mergedIndices = new Set(csvMergeGroups.flatMap(g => g.indices));
    const effectiveRows = [
      ...csvMergeGroups.map(g => ({
        _merged: true,
        _name: g.name,
        _acres: g.acres,
        _lat: null, _lng: null,
        _crop: csvColMap.cropCol
          ? csvRows[g.indices[0]]?.[csvColMap.cropCol]?.trim() || ""
          : "",
      })),
      ...csvRows
        .map((row, i) => ({ ...row, _rowIdx: i }))
        .filter(row => !mergedIndices.has(row._rowIdx)),
    ];

    effectiveRows.forEach((row) => {
      let name, acres, crop, lat, lng;

      if (row._merged) {
        name = row._name; acres = row._acres; crop = row._crop; lat = null; lng = null;
      } else {
        name  = row[csvColMap.nameCol]?.trim();
        acres = csvColMap.acresCol ? parseNum(row[csvColMap.acresCol]) : null;
        const rawCrop = csvColMap.cropCol ? row[csvColMap.cropCol]?.trim() || "" : "";
        crop = rawCrop ? (csvCropMap[rawCrop] ?? rawCrop) : "";
        // Separate or combined coordinate columns
        if (csvColMap.coordCol) {
          const c = parseCombinedCoord(row[csvColMap.coordCol]);
          lat = c?.lat ?? null; lng = c?.lng ?? null;
        } else {
          lat = csvColMap.latCol ? parseNum(row[csvColMap.latCol]) : null;
          lng = csvColMap.lngCol ? parseNum(row[csvColMap.lngCol]) : null;
        }
      }

      const existing = fieldLibrary.find(f => f.name.toLowerCase() === name.toLowerCase());
      if (existing) {
        const patch = { ...existing };
        if (acres != null) patch.acres = acres;
        if (crop) patch.crop = crop;
        if (lat != null && lng != null) { patch.centroid_lat = lat; patch.centroid_lng = lng; }
        toUpdate.push(patch);
        updatedCount++;
      } else {
        const rec = { name, acres: acres ?? 0, crop, traits: [] };
        if (lat != null && lng != null) { rec.centroid_lat = lat; rec.centroid_lng = lng; }
        toAdd.push(rec);
        addedCount++;
      }
    });

    try {
      if (toAdd.length) {
        const { data: inserted, error } = await supabase.from("fields")
          .insert(toAdd.map(a => fieldForWrite({ ...a, user_id: session.user.id, org_id: currentOrg?.id })))
          .select("*, boundary_geojson");
        if (error) { showToast("Import error: " + error.message); return; }
        // Replace toAdd entries with the DB-assigned IDs
        if (inserted) toAdd.splice(0, toAdd.length, ...inserted.map(x => ({ ...x, traits: x.traits || [] })));
      }
      for (const f of toUpdate) {
        await supabase.from("fields")
          .update(fieldForWrite(f)).eq("id", f.id).eq("org_id", currentOrg.id);
      }
      setFieldLibrary(prev => {
        const map = new Map(prev.map(f => [f.id, f]));
        toUpdate.forEach(f => map.set(f.id, f));
        toAdd.forEach(f => map.set(f.id, f));
        return Array.from(map.values());
      });
      setCsvStage("idle");
      setCsvRows([]);
      setCsvHeaders([]);
      setCsvMergeGroups([]);
      setCsvSelected(new Set());

      // Auto-add any new crops from the import that aren't in the org crop list
      const importedCrops = [...new Set(
        [...toAdd, ...toUpdate].map(f => f.crop?.trim()).filter(Boolean)
      )];
      const newCrops = importedCrops.filter(c => !orgCrops.includes(c));
      if (newCrops.length) await saveOrgCrops([...orgCrops, ...newCrops]);

      showToast(`✓ ${addedCount} added, ${updatedCount} updated${skippedCount ? `, ${skippedCount} skipped` : ""}${newCrops.length ? ` · ${newCrops.length} new crop${newCrops.length>1?"s":""} added to your list` : ""}.`, "success");
    } finally { setCsvImporting(false); }
  };

  const addManualField = async () => {
    if (!newField.name || !newField.acres) return alert("Field name and acres are required.");
    const hasGMOTrait = (newField.traits || []).some(k => GRAIN_GMO_TRAITS.includes(k));
    const autoTraits = (NON_GMO_CROPS.includes(newField.crop) || (GRAIN_SORGHUM_CROPS.includes(newField.crop) && !hasGMOTrait))
      ? ["non-gmo"]
      : (newField.traits || []);
    // No id — sequence assigns it; insert with select to get assigned id back
    const rec = { name: newField.name, acres: parseFloat(newField.acres), crop: newField.crop||"", traits: autoTraits };
    const { data, error } = await supabase.from("fields")
      .insert(fieldForWrite({ ...rec, user_id: session.user.id, org_id: currentOrg?.id }))
      .select("*").single();
    if (error) { showToast("Failed to save field: " + error.message); return; }
    setFieldLibrary(fl => [...fl, { ...rec, id: data.id }]);
    setNewField({ name:"", acres:"", crop:"", traits:[] });
  };
  // Library deletes are immediate and permanent, so ask first (tickets and members already do).
  const confirmDelete = (name, what) =>
    window.confirm(`Delete ${name ? `"${name}"` : `this ${what}`}? This cannot be undone.`);
  const deleteField = (id) => {
    if (!confirmDelete(fieldLibrary.find(f => f.id === id)?.name, "field")) return;
    setFieldLibrary(fl => fl.filter(f => f.id !== id));
    supabase.from("fields").delete().eq("id", id).then(({ error }) => {
      if (error) showToast("Failed to delete field: " + error.message);
    });
  };
  // Strip computed columns that PostgREST can't write back to the fields table
  const fieldForWrite = ({ boundary_geojson, ...rest }) => rest; // eslint-disable-line no-unused-vars

  const copyBoundary = async (sourceId) => {
    const { error } = await supabase.rpc("copy_field_boundary", {
      p_source_id: sourceId,
      p_target_id: copyBoundaryTargetId,
      p_org_id:    currentOrg?.id,
    });
    if (error) { showToast("Failed to copy boundary: " + error.message); return; }
    const source = fieldLibrary.find(f => f.id === sourceId);
    setFieldLibrary(fl => fl.map(f =>
      f.id === copyBoundaryTargetId
        ? { ...f, boundary: source.boundary || true, boundary_geojson: source.boundary_geojson, centroid_lat: source.centroid_lat, centroid_lng: source.centroid_lng }
        : f
    ));
    setCopyBoundaryTargetId(null);
    setBoundarySearch("");
    showToast(`Boundary copied from "${source.name}".`, "success");
  };

  const clearBoundary = async (fieldId) => {
    const { error } = await supabase.rpc("clear_field_boundary", {
      p_field_id: fieldId,
      p_org_id:   currentOrg?.id,
    });
    if (error) { showToast("Failed to clear boundary: " + error.message); return; }
    setFieldLibrary(fl => fl.map(f =>
      f.id === fieldId
        ? { ...f, boundary: null, boundary_geojson: null, centroid_lat: null, centroid_lng: null }
        : f
    ));
    setCopyBoundaryTargetId(null);
    showToast("Boundary cleared.", "success");
  };

  const saveFieldEdit = () => {
    if (!editFieldDraft.name || !editFieldDraft.acres) return alert("Field name and acres are required.");
    const updated = { ...editFieldDraft, acres: parseFloat(editFieldDraft.acres) };
    setFieldLibrary(fl => fl.map(f => f.id === updated.id ? updated : f));
    supabase.from("fields").upsert(fieldForWrite({ ...updated, user_id: session.user.id, org_id: currentOrg?.id })).then(({ error }) => {
      if (error) showToast("Failed to update field: " + error.message);
      else showToast("Field saved.", "success");
    });
    setEditingFieldId(null);
  };

  // ── Chemical Manager
  const chemFileRef     = useRef();
  const scanLabelRef    = useRef();
  const [chemUpMsg,       setChemUpMsg]       = useState("");
  const [newChem,         setNewChem]         = useState({ name:"", epa:"", rei:"", unit:"oz", formType:"L", containerSize:"", activeIngredient:"", sdsUrl:"", price:"" });
  const [scanLabelLoading, setScanLabelLoading] = useState(false);
  const [chemDupWarning,  setChemDupWarning]  = useState("");
  const [editingChemId,   setEditingChemId]   = useState(null);
  const [editChemDraft,   setEditChemDraft]   = useState({});
  const [addChemOpen,     setAddChemOpen]     = useState(false);
  // The + button's page has a Ticket / Scouting switch at the top; it starts on Ticket each time.
  const [newMode,         setNewMode]         = useState("ticket");
  const [attachBusy,      setAttachBusy]      = useState(false);  // a ticket photo is uploading
  const [driftHazards,    setDriftHazards]    = useState([]);     // houses / crops / water beside fields
  const [driftFieldId,    setDriftFieldId]    = useState(null);   // Fields tab: drift editor open on this field
  useEffect(() => { if (view !== "form") setNewMode("ticket"); }, [view]);
  const scoutMode = view === "form" && !editingId && newMode === "scout";

  const findChemDup = (name, epa) => {
    const n = name?.trim().toLowerCase();
    const e = epa?.trim().toLowerCase();
    return chemicals.find(c =>
      (n && c.name?.trim().toLowerCase() === n) ||
      (e && e !== "na" && c.epa?.trim().toLowerCase() === e)
    ) || null;
  };

  const scanLabel = (e) => {
    const file = e.target.files[0]; if (!file) return;
    e.target.value = "";
    setScanLabelLoading(true);
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const dataUrl = ev.target.result;
        const comma = dataUrl.indexOf(",");
        const imageBase64 = dataUrl.slice(comma + 1);
        const mediaType = dataUrl.slice(5, comma).split(";")[0];
        const crops = [...new Set(fieldLibrary.map(f => f.crop).filter(Boolean))];
        const { data, error } = await supabase.functions.invoke("ai-assistant", {
          body: { action: "scan-label", imageBase64, mediaType, crops },
        });
        if (error) throw new Error(await aiErrorMessage(error));
        const parsed = JSON.parse(data.result);
        const filledName = parsed.name || "";
        const filledEpa  = parsed.epa  || "";
        setNewChem(c => ({
          ...c,
          name:          filledName          || c.name,
          epa:           filledEpa           || c.epa,
          rei:           parsed.rei           || c.rei,
          unit:          ["oz","dry oz","lb"].includes(parsed.unit) ? parsed.unit : c.unit,
          formType:      ["L","E","S","WDG","WP","D","A"].includes(parsed.formType) ? parsed.formType : c.formType,
          containerSize: parsed.containerSize || c.containerSize,
          activeIngredient: (parsed.activeIngredient && parsed.activeIngredient !== "NA" ? parsed.activeIngredient : "") || c.activeIngredient,
        }));
        const dup = findChemDup(filledName, filledEpa);
        if (dup) setChemDupWarning(`Already in library: "${dup.name}" (EPA ${dup.epa})`);
        else setChemDupWarning("");
      } catch (err) {
        showToast("Label scan failed: " + err.message);
      } finally {
        setScanLabelLoading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleChemCSV = (e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const rows = parseCSV(ev.target.result);
      // Columns: ID, Chemical Name, EPA #, REI, Unit, Formulation Type, Container Size,
      // Active Ingredient, Price, Price Unit. The leading ID column is optional — a list
      // without it still imports. Columns after Price Unit (supplier, invoice…) are ignored.
      const hasId = (rows[0]?.[0] || "").trim().toLowerCase() === "id";
      let addedCount = 0, updatedCount = 0, skipped = 0, epaChanged = 0, priced = 0;
      const badPrices = [];
      const recs = [];
      rows.slice(1).forEach(cols => {
        const [name, epa, rei, unit, formType, containerSize, activeIngredient, price, priceUnit] =
          (hasId ? cols.slice(1) : cols).map(v => (v ?? "").trim());
        // Only the name is required: adjuvants legitimately have no EPA # or REI.
        if (!name) { skipped++; return; }
        const rawId = hasId ? parseInt(cols[0], 10) : NaN;
        // Match by id, else by exact name. Never by EPA alone — some products share one.
        const match = (!isNaN(rawId) && chemicals.find(c => c.id === rawId))
          || chemicals.find(c => c.name?.trim().toLowerCase() === name.toLowerCase())
          || null;
        if (match?.epa && epa && match.epa.trim().toLowerCase() !== epa.toLowerCase()) epaChanged++;
        const recUnit = unit || match?.unit || "oz";
        const recForm = formType || match?.formType || "L";
        let newPrice = priceToBasis(price, priceUnit, { unit: recUnit, formType: recForm });
        if (newPrice === undefined) { badPrices.push(name); newPrice = null; }
        if (newPrice != null) priced++;
        recs.push({
          // New products get no id here: the database assigns it on insert.
          ...(match ? { id: match.id } : {}),
          name,
          epa:  epa  || match?.epa || "NA",
          rei:  rei  || match?.rei || "",
          unit: recUnit,
          formType: recForm,
          containerSize: containerSize ? parseFloat(containerSize) : (match?.containerSize ?? null),
          // A blank cell never wipes an existing value — this list gets filled in over several passes.
          activeIngredient: activeIngredient || match?.activeIngredient || "",
          // Price follows the same rule; a $/oz invoice price is converted to $/gal.
          price:  newPrice ?? match?.price ?? null,
          // Not a CSV column: keep what the library already has, or the upsert blanks it.
          sdsUrl: match?.sdsUrl || "",
        });
        match ? updatedCount++ : addedCount++;
      });
      const updates = recs.filter(r => r.id != null);
      const adds    = recs.filter(r => r.id == null);
      const toRow = (a) => {
        const { formType: ft, containerSize: cs, activeIngredient: ai, sdsUrl: sds, ...rest } = a;
        return { ...rest, form_type: ft, container_size: cs ?? null, active_ingredient: ai?.trim() || null, sds_url: sds?.trim() || null, user_id: session.user.id, org_id: currentOrg?.id };
      };
      if (updates.length) {
        setChemicals(prev => {
          const byId = new Map(updates.map(r => [r.id, r]));
          return prev.map(c => byId.get(c.id) || c);
        });
        supabase.from("chemicals").upsert(updates.map(toRow)).then(({ error }) => {
          if (error) showToast("Failed to import chemicals: " + error.message);
        });
      }
      if (adds.length) {
        // Added products join the library from the rows the database returns, so each
        // one carries the id it was actually given.
        supabase.from("chemicals").insert(adds.map(toRow)).select("*").then(({ data: added, error }) => {
          if (error) { showToast("Failed to import chemicals: " + error.message); return; }
          setChemicals(prev => prev.concat((added || []).map(ch => ({ ...ch, formType: ch.form_type || ch.formType || "L", containerSize: ch.container_size ?? ch.containerSize ?? null, activeIngredient: ch.active_ingredient ?? ch.activeIngredient ?? "", sdsUrl: ch.sds_url ?? ch.sdsUrl ?? "" }))));
        });
      }
      setChemUpMsg(`✓ ${updatedCount} updated, ${addedCount} added${priced ? `, ${priced} priced` : ""}${epaChanged ? `, ${epaChanged} EPA # changed` : ""}${skipped ? `, ${skipped} skipped` : ""}.`);
      if (badPrices.length) showToast(`Price not loaded for ${badPrices.join(", ")}: its Price Unit doesn't fit the product (use gal or oz for liquids, lb or dry oz for dry).`);
      setTimeout(() => setChemUpMsg(""), badPrices.length ? 8000 : 4000);
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const addManualChem = () => {
    const adjuvant = newChem.formType === "A";
    if (!newChem.name || (!adjuvant && (!newChem.epa || !newChem.rei)))
      return alert(adjuvant ? "Name is required." : "Name, EPA #, and REI are required.");
    const dup = findChemDup(newChem.name, newChem.epa);
    if (dup) { setChemDupWarning(`Already in library: "${dup.name}" (EPA ${dup.epa})`); return; }
    setChemDupWarning("");
    const newChemRec = { ...newChem, containerSize: newChem.containerSize ? parseFloat(newChem.containerSize) : null, price: parsePrice(newChem.price) };
    const { formType: ft, containerSize: cs, activeIngredient: ai, sdsUrl: sds, ...chemRest } = newChemRec;
    supabase.from("chemicals").insert({ ...chemRest, form_type: ft, container_size: cs ?? null, active_ingredient: ai?.trim() || null, sds_url: sds?.trim() || null, user_id: session.user.id, org_id: currentOrg?.id }).select("id").single().then(({ data: row, error }) => {
      if (error) { showToast("Failed to save chemical: " + error.message); return; }
      setChemicals(c => [...c, { ...newChemRec, id: row.id }]);
    });
    setNewChem({ name:"", epa:"", rei:"", unit:"oz", formType:"L", containerSize:"", activeIngredient:"", sdsUrl:"", price:"" });
  };
  const deleteChem = (id) => {
    if (!confirmDelete(chemicals.find(x => x.id === id)?.name, "chemical")) return;
    setChemicals(c => c.filter(x => x.id !== id));
    supabase.from("chemicals").delete().eq("id", id).then(({ error }) => {
      if (error) showToast("Failed to delete chemical: " + error.message);
    });
  };

  const addPest = (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (pestLibrary.find(p => p.name.toLowerCase() === trimmed.toLowerCase())) return;
    const rec = { id: Date.now(), name: trimmed };
    setPestLibrary(prev => [...prev, rec].sort((a, b) => a.name.localeCompare(b.name)));
    supabase.from("pests").insert({ name: trimmed, user_id: session.user.id, org_id: currentOrg?.id })
      .then(({ error }) => { if (error) showToast("Failed to save pest: " + error.message); });
  };
  // From the scouting form: saves straight away and hands back the row, so the
  // form can select it. A name already in the library (any case) is reused.
  const addPestFromScouting = async (name) => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const existing = pestLibrary.find(p => p.name.toLowerCase() === trimmed.toLowerCase());
    if (existing) return existing;
    const { data, error } = await supabase.from("pests")
      .insert({ name: trimmed, user_id: session.user.id, org_id: currentOrg?.id })
      .select().single();
    if (error) { showToast("Couldn't add pest: " + error.message); return null; }
    setPestLibrary(prev => [...prev, data].sort((a, b) => a.name.localeCompare(b.name)));
    showToast(`Added ${data.name} to the pest library`, "success");
    return data;
  };
  const deletePest = (id) => {
    if (!confirmDelete(pestLibrary.find(p => p.id === id)?.name, "pest")) return;
    setPestLibrary(prev => prev.filter(p => p.id !== id));
    supabase.from("pests").delete().eq("id", id).then(({ error }) => {
      if (error) showToast("Failed to delete pest: " + error.message);
    });
  };
  const saveChemEdit = () => {
    const adjuvant = editChemDraft.formType === "A";
    if (!editChemDraft.name || (!adjuvant && (!editChemDraft.epa || !editChemDraft.rei)))
      return alert(adjuvant ? "Name is required." : "Name, EPA #, and REI are required.");
    const updated = {
      ...editChemDraft,
      containerSize: editChemDraft.containerSize ? parseFloat(editChemDraft.containerSize) : null,
      price: parsePrice(editChemDraft.price),
    };
    setChemicals(c => c.map(x => x.id === updated.id ? updated : x));
    const { formType, containerSize, activeIngredient, sdsUrl, ...rest } = updated;
    supabase.from("chemicals").upsert({ ...rest, form_type: formType, container_size: containerSize ?? null, active_ingredient: activeIngredient?.trim() || null, sds_url: sdsUrl?.trim() || null, user_id: session.user.id, org_id: currentOrg?.id }).then(({ error }) => {
      if (error) showToast("Failed to update chemical: " + error.message);
      else showToast("Chemical saved.", "success");
    });
    setEditingChemId(null);
  };

  // Every field is offered whatever the ticket's crop (off season the library tags no
  // longer match what is in the ground); fields tagged with the ticket's crop come first.
  // The search also matches the library crop, so typing "cotton" lists last season's
  // cotton fields without changing the ticket's own crop.
  const fieldQuery = fieldSearch.trim().toLowerCase();
  // History for the filters: every ticket but the one being edited.
  const historyTickets = tickets.filter(t => t.id !== editingId);
  const fieldFilterOn  = countFieldFilters(fieldFilters) > 0;
  const passesFilter   = makeFieldFilter(fieldFilters, { tickets: historyTickets, cropSeasons });
  const filterMatches  = fieldFilterOn ? fieldLibrary.filter(passesFilter) : fieldLibrary;
  const filterMatchIds = fieldFilterOn ? new Set(filterMatches.map(f => f.id)) : null;
  const lastSprayed    = fieldFilters.notSprayedDays ? lastSprayedByField(historyTickets) : null;
  const lastProduct    = fieldFilters.products.length || fieldFilters.residual === "yes" ? lastProductByField(historyTickets, fieldFilters) : null;
  const filterLeft     = filterMatches.filter(f => !form.selectedFields.find(s => s.id === f.id)).length;
  const filteredFields = filterMatches.filter(f =>
    (f.name.toLowerCase().includes(fieldQuery) || (f.crop || "").toLowerCase().includes(fieldQuery)) &&
    !form.selectedFields.find(s => s.id === f.id)
  ).sort((a, b) => fieldMatchesSite(b, form.crop) - fieldMatchesSite(a, form.crop));
  // With a filter on, or a search naming a crop, offer to add every listed field at once.
  const searchedCrop = fieldCropFromSearch(fieldSearch);
  const addAllFields = fieldFilterOn
    ? filteredFields
    : searchedCrop ? filteredFields.filter(f => f.crop === searchedCrop) : [];
  const addAllLabel  = fieldFilterOn ? "filtered" : searchedCrop;
  const addFields = (fields) => {
    if (!fields.length) return;
    setForm(f => ({
      ...f,
      selectedFields: [...f.selectedFields, ...fields.filter(x => !f.selectedFields.find(s => s.id === x.id))],
    }));
    setFieldSearch("");
  };

  // ── Render ─────────────────────────────────────────────────────────────────────
  // Entry screens (loading, sign in, create org). Phones: a green hero with the form
  // card overlapping it. Desktop: an accent brand panel beside a centered form card.
  const entryPage = isMobile
    ? { minHeight:"100vh", background: theme.canvas, fontFamily:"'Hanken Grotesk',system-ui,sans-serif" }
    : { minHeight:"100vh", background: theme.canvas, display:"flex", fontFamily:"'Hanken Grotesk',system-ui,sans-serif" };
  const entryCard = (w) => isMobile
    ? { position:"relative", background: theme.card, border:`1px solid ${theme.line}`, borderRadius:22, padding:"20px 18px 18px", margin:"-44px 16px 24px", boxShadow:"0 14px 34px -14px rgba(20,40,26,0.35)" }
    : { background: theme.card, border:`1px solid ${theme.line}`, borderRadius:20, padding:"30px 30px 26px", width:w, maxWidth:"100%", boxSizing:"border-box", boxShadow:"0 14px 34px -14px rgba(20,40,26,0.3)" };
  // 16px on mobile so iOS doesn't zoom the page when the field is focused.
  const entryInput = { border:`1.5px solid ${theme.inputLine}`, borderRadius:12, padding: isMobile ? "13px 14px" : "12px 14px", fontSize: isMobile ? 16 : 15, fontFamily:"inherit", outline:"none", background: theme.input, color: theme.ink };
  const entryBtn = (off) => ({ background: off ? theme.fill : theme.green, color: off ? theme.mut : "#fff", border:"none", borderRadius:14, padding:"14px 0", fontWeight:800, fontSize: isMobile ? 16 : 15, cursor: off ? "default" : "pointer", fontFamily:"inherit" });
  const entryBrand = (
    <div style={{ flex:"0 0 42%", maxWidth:560, background:`linear-gradient(180deg, ${theme.side} 0%, ${theme.side2} 100%)`, color:"#fff",
      display: isNarrowDesk ? "none" : "flex", flexDirection:"column", justifyContent:"space-between", padding:"44px 48px", boxSizing:"border-box" }}>
      <div style={{ display:"flex", alignItems:"center", gap:12 }}>
        <div style={{ width:42, height:42, borderRadius:12, background: theme.green, display:"flex", alignItems:"center", justifyContent:"center" }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 16V6h11v10M14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/></svg>
        </div>
        <div>
          <div style={{ fontSize:18, fontWeight:800, letterSpacing:"-0.01em" }}>BoomLog</div>
          <div style={{ fontSize:11.5, color: theme.sideMut, fontWeight:600 }}>Application Management</div>
        </div>
      </div>
      <div>
        <div style={{ fontSize:34, fontWeight:800, lineHeight:1.15, letterSpacing:"-0.02em", maxWidth:380 }}>Spray records, from the office to the cab.</div>
        <div style={{ fontSize:14, color: theme.sideInk, marginTop:14, lineHeight:1.6, maxWidth:380 }}>Plan tickets, queue them to the cab, and keep every field's application record in one place.</div>
      </div>
      <div style={{ fontSize:11.5, color: theme.sideMut }}>Your records are isolated from other organizations.</div>
    </div>
  );
  const entryRight = { flex:1, display:"flex", alignItems:"center", justifyContent:"center", padding:24 };
  const entryHero = (title, sub) => (
    <div style={{ background: theme.header, color:"#fff", padding:"calc(52px + env(safe-area-inset-top)) 24px 66px", textAlign:"center" }}>
      <div style={{ width:56, height:56, borderRadius:16, background:"rgba(255,255,255,0.12)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:30, margin:"0 auto 12px" }}>🌾</div>
      <div style={{ fontSize:26, fontWeight:800, letterSpacing:"-0.01em" }}>{title}</div>
      {sub && <div style={{ fontSize:13, color: theme.headerSub, marginTop:5, lineHeight:1.5, maxWidth:300, marginInline:"auto" }}>{sub}</div>}
    </div>
  );
  const splash = (
    <div style={{ minHeight:"100vh", background: isMobile ? theme.header : `linear-gradient(180deg, ${theme.side} 0%, ${theme.side2} 100%)`, color:"#fff", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", fontFamily:"'Hanken Grotesk',system-ui,sans-serif" }}>
      <div style={{ width:72, height:72, borderRadius:20, background:"rgba(255,255,255,0.12)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:40, marginBottom:14 }}>🌾</div>
      <div style={{ fontSize:26, fontWeight:800 }}>BoomLog</div>
      <div style={{ marginTop:6, color: theme.headerSub, fontSize:13 }}>Loading…</div>
    </div>
  );

  if (authLoading) return splash;

  // Opened from a reset email: the link signs them in, then they pick a new password here.
  if (session && pwRecovery) return (
    <div style={entryPage}>
      {isMobile ? entryHero("Set new password", session.user?.email) : entryBrand}
      <div style={isMobile ? undefined : entryRight}>
      <div style={entryCard(380)}>
        {!isMobile && (
          <div style={{ marginBottom:20 }}>
            <div style={{ fontWeight:800, fontSize:22, color: theme.ink, letterSpacing:"-0.01em" }}>Set new password</div>
            <div style={{ fontSize:13, color: theme.mut, marginTop:3 }}>{session.user?.email}</div>
          </div>
        )}
        <div style={{ display:"flex", flexDirection:"column", gap: isMobile ? 12 : 10 }}>
          <input type="password" placeholder="New password" autoComplete="new-password" value={newPassword}
            onChange={e=>{ setNewPassword(e.target.value); setAuthError(""); }} style={entryInput} />
          <input type="password" placeholder="Confirm new password" autoComplete="new-password" value={newPassword2}
            onChange={e=>{ setNewPassword2(e.target.value); setAuthError(""); }}
            onKeyDown={e => e.key==="Enter" && !authWorking && newPassword && newPassword2 && handleSetNewPassword()}
            style={entryInput} />
          {authError && (
            <div style={{ fontSize: isMobile ? 13 : 12.5, color: theme.red, lineHeight:1.5 }}>{authError}</div>
          )}
          <button onClick={handleSetNewPassword}
            disabled={authWorking || !newPassword || !newPassword2}
            style={entryBtn(authWorking || !newPassword || !newPassword2)}>
            {authWorking ? "…" : "Save password"}
          </button>
          <button onClick={() => { setPwRecovery(false); setAuthError(""); supabase.auth.signOut(); }}
            style={{ background:"none", border:"none", color: theme.mut, fontSize:13, fontFamily:"inherit", cursor:"pointer", padding:6 }}>
            Cancel and sign out
          </button>
        </div>
      </div>
      </div>
    </div>
  );

  if (!session && authView === "landing") return (
    <Landing theme={theme} isMobile={isMobile}
      onStart={(v) => { setAuthView(v); setAuthError(""); window.scrollTo(0, 0); }} />
  );

  if (!session && authView === "forgot") return (
    <div style={entryPage}>
      {isMobile ? entryHero("Reset password", "We'll email you a link to set a new one.") : entryBrand}
      <div style={isMobile ? undefined : entryRight}>
      <div style={entryCard(380)}>
        {!isMobile && (
          <div style={{ marginBottom:20 }}>
            <div style={{ fontWeight:800, fontSize:22, color: theme.ink, letterSpacing:"-0.01em" }}>Reset password</div>
            <div style={{ fontSize:13, color: theme.mut, marginTop:3 }}>We'll email you a link to set a new one.</div>
          </div>
        )}
        <div style={{ display:"flex", flexDirection:"column", gap: isMobile ? 12 : 10 }}>
          <input type="email" placeholder="Email" autoComplete="email" value={authEmail}
            onChange={e=>{ setAuthEmail(e.target.value); setAuthNotice(""); }}
            onKeyDown={e => e.key==="Enter" && !authWorking && authEmail.trim() && handleForgotPassword()}
            style={entryInput} />
          {authError && (
            <div style={{ fontSize: isMobile ? 13 : 12.5, color: theme.red, lineHeight:1.5 }}>{authError}</div>
          )}
          {authNotice && (
            <div style={{ fontSize: isMobile ? 13 : 12.5, color: theme.onGreen, lineHeight:1.5 }}>{authNotice}</div>
          )}
          <button onClick={handleForgotPassword}
            disabled={authWorking || !authEmail.trim()}
            style={entryBtn(authWorking || !authEmail.trim())}>
            {authWorking ? "…" : authNotice ? "Send again" : "Send reset link"}
          </button>
          <button onClick={() => { setAuthView("login"); setAuthError(""); setAuthNotice(""); }}
            style={{ background:"none", border:"none", color: theme.mut, fontSize:13, fontFamily:"inherit", cursor:"pointer", padding:6 }}>
            ← Back to sign in
          </button>
        </div>
      </div>
      </div>
    </div>
  );

  if (!session) return (
    <div style={entryPage}>
      {isMobile ? entryHero("BoomLog", "Application Management") : entryBrand}
      <div style={isMobile ? undefined : entryRight}>
      <div style={entryCard(380)}>
        {!isMobile && (
          <div style={{ marginBottom:20 }}>
            <div style={{ fontWeight:800, fontSize:22, color: theme.ink, letterSpacing:"-0.01em" }}>{authView === "login" ? "Welcome back" : "Create your account"}</div>
            <div style={{ fontSize:13, color: theme.mut, marginTop:3 }}>{authView === "login" ? "Sign in to your BoomLog office." : "Start keeping application records."}</div>
          </div>
        )}
        <div style={{ display:"flex", background: theme.fill, borderRadius:12, padding:3, gap:2, marginBottom:16 }}>
          {["login","signup"].map(v => (
            <button key={v} onClick={() => { setAuthView(v); setAuthError(""); }}
              style={{
                flex:1, padding:"10px 0", border:"none", borderRadius:9, cursor:"pointer", fontWeight:700, fontSize:14, fontFamily:"inherit",
                background: authView===v ? theme.card : "transparent", color: authView===v ? theme.ink : theme.mut,
                boxShadow: authView===v ? "0 1px 4px rgba(0,0,0,0.15)" : "none",
              }}>
              {v === "login" ? "Sign In" : "Sign Up"}
            </button>
          ))}
        </div>
        <div style={{ display:"flex", flexDirection:"column", gap: isMobile ? 12 : 10 }}>
          <input type="email" placeholder="Email" value={authEmail} onChange={e=>setAuthEmail(e.target.value)}
            style={entryInput} />
          <input type="password" placeholder="Password" value={authPassword} onChange={e=>setAuthPassword(e.target.value)}
            onKeyDown={e => e.key==="Enter" && (authView==="login" ? handleSignIn() : handleSignUp())}
            style={entryInput} />
          {authError && (
            <div style={{ fontSize: isMobile ? 13 : 12.5, color: authError.includes("Check your email") ? (theme.onGreen) : theme.red, lineHeight:1.5 }}>
              {authError}
            </div>
          )}
          <button onClick={authView==="login" ? handleSignIn : handleSignUp}
            disabled={authWorking || !authEmail || !authPassword}
            style={entryBtn(authWorking || !authEmail || !authPassword)}>
            {authWorking ? "…" : authView==="login" ? "Sign In" : "Create Account"}
          </button>
          {authView === "login" && (
            <button onClick={() => { setAuthView("forgot"); setAuthError(""); setAuthNotice(""); }}
              style={{ background:"none", border:"none", color: theme.mut, fontSize:13, fontFamily:"inherit", cursor:"pointer", padding:6 }}>
              Forgot password?
            </button>
          )}
        </div>
        <div style={{ fontSize: isMobile ? 11 : 11.5, color: theme.mut, textAlign:"center", marginTop:14, lineHeight:1.6 }}>
          Your records are isolated from other users.
        </div>
        <button onClick={() => { setAuthView("landing"); setAuthError(""); window.scrollTo(0, 0); }}
          style={{ display:"block", margin:"10px auto 0", background:"none", border:"none", color: theme.onGreen, fontSize:13, fontWeight:700, fontFamily:"inherit", cursor:"pointer", padding:6 }}>
          New to BoomLog? See what it does →
        </button>
      </div>
      </div>
    </div>
  );

  if (showOrgCreate && !currentOrg) return (
    <div style={entryPage}>
      {isMobile ? entryHero("Create your organization", "Name your farm or business. Team members you invite will share the same data.") : entryBrand}
      <div style={isMobile ? undefined : entryRight}>
      <div style={entryCard(400)}>
        {!isMobile && (
          <div style={{ marginBottom:20 }}>
            <div style={{ fontWeight:800, fontSize:22, color: theme.ink, letterSpacing:"-0.01em" }}>Create your organization</div>
            <div style={{ fontSize:13, color: theme.mut, marginTop:4, lineHeight:1.5 }}>
              Name your farm or business. Team members you invite will share the same data.
            </div>
          </div>
        )}
        <div style={{ display:"flex", flexDirection:"column", gap: isMobile ? 12 : 10 }}>
          <input
            type="text"
            placeholder="e.g. Anaqua Farms"
            value={newOrgName}
            onChange={e => setNewOrgName(e.target.value)}
            onKeyDown={e => e.key === "Enter" && !orgWorking && newOrgName.trim() && (async () => {
              setOrgWorking(true);
              const { data: orgId, error } = await supabase.rpc("create_organization", { org_name: newOrgName.trim() });
              if (error) { alert(error.message); setOrgWorking(false); return; }
              setCurrentOrg({ id: orgId, name: newOrgName.trim(), plan: "basic" });
              setUserRole("owner");
              setShowOrgCreate(false);
              setOrgWorking(false);
            })()}
            style={entryInput}
          />
          <button
            onClick={async () => {
              if (!newOrgName.trim() || orgWorking) return;
              setOrgWorking(true);
              const { data: orgId, error } = await supabase.rpc("create_organization", { org_name: newOrgName.trim() });
              if (error) { alert(error.message); setOrgWorking(false); return; }
              setCurrentOrg({ id: orgId, name: newOrgName.trim(), plan: "basic" });
              setUserRole("owner");
              setShowOrgCreate(false);
              setOrgWorking(false);
            }}
            disabled={orgWorking || !newOrgName.trim()}
            style={entryBtn(orgWorking || !newOrgName.trim())}>
            {orgWorking ? "Creating…" : "Create Organization"}
          </button>
          <button onClick={() => supabase.auth.signOut()} style={{ background:"none", border:"none", color: theme.mut, fontSize: isMobile ? 13 : 12, padding: isMobile ? "6px 0" : 0, cursor:"pointer", fontFamily:"inherit" }}>
            Sign out
          </button>
        </div>
      </div>
      </div>
    </div>
  );

  if (dbLoading) return splash;

  // First run: the wizard owns the screen until it's finished or skipped.
  if (wizardOpen) return (
    <SetupWizard
      theme={theme}
      isMobile={isMobile}
      orgName={currentOrg?.name || ""}
      cropOptions={CROPS_LIST}
      initial={{ farmZip: currentOrg?.farm_zip || "", unitSystem: currentOrg?.unit_system || "imperial", crops: orgCrops }}
      onComplete={completeWizard}
      onSkip={() => { setWizardSkipped(true); setWizardOpen(false); setView("log"); }}
    />
  );

  // Members (Account): shared by the desktop table and the mobile list.
  const changeMemberRole = async (m, newRole) => {
    const { error } = await supabase.from("org_memberships").update({ role: newRole }).eq("id", m.id);
    if (error) showToast(error.message);
    else setOrgMembers(prev => prev.map(x => x.id === m.id ? { ...x, role: newRole } : x));
  };
  const removeMember = async (m) => {
    if (!confirm(`Remove ${m.invited_email || "this member"}?`)) return;
    const { error } = await supabase.from("org_memberships").delete().eq("id", m.id);
    if (error) showToast(error.message);
    else setOrgMembers(prev => prev.filter(x => x.id !== m.id));
  };
  // Desktop office sidebar. Equipment and People are the two halves of view "equipMgr" (libTab).
  const navIcon = (d) => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
  );
  // Desktop Tickets table: no. · crop · fields · acres · applicator · date · status · queue
  const deskTicketCols = "48px 112px minmax(0,1fr) 72px minmax(0,150px) 60px 96px 34px";
  const queuedCount = tickets.filter(t => t.team_view && t.queue_status !== "completed").length;
  const deskNav = [
    { key:"log", label:"Tickets", go:() => setView("log"), active: view === "log" || view === "form",
      icon: navIcon(<><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></>) },
    { key:"scouting", label:"Scouting", go:() => setView("scouting"), active: view === "scouting",
      icon: navIcon(<><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5M11 8v6M8 11h6"/></>) },
    { key:"applicator", label: isViewer ? "Applications" : "Cab", go:() => setView("applicator"), active: view === "applicator", badge: queuedCount,
      icon: navIcon(<><path d="M3 16V6h11v10M14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/></>) },
    { key:"fieldMgr", label:"Fields", go:() => setView("fieldMgr"), active: view === "fieldMgr",
      icon: navIcon(<><path d="M3 20h18M5 20V9l7-5 7 5v11"/><path d="M9 20v-5h6v5"/></>) },
    { key:"fieldMap", label:"Map", go:() => setView("fieldMap"), active: view === "fieldMap",
      icon: navIcon(<><path d="M9 4L3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4z"/><path d="M9 4v13.5M15 6.5V20"/></>) },
    { key:"chemMgr", label:"Chemicals", go:() => setView("chemMgr"), active: view === "chemMgr",
      icon: navIcon(<><path d="M9 3h6M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3"/><path d="M7 14h10"/></>) },
    { key:"equip", label:"Equipment", go:() => { setView("equipMgr"); setLibTab("equip"); }, active: view === "equipMgr" && libTab !== "people",
      icon: navIcon(<><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 00.3 1.8M4.6 9a1.6 1.6 0 00-.3-1.8"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></>) },
    { key:"people", label:"People", go:() => { setView("equipMgr"); setLibTab("people"); }, active: view === "equipMgr" && libTab === "people",
      icon: navIcon(<><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5 6-5s6 1.7 6 5"/><path d="M16 5.5a3 3 0 010 5.4M18 20c0-2.6-1-4.2-2.5-5"/></>) },
  ].filter(n => !isViewer || n.key === "applicator");
  const userEmail = session?.user?.email || "";
  const userName = userEmail.split("@")[0] || "Account";
  const userInitials = userName.slice(0, 2).toUpperCase();
  const roleLabel = userRole === "owner" ? "Owner" : userRole === "member" ? "Member" : userRole === "applicator" ? "Applicator" : "Viewer";
  const nextTicketNo = String(Math.max(0, ...tickets.map(t => t.ticketNumber || 0)) + 1).padStart(3, "0");
  const openTicketFromMap = (t) => {
    setExpandedTicket(t.id);
    setView("log");
    setTimeout(() => document.getElementById(`ticket-${t.id}`)?.scrollIntoView({ block:"start", behavior:"smooth" }), 80);
  };
  const openTicketById = (id) => {
    const t = tickets.find(x => x.id === id);
    if (t) openTicketFromMap(t); else showToast("That ticket isn't in your ticket list.");
  };
  // Scouting "Make ticket": only the fields, the crop (when they all share one) and the
  // target pests. No chemical, rate, EPA # or REI — products are picked as usual.
  const makeTicketFromScouting = (obs) => {
    const fieldIds = [...new Set(obs.map(o => o.field_id))];
    const selectedFields = fieldIds.map(id => fieldLibrary.find(f => f.id === id)).filter(Boolean);
    const crops = [...new Set(selectedFields.map(f => f.crop).filter(Boolean))];
    const pests = [];
    for (const o of obs) if (!pests.some(p => p.toLowerCase() === o.pest.trim().toLowerCase())) pests.push(o.pest.trim());
    // Photos from the scouting come along, so the cab sees what was found.
    const attachments = obs.flatMap(o => attachmentList(o.attachments));
    setForm({ ...blank(), selectedFields, crop: crops.length === 1 ? crops[0] : "", targetPest: pests, attachments });
    setEditingId(null);
    setView("form");
  };
  const newTicket = () => { setForm(blank()); setEditingId(null); setPendingSplits([]); setView("form"); };
  const deleteEditingTicket = async () => {
    if (!window.confirm("Delete this ticket? This cannot be undone.")) return;
    const { error } = await supabase.from("tickets").delete().eq("id", editingId);
    if (error) { showToast("Failed to delete ticket: " + error.message); return; }
    setTickets(t => t.filter(x => x.id !== editingId));
    setForm(blank()); setEditingId(null); setManualTank(false);
    setView("log");
  };
  const cancelForm = () => { setForm(blank()); setEditingId(null); setPendingSplits([]); setManualTank(false); setManualGpa(false); setAcresOverride(""); setShowAcresInput(false); setView("log"); };
  const deskPage = scoutMode ? ["Log Scouting", "Field observation · pest and pressure"]
    : view === "form" ? [editingId ? "Edit Ticket" : "New Ticket",
        editingId ? `Editing · No. ${String(tickets.find(t => t.id === editingId)?.ticketNumber || "").padStart(3, "0")}` : `Draft · No. ${nextTicketNo}`]
    : view === "log" ? ["Tickets", `${currentOrg?.name || "Your farm"} · ${tickets.length} record${tickets.length !== 1 ? "s" : ""}`]
    : view === "scouting" ? ["Scouting", "Open problems by field — crossed off when the field is sprayed for them"]
    : view === "applicator" ? [isViewer ? "Applications" : "Cab", `${queuedCount} queued · live application queue`]
    : view === "fieldMgr" ? ["Fields", "Field library, boundaries & imports"]
    : view === "fieldMap" ? ["Map", "Tap a field to see every ticket that included it"]
    : view === "chemMgr" ? ["Chemicals", "Chemical library & target pests"]
    : view === "equipMgr" ? (libTab === "people" ? ["People", "Licensed applicators & operators"] : ["Equipment", "Sprayers & application rates"])
    : view === "team" ? ["Account", "Profile, members & organization"]
    : ["BoomLog", ""];

  return (
    <div style={{ minHeight:"100vh", background: theme.canvas, color: theme.ink, fontFamily:"'Hanken Grotesk',system-ui,sans-serif", paddingBottom: isMobile ? 78 : 0, paddingLeft: isMobile ? 0 : sideW, overflowX: isMobile ? "hidden" : undefined }}>

      {toast && (
        <div style={{
          position:"fixed", bottom:24, left: isMobile ? "50%" : `calc(50% + ${sideW / 2}px)`, transform:"translateX(-50%)", zIndex:9999,
          background: toast.type === "error" ? theme.red : theme.header,
          color:"#fff", borderRadius:12, padding:"12px 20px", fontSize:14, fontWeight:700,
          boxShadow:"0 4px 20px rgba(0,0,0,0.25)", display:"flex", alignItems:"center", gap:10,
          maxWidth:"90vw"
        }}>
          <span>{toast.type === "error" ? "⚠" : "✓"} {toast.message}</span>
          <button onClick={() => setToast(null)} style={{ background:"none", border:"none", color:"#fff", cursor:"pointer", fontSize:18, lineHeight:1, padding:0, marginLeft:4 }}>×</button>
        </div>
      )}

      {/* Header */}
      {isMobile ? (
        // Safe-area inset: installed to the home screen, iOS draws under a
        // black-translucent status bar (index.html), so the title would sit under the clock.
        <div ref={headerRef} style={{ position:"fixed", top:0, left:0, right:0, zIndex:100, background: theme.header, padding:"calc(14px + env(safe-area-inset-top)) 18px 16px", color:"#fff", display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap" }}>
          {view === "applicator" && cabDetailOpen ? (
            // Filled by ApplicatorView: back · ticket · sync, and the machine chips.
            <div ref={setCabHeaderEl} style={{ flex:1, minWidth:0 }} />
          ) : (
          <div>
            <div style={{ fontSize:23, fontWeight:800, letterSpacing:"-0.01em" }}>
              {scoutMode ? "Log Scouting"
                : view === "form" ? (editingId ? "Edit Ticket" : "New Ticket")
                : view === "log" ? "Tickets"
                : view === "scouting" ? "Scouting"
                : view === "applicator" ? "Cab"
                : view === "fieldMap" ? "Field Map"
                : ["fieldMgr","equipMgr","chemMgr"].includes(view) ? "Library"
                : view === "team" ? "Account"
                : "BoomLog"}
            </div>
            <div style={{ fontSize:12, color: theme.headerSub, marginTop:1 }}>
              {scoutMode ? "Field observation"
                : view === "form"
                ? (editingId
                    ? `Editing · No. ${String(tickets.find(t=>t.id===editingId)?.ticketNumber || "").padStart(3,"0")}`
                    : `Draft · No. ${String((Math.max(0, ...tickets.map(t=>t.ticketNumber||0)) + 1)).padStart(3,"0")}`)
                : view === "log" ? `${currentOrg?.name || "Your farm"} · ${tickets.length} record${tickets.length!==1?"s":""}`
                : view === "applicator" ? `${tickets.filter(t=>t.team_view && t.queue_status !== "completed").length} queued · tap a ticket to spray`
                : view === "fieldMap" ? "Tap a field to see its spray history"
                : view === "scouting" ? "Open problems by field"
                : null}
            </div>
          </div>
          )}
          {view === "form" ? (
            <button onClick={() => {
                // One tap here used to throw away a half-built ticket with no warning.
                const started = (form.selectedFields || []).length || (form.chemRows || []).length || (form.notes || "").trim();
                if (started && !window.confirm(editingId ? "Discard your changes to this ticket?" : "Discard this ticket? What you've entered will be lost.")) return;
                setForm(blank()); setEditingId(null); setManualTank(false); setManualGpa(false); setAcresOverride(""); setShowAcresInput(false); setView("log");
              }}
              style={{ background:"rgba(255,255,255,0.14)", border:"none", color:"#fff", fontSize:14, fontWeight:700, padding:"11px 16px", borderRadius:11, cursor:"pointer", fontFamily:"inherit" }}>
              Cancel
            </button>
          ) : (
            // Help, plus the advisor entry on pro — the desktop floating bubble
            // would sit on the bottom nav.
            <div style={{ display:"flex", gap:7, flexShrink:0 }}>
              <button onClick={() => setHelpOpen(true)} aria-label="Open help" title="How to use BoomLog"
                style={{ background:"rgba(255,255,255,0.14)", border:"none", color:"#fff", width:40, height:40, borderRadius:12,
                  cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.6 2.6 0 1 1 3.4 2.5c-.6.2-.9.7-.9 1.3v.4"/><path d="M12 17h.01" strokeWidth="2.6"/>
                </svg>
              </button>
              {!isViewer && (
                <button onClick={() => setView("team")} aria-label="Account" title="Account"
                  style={{ background: view === "team" ? "rgba(255,255,255,0.95)" : "rgba(255,255,255,0.14)", border:"none",
                    color: view === "team" ? theme.header : "#fff", width:40, height:40, borderRadius:12,
                    cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>
                  </svg>
                </button>
              )}
              {isPro && !isViewer && (
                <button onClick={() => setChatOpen(true)} aria-label="Open advisor chat" title="Application Sector Advisor"
                  style={{ background:"rgba(255,255,255,0.14)", border:"none", color:"#fff", width:40, height:40, borderRadius:12,
                    cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12z" />
                    <path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01" strokeWidth="2.6" />
                  </svg>
                </button>
              )}
            </div>
          )}
          {/* Tickets | Scouting — phones reach Scouting from the Tickets tab */}
          {!isViewer && ["log","scouting"].includes(view) && (
            <div style={{ display:"flex", gap:6, width:"100%", marginTop:12 }}>
              {[["log","Tickets"],["scouting","Scouting"]].map(([v,l]) => (
                <button key={v} onClick={() => setView(v)} style={{
                  flex:1, padding:"10px 0", border:"none", borderRadius:10, cursor:"pointer",
                  fontSize:13.5, fontWeight:700, fontFamily:"inherit",
                  background: view === v ? "rgba(255,255,255,0.95)" : "rgba(255,255,255,0.14)",
                  color:      view === v ? theme.header           : "#fff",
                }}>{l}</button>
              ))}
            </div>
          )}
          {/* Library sub-nav — lives in the header, right under the "Library" title */}
          {["fieldMgr","equipMgr","chemMgr"].includes(view) && (
            <div style={{ display:"flex", gap:6, width:"100%", marginTop:12 }}>
              {[["chemMgr","Chems","chems"],["fieldMgr","Fields","fields"],["equipMgr","Equip","equip"],["equipMgr","People","people"]].map(([v,l,tab]) => {
                const active = tab === "chems" ? view === "chemMgr"
                  : tab === "fields" ? view === "fieldMgr"
                  : view === "equipMgr" && libTab === tab;
                return (
                  <button key={tab} onClick={() => { setView(v); setLibTab(tab); }} style={{
                    flex:1, padding:"10px 0", border:"none", borderRadius:10, cursor:"pointer",
                    fontSize:13.5, fontWeight:700, fontFamily:"inherit",
                    background: active ? "rgba(255,255,255,0.95)" : "rgba(255,255,255,0.14)",
                    color:      active ? theme.header           : "#fff",
                  }}>{l}</button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
      // Desktop "office" shell: fixed sidebar + sticky topbar (design handoff, BoomLog Office).
      <>
      <aside style={{ position:"fixed", top:0, bottom:0, left:0, width: sideW, zIndex:100, boxSizing:"border-box",
        background:`linear-gradient(180deg, ${theme.side} 0%, ${theme.side2} 100%)`,
        display:"flex", flexDirection:"column", padding: isNarrowDesk ? "20px 10px" : "20px 14px", overflowY:"auto" }}>
        <div style={{ display:"flex", alignItems:"center", gap:11, padding: isNarrowDesk ? "6px 0 22px" : "6px 8px 22px", justifyContent: isNarrowDesk ? "center" : "flex-start" }}>
          <div style={{ width:38, height:38, borderRadius:11, background: theme.green, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 16V6h11v10M14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/></svg>
          </div>
          {!isNarrowDesk && (
            <div style={{ minWidth:0 }}>
              <div style={{ fontSize:16, fontWeight:800, color:"#fff", letterSpacing:"-0.01em" }}>BoomLog</div>
              <div style={{ fontSize:10.5, color: theme.sideMut, fontWeight:600, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>Office{currentOrg?.name ? ` · ${currentOrg.name}` : ""}</div>
            </div>
          )}
        </div>
        {!isNarrowDesk && <div style={{ fontSize:9.5, fontWeight:800, letterSpacing:"0.1em", color: theme.sideMut, padding:"6px 10px 7px" }}>MANAGE</div>}
        <nav style={{ display:"flex", flexDirection:"column", gap:3 }}>
          {deskNav.map(n => (
            <button key={n.key} onClick={n.go} title={isNarrowDesk ? n.label : undefined} aria-label={n.label}
              aria-current={n.active ? "page" : undefined}
              style={{ position:"relative", display:"flex", alignItems:"center", gap:11, width:"100%", padding: isNarrowDesk ? "11px 0" : "10px 11px",
                justifyContent: isNarrowDesk ? "center" : "flex-start", borderRadius:10, border:"none", cursor:"pointer", fontFamily:"inherit",
                fontSize:13.5, fontWeight: n.active ? 700 : 600,
                background: n.active ? "rgba(255,255,255,0.12)" : "transparent",
                color: n.active ? "#fff" : theme.sideInk,
                boxShadow: n.active ? `inset 3px 0 0 ${theme.sideHi}` : "none" }}>
              <span style={{ display:"flex", width:20, justifyContent:"center" }}>{n.icon}</span>
              {!isNarrowDesk && <span style={{ flex:1, textAlign:"left" }}>{n.label}</span>}
              {n.badge > 0 && (
                <span style={isNarrowDesk
                  ? { position:"absolute", top:5, right:10, background:"#cf6a3a", color:"#fff", fontSize:9, fontWeight:800, borderRadius:6, padding:"0 5px", lineHeight:"14px" }
                  : { background:"#cf6a3a", color:"#fff", fontSize:10, fontWeight:800, borderRadius:7, padding:"1px 7px" }}>{n.badge}</span>
              )}
            </button>
          ))}
        </nav>
        {/* Account chip — opens Account (viewers have no Account page, so theirs signs out) */}
        <button onClick={() => isViewer ? supabase.auth.signOut() : setView("team")}
          title={isViewer ? "Sign out" : "Account"} aria-label={isViewer ? "Sign out" : "Account"}
          style={{ marginTop:"auto", display:"flex", alignItems:"center", gap:10, width:"100%", padding: isNarrowDesk ? "11px 0" : "11px 10px",
            justifyContent: isNarrowDesk ? "center" : "flex-start", border:"none", borderTop:"1px solid rgba(255,255,255,0.08)", borderRadius:10,
            background: view === "team" ? "rgba(255,255,255,0.08)" : "transparent", cursor:"pointer", fontFamily:"inherit" }}>
          <div style={{ width:34, height:34, borderRadius:10, background: theme.green, color:"#fff", display:"flex", alignItems:"center", justifyContent:"center", fontSize:13, fontWeight:800, flexShrink:0 }}>{userInitials}</div>
          {!isNarrowDesk && (<>
            <div style={{ flex:1, minWidth:0, textAlign:"left" }}>
              <div style={{ fontSize:13, fontWeight:700, color:"#fff", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{userName}</div>
              <div style={{ fontSize:10.5, color: theme.sideMut, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{roleLabel} · {isViewer ? "Sign out" : (currentOrg?.name || "")}</div>
            </div>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={theme.sideMut} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>
          </>)}
        </button>
      </aside>

      <header style={{ position:"sticky", top:0, zIndex:90, height:68, boxSizing:"border-box", background: theme.card, borderBottom:`1px solid ${theme.line}`,
        display:"flex", alignItems:"center", gap:14, padding:"0 28px" }}>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontSize:19, fontWeight:800, letterSpacing:"-0.01em", color: theme.ink }}>{deskPage[0]}</div>
          {deskPage[1] && <div style={{ fontSize:12, color: theme.mut, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{deskPage[1]}</div>}
        </div>
        <button onClick={() => setHelpOpen(true)} title="How to use BoomLog" aria-label="Open help"
          style={{ display:"flex", alignItems:"center", gap:7, background: theme.fill, color: theme.ink2,
            border:`1px solid ${theme.line}`, borderRadius:11, padding:"10px 14px", fontSize:13.5, fontWeight:700, cursor:"pointer", fontFamily:"inherit", whiteSpace:"nowrap" }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.6 2.6 0 1 1 3.4 2.5c-.6.2-.9.7-.9 1.3v.4"/><path d="M12 17h.01" strokeWidth="2.6"/>
          </svg>
          Help
        </button>
        {isPro && !isViewer && (
          <button onClick={() => setChatOpen(o => !o)} title="Application Sector Advisor" aria-label="Open advisor chat"
            style={{ display:"flex", alignItems:"center", gap:7, background: chatOpen ? theme.tintGreen : theme.fill, color: chatOpen ? theme.onGreen : theme.ink2,
              border:`1px solid ${theme.line}`, borderRadius:11, padding:"10px 14px", fontSize:13.5, fontWeight:700, cursor:"pointer", fontFamily:"inherit", whiteSpace:"nowrap" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12z" />
            </svg>
            Advisor
          </button>
        )}
        {view === "form" ? (
          <button onClick={cancelForm}
            style={{ background: theme.card, color: theme.ink2, border:`1px solid ${theme.line}`, borderRadius:11, padding:"10px 16px", fontSize:13.5, fontWeight:700, cursor:"pointer", fontFamily:"inherit" }}>
            Cancel
          </button>
        ) : !isViewer && ["log","applicator"].includes(view) ? (
          <button onClick={newTicket}
            style={{ display:"flex", alignItems:"center", gap:7, background: theme.green, color:"#fff", border:"none", borderRadius:11, padding:"11px 16px", fontSize:13.5, fontWeight:700, cursor:"pointer", fontFamily:"inherit", whiteSpace:"nowrap" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
            New ticket
          </button>
        ) : null}
      </header>
      </>
      )}

      <div style={{ maxWidth: isMobile ? 880 : 1180, margin:"0 auto", paddingTop: isMobile ? headerH + 12 : 24, paddingLeft: isMobile ? 10 : 28, paddingRight: isMobile ? 10 : 28, paddingBottom: isMobile ? 80 : 48 }}>

        {/* ══ FIELD MAP ══════════════════════════════════════════════════════════ */}
        {view === "fieldMap" && !isViewer && (
          <div style={{ position:"fixed", zIndex:50, left: isMobile ? 0 : sideW, right:0,
            top: isMobile ? headerH : 68,
            bottom: isMobile ? "calc(58px + max(22px, env(safe-area-inset-bottom)))" : 0 }}>
            <FieldHistoryMap fields={fieldLibrary} tickets={tickets} theme={theme} isMobile={isMobile} onOpenTicket={openTicketFromMap} />
          </div>
        )}

        {/* ══ SCOUTING ════════════════════════════════════════════════════════════ */}
        {view === "scouting" && !isViewer && (
          <ScoutingView fields={fieldLibrary} pests={pestLibrary} onAddPest={addPestFromScouting} tickets={tickets} orgId={currentOrg?.id} userId={session.user.id}
            canEdit={userRole !== "viewer"} theme={theme} isMobile={isMobile} styles={{ cardT, inp, sel, labelT, softBtnT, addBtnT }}
            showToast={showToast} onMakeTicket={makeTicketFromScouting} onOpenTicket={openTicketById}
            hazards={driftHazards} onHazardsChange={setDriftHazards} />
        )}

        {/* ══ APPLICATOR VIEW ══════════════════════════════════════════════════════ */}
        {view === "applicator" && !isPro && (
          <div style={{ padding: isMobile ? "14px 14px 0" : "0 0 4px" }}>{proStrip}</div>
        )}
        {view === "applicator" && proLock(
          <ApplicatorView
            tickets={tickets.filter(t => t.team_view).slice().reverse()}
            fieldLibrary={fieldLibrary}
            onSaveFieldSchedule={saveFieldSchedule}
            onReorderFields={reorderTicketFields}
            isOwner={isOwner}
            farmLat={currentOrg?.farm_lat}
            farmLng={currentOrg?.farm_lng}
            onRefresh={refreshTeamTickets}
            onToggleQueue={(id, val) => toggleTeamView(id, !val)}
            driftHazards={driftHazards}
            onPrintTicket={(tk) => printTicket(
              tk,
              chemicals,
              parseFloat(tk.totalAcres) || 0,
              tk.fieldSchedule || buildFieldSchedule(tk.selectedFields || [], tk.timeStart),
              currentOrg?.name,
              isMetric
            )}
            isMobile={isMobile}
            theme={theme}
            // The cab's ticket detail is a fixed map/sheet stage — it needs to
            // know where the header ends and the bottom nav starts.
            headerSlot={cabHeaderEl}
            onDetailChange={setCabDetailOpen}
            topInset={isMobile ? headerH : 0}
            bottomInset={isMobile && !isViewer ? "calc(58px + max(22px, env(safe-area-inset-bottom)))" : "env(safe-area-inset-bottom)"}
          />
        , true)}

        {/* ══ NEW: Ticket / Scouting switch ══════════════════════════════════════ */}
        {view === "form" && !editingId && (
          <div style={{ display:"flex", background: theme.fill, borderRadius:13, padding:4, gap:4, marginBottom: isMobile ? 10 : 16, maxWidth: isMobile ? undefined : 360, border:`1px solid ${theme.line}` }}>
            {[["ticket","Spray ticket"],["scout","Scouting"]].map(([m,l]) => {
              const on = newMode === m;
              return (
                <button key={m} type="button" onClick={() => setNewMode(m)} style={{
                  flex:1, padding: isMobile ? "11px 0" : "9px 0", borderRadius:10, border:"none", cursor:"pointer", fontFamily:"inherit",
                  fontSize:14, fontWeight:800, background: on ? theme.card : "transparent", color: on ? theme.ink : theme.mut,
                  boxShadow: on ? "0 1px 5px rgba(0,0,0,0.18)" : "none",
                }}>{l}</button>
              );
            })}
          </div>
        )}
        {scoutMode && (
          <ScoutingForm inline fields={fieldLibrary} pests={pestLibrary} onAddPest={addPestFromScouting} orgId={currentOrg?.id} theme={theme} isMobile={isMobile}
            styles={{ cardT, inp, sel, labelT, softBtnT, addBtnT }} showToast={showToast} onClose={cancelForm}
            hazards={driftHazards} onHazardsChange={setDriftHazards} />
        )}

        {/* ══ NEW TICKET ══════════════════════════════════════════════════════════ */}
        {view === "form" && !scoutMode && (
          <div>
            <div style={formTwoCol ? { display:"grid", gridTemplateColumns:"minmax(0,1fr) minmax(330px,390px)", gap:20, alignItems:"start" } : undefined}>
            <div>
            <div style={{...cardT, padding: isMobile ? "10px 10px" : "18px 20px"}}>
              <div style={sectionTitleT}>Application Info</div>
              {/* Weather fetch button (phones: in the summary row below) */}
              {!isMobile && (
              <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom: isMobile ? 8 : 12, flexWrap:"wrap" }}>
                <button onClick={fetchWeather} disabled={wxLoading} style={{
                  background: theme.tintBlue, color: theme.blue, border:"none", borderRadius:10,
                  padding: isMobile ? "11px 14px" : "9px 14px", cursor: wxLoading ? "default" : "pointer", opacity: wxLoading ? 0.7 : 1,
                  fontSize:13, fontWeight:700, display:"flex", alignItems:"center", gap:6, fontFamily:"inherit",
                }}>
                  {wxLoading
                    ? <><span style={{ fontSize:13 }}>⏳</span> {isMobile ? "Getting…" : "Getting weather…"}</>
                    : <><span style={{ fontSize:13 }}>📍</span> {isMobile ? "Weather" : "Get current weather"}</>
                  }
                </button>
                {wxError && (
                  <span style={{ fontSize:11.5, color: theme.red, fontWeight:600 }}>⚠ {wxError}</span>
                )}
                {!wxLoading && !wxError && form.windSpeed && (
                  <span style={{ fontSize: isMobile ? 11 : 12, color: theme.onGreen, fontWeight:600 }}>
                    ✓ {fmtWindSpeed(form.windSpeed, isMetric)} {form.windDir}, {fmtTemp(form.airTemp, isMetric)}
                  </span>
                )}
              </div>
              )}
              {(() => {
                const ci = isMobile ? { ...inp, fontSize:16, padding:"8px 10px", minHeight:42 } : { ...inp, minHeight:40 };
                const cs = isMobile ? { ...sel, fontSize:16, padding:"8px 10px", minHeight:42 } : { ...sel, minHeight:40 };
                const cl = isMobile ? { ...labelT, fontSize:9 } : labelT;
                const endTime = form.timeStart && form.selectedFields.length
                  ? fmtTime(buildFieldSchedule(form.selectedFields, form.timeStart, acresPerHour).slice(-1)[0]?.timeEnd)
                  : "—";
                const today = new Date().toISOString().slice(0,10);
                const dayLabel = form.date === today ? "Today"
                  : form.date ? new Date(form.date + "T12:00").toLocaleDateString(undefined, { month:"short", day:"numeric" }) : "No date";
                return (<>
              {isMobile && (
                <div style={{ display:"flex", gap:8, alignItems:"stretch", marginBottom:8 }}>
                  <button onClick={fetchWeather} disabled={wxLoading} aria-label="Get current weather" style={{
                    background: theme.tintBlue, color: theme.blue, border:"none", borderRadius:12, padding:"0 13px",
                    cursor: wxLoading ? "default" : "pointer", opacity: wxLoading ? 0.7 : 1, fontSize:13, fontWeight:700,
                    fontFamily:"inherit", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:2, flexShrink:0 }}>
                    <span style={{ fontSize:16, lineHeight:1 }}>{wxLoading ? "⏳" : "📍"}</span>
                    <span style={{ fontSize:11 }}>{wxLoading ? "Getting…" : "Weather"}</span>
                  </button>
                  <button onClick={() => setWhenOpen(o => !o)} aria-expanded={whenOpen} style={{
                    flex:1, minWidth:0, display:"flex", alignItems:"center", justifyContent:"space-between", gap:8,
                    background: theme.fill, border:"none", borderRadius:12, padding:"10px 12px", cursor:"pointer",
                    fontFamily:"inherit", textAlign:"left" }}>
                    <span style={{ minWidth:0 }}>
                      <span style={{ display:"block", fontSize:14, fontWeight:700, color: theme.ink }}>
                        {dayLabel} · {form.timeStart ? fmtTime(form.timeStart) : "no start"}{endTime !== "—" ? ` → ${endTime}` : ""}
                      </span>
                      <span style={{ display:"block", fontSize:12.5, marginTop:2, fontWeight:600,
                        color: form.windSpeed && form.airTemp ? theme.mut : theme.amber }}>
                        {form.windSpeed ? `${fmtWindSpeed(form.windSpeed, isMetric)} ${form.windDir || ""}` : "Wind not set"}
                        {" · "}{form.airTemp ? fmtTemp(form.airTemp, isMetric) : "temp not set"}
                      </span>
                    </span>
                    <span aria-hidden="true" style={{ color: theme.mut, fontSize:13, fontWeight:700, flexShrink:0 }}>{whenOpen ? "Done" : "Edit"}</span>
                  </button>
                </div>
              )}
              {isMobile && wxError && (
                <div style={{ fontSize:12, color: theme.red, fontWeight:600, marginBottom:8 }}>⚠ {wxError}</div>
              )}
              {/* Mobile: two columns at 16px (iOS zooms the page on inputs under 16px).
                  `order` pairs Wind with Wind Dir and moves the read-only Est. End last. */}
              {(!isMobile || whenOpen) && (
              <div style={{ display:"grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(3, minmax(0,1fr))", gap: isMobile ? 8 : 12, marginBottom: isMobile ? 8 : 12 }}>
                <div style={isMobile ? { order:1, minWidth:0 } : undefined}>
                  <label style={cl}>Date</label>
                  <input type="date" value={form.date} onChange={e => set("date",e.target.value)} style={ci}/>
                </div>
                <div style={isMobile ? { order:2, minWidth:0 } : undefined}>
                  <label style={cl}>Start</label>
                  <input type="time" value={form.timeStart} onChange={e => set("timeStart",e.target.value)} style={ci}/>
                </div>
                <div style={isMobile ? { order:6, minWidth:0 } : undefined}>
                  <label style={cl}>Est. End</label>
                  <div style={{
                    border:"1.5px solid transparent", borderRadius:10, padding: isMobile ? "8px 10px" : "8px 11px", boxSizing:"border-box",
                    background: theme.tintGreen, display:"flex", alignItems:"center", minHeight: isMobile ? 42 : 40,
                  }}>
                    <span style={{ fontSize: isMobile ? 16 : 14, fontWeight:700, color: theme.onGreen, fontFamily:"'Space Grotesk',monospace" }}>{endTime}</span>
                  </div>
                </div>
                <div style={isMobile ? { order:3, minWidth:0 } : undefined}>
                  <label style={cl}>Wind ({windSpeedLabel(isMetric)})</label>
                  <input type="number" value={form.windSpeed} onChange={e => set("windSpeed",e.target.value)} style={ci} placeholder="8" min="0"/>
                </div>
                <div style={isMobile ? { order:4, minWidth:0 } : undefined}>
                  <label style={cl}>Wind Dir</label>
                  <select value={form.windDir} onChange={e => set("windDir",e.target.value)} style={cs}>
                    <option value="">—</option>
                    {WIND_DIRS.map(d => <option key={d}>{d}</option>)}
                  </select>
                </div>
                <div style={isMobile ? { order:5, minWidth:0 } : undefined}>
                  <label style={cl}>Air Temp ({tempLabel(isMetric)})</label>
                  <input type="number" value={form.airTemp} onChange={e => set("airTemp",e.target.value)} style={ci} placeholder="85" min="0"/>
                </div>
              </div>
              )}
              {/* Equipment / Applicator — mobile: equipment full width, the two applicators below */}
              <div style={{ display:"grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(3, minmax(0,1fr))", gap: isMobile ? 8 : 12, marginBottom: isMobile ? 14 : 4 }}>
                <div style={isMobile ? { gridColumn:"1 / -1" } : undefined}>
                  <label style={cl}>Equipment</label>
                  <select value={form.equipmentType} onChange={e => set("equipmentType",e.target.value)} style={cs}>
                    <option value="">— select —</option>
                    {equipment.map(eq => <option key={eq.id} value={eq.name}>{eq.name}</option>)}
                    <option value="__other__">Other…</option>
                  </select>
                  {form.equipmentType === "__other__" && (
                    <input value={form.equipmentTypeCustom||""} onChange={e => set("equipmentTypeCustom",e.target.value)}
                      style={{...ci, marginTop:5}} placeholder="Enter name"/>
                  )}
                </div>
                <div style={isMobile ? { minWidth:0 } : undefined}>
                  <label style={cl}>Licensed Applicator</label>
                  <select value={form.licensedApplicant} onChange={e => {
                    set("licensedApplicant", e.target.value);
                  }} style={cs}>
                    <option value="">— select —</option>
                    {licensed.map(op => <option key={op.id} value={op.name}>{op.name}</option>)}
                  </select>
                </div>
                <div style={isMobile ? { minWidth:0 } : undefined}>
                  <label style={cl}>Non-Licensed</label>
                  <select value={form.nonLicensedApplicant} onChange={e => set("nonLicensedApplicant", e.target.value)} style={cs}>
                    <option value="">— optional —</option>
                    {nonLicensed.map(p => <option key={p.id} value={p.name}>{p.name}</option>)}
                  </select>
                </div>
              </div>
              </>); })()}
            </div>

            {/* Target Pest / Weed / Disease — its own card */}
            <div style={{...cardT, padding: isMobile ? "10px 10px" : "18px 20px"}}>
              <div style={isMobile ? { fontSize:14, fontWeight:800, color:theme.ink, marginBottom:2 } : sectionTitleT}>Target Pest / Weed / Disease</div>
              <div style={{ fontSize:11.5, color:theme.mut, marginBottom:11, marginTop: isMobile ? 0 : -8 }}>Recent — {isMobile ? "tap" : "click"} to toggle</div>
              <div style={{ marginBottom:0 }}>
                {(() => {
                  // Last 6 unique pests used across ticket history
                  const seen = new Set();
                  const recent = [];
                  for (const t of tickets) {
                    for (const p of (Array.isArray(t.targetPest) ? t.targetPest : [])) {
                      if (!seen.has(p)) { seen.add(p); recent.push(p); }
                      if (recent.length >= 6) break;
                    }
                    if (recent.length >= 6) break;
                  }
                  const chips = recent.length ? recent : pestLibrary.slice(0, 6).map(p => p.name);
                  return chips.length > 0 && (
                    <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginTop:4 }}>
                      {chips.map(opt => {
                        const on = (form.targetPest||[]).includes(opt);
                        return (
                          <button key={opt} type="button"
                            onClick={() => {
                              const cur = form.targetPest || [];
                              set("targetPest", on ? cur.filter(x=>x!==opt) : [...cur, opt]);
                              setAiSuggestions([]);
                            }}
                            style={{
                              padding: isMobile ? "9px 14px" : "5px 11px", border:"1.5px solid", borderRadius:20,
                              cursor:"pointer", fontSize: isMobile ? 13 : 12, fontWeight:700, fontFamily:"inherit",
                              transition:"all 0.12s",
                              ...pillBtn(on),
                            }}
                          >{opt}</button>
                        );
                      })}
                    </div>
                  );
                })()}
                <div style={{ display:"flex", gap:6, marginTop:6, alignItems:"center" }}>
                  <input
                    list="pest-suggestions"
                    value={pestInput}
                    onChange={e => setPestInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === "Enter" && pestInput.trim()) {
                        e.preventDefault();
                        const name = pestInput.trim();
                        const cur = form.targetPest || [];
                        if (!cur.includes(name)) { set("targetPest", [...cur, name]); setAiSuggestions([]); }
                        addPest(name);
                        setPestInput("");
                      }
                    }}
                    placeholder="Add pest / weed / disease…"
                    style={{ ...inp, flex:1, fontSize: isMobile ? 16 : 14 }}
                  />
                  <datalist id="pest-suggestions">
                    {pestLibrary.filter(p => !(form.targetPest||[]).includes(p.name)).map(p => (
                      <option key={p.id} value={p.name}/>
                    ))}
                  </datalist>
                  <button type="button"
                    onClick={() => {
                      const name = pestInput.trim();
                      if (!name) return;
                      const cur = form.targetPest || [];
                      if (!cur.includes(name)) { set("targetPest", [...cur, name]); setAiSuggestions([]); }
                      addPest(name);
                      setPestInput("");
                    }}
                    style={isMobile ? addBtnT() : { ...addBtnT(), minHeight:40 }}
                  >+ Add</button>
                </div>
                {!isMobile && (form.targetPest||[]).length > 0 && (
                  <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginTop:10 }}>
                    {(form.targetPest||[]).map(p => (
                      <span key={p} style={{ display:"inline-flex", alignItems:"center", gap:5, background: theme.green, color:"#fff", borderRadius:20, padding:"4px 11px", fontSize:12, fontWeight:700 }}>
                        {p}
                        <button type="button" onClick={() => { set("targetPest", (form.targetPest||[]).filter(x=>x!==p)); setAiSuggestions([]); }}
                          aria-label={`Remove ${p}`}
                          style={{ background:"none", border:"none", color:"rgba(255,255,255,0.75)", cursor:"pointer", fontSize:14, lineHeight:1, padding:0 }}>×</button>
                      </span>
                    ))}
                  </div>
                )}
                {!isMobile && (form.targetPest||[]).length > 0 && isPro && (
                  <div style={{ marginTop:12 }}>
                    <button
                      disabled={aiSuggestLoading}
                      onClick={async () => {
                        setAiSuggestLoading(true);
                        setAiSuggestions([]);
                        try {
                          const res = await callAI("suggest-chems", {
                            crop: form.crop || "unspecified",
                            pest: form.targetPest.join(", "),
                            month: new Date().toLocaleString("default", { month: "long" }),
                            equipment: form.equipmentType || "",
                            chemLib: chemicals.map(c => ({ id: c.id, ...chemForAI(c) })),
                          });
                          setAiSuggestions(res.suggestions || []);
                        } catch (e) {
                          showToast("Suggestion failed: " + e.message);
                        } finally {
                          setAiSuggestLoading(false);
                        }
                      }}
                      style={{
                        background: aiSuggestLoading ? theme.fill : theme.tintGreen,
                        color: aiSuggestLoading ? theme.mut : theme.onGreen, border:"none", borderRadius:10,
                        padding: isMobile ? "11px 14px" : "8px 14px", cursor: aiSuggestLoading ? "default" : "pointer",
                        fontSize: isMobile ? 13 : 12.5, fontWeight:700, fontFamily:"inherit",
                      }}
                    >{aiSuggestLoading ? "Suggesting…" : "✦ Suggest chemicals"}</button>
                    {aiSuggestions.length > 0 && (
                      <div style={{ marginTop:8, display:"flex", flexWrap:"wrap", gap:6 }}>
                        {aiSuggestions.map(s => {
                          const chem = chemicals.find(c => c.id === s.chemId);
                          if (!chem) return null;
                          const alreadyAdded = form.chemRows.some(r => r.chemId === chem.id);
                          return (
                            <button key={s.chemId}
                              disabled={alreadyAdded}
                              onClick={() => { if (!alreadyAdded) addChemRow(chem.id); }}
                              title={s.reason}
                              style={{
                                padding:"5px 11px", borderRadius:9, border:`1.5px solid ${alreadyAdded ? "transparent" : theme.green}`,
                                background: alreadyAdded ? theme.fill : theme.card,
                                color: alreadyAdded ? theme.mut : theme.onGreen,
                                fontSize:12, fontWeight:700,
                                cursor: alreadyAdded ? "default" : "pointer",
                                fontFamily:"inherit",
                              }}
                            >{alreadyAdded ? "✓ " : "+ "}{chem.name}</button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Fields — its own card */}
            <div style={{...cardT, padding: isMobile ? "10px 10px" : "18px 20px"}}>
              <div style={{ marginBottom:14 }}>
                {/* Label row with toggle */}
                {isMobile && (
                  <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:11 }}>
                    <div style={{ fontSize:14, fontWeight:800, color:theme.ink }}>Fields</div>
                    <div style={{ fontSize:12, color:theme.mut }}>
                      <span style={{ fontWeight:700, color:theme.onGreen, fontFamily:"'Space Grotesk',monospace" }}>{form.selectedFields.length}</span> ·{" "}
                      <span style={{ fontWeight:700, color:theme.onGreen, fontFamily:"'Space Grotesk',monospace" }}>{isMetric ? `${(parseFloat(totalAcresDisplay||0)*AC_TO_HA).toFixed(2)} ha` : `${totalAcresDisplay} ac`}</span>
                    </div>
                  </div>
                )}
                <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom: isMobile ? 4 : 12 }}>
                  <div style={{ display: isMobile ? "none" : "flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
                    <span style={{ ...sectionTitleT, marginBottom:0 }}>Fields</span>
                    {form.selectedFields.length > 0 && (
                      <span style={{ color: theme.mut, fontSize:12.5 }}>
                        <span style={{ fontWeight:700, color: theme.onGreen, fontFamily:"'Space Grotesk',monospace" }}>{form.selectedFields.length}</span> selected ·{" "}
                        <span style={{ fontWeight:700, color: theme.onGreen, fontFamily:"'Space Grotesk',monospace" }}>{isMetric ? `${(parseFloat(totalAcresDisplay||0)*AC_TO_HA).toFixed(2)} ha` : `${totalAcresDisplay} ac`}</span>
                      </span>
                    )}
                  </div>
                  <div style={{ display:"flex", gap: isMobile ? 6 : 2, alignItems:"center" }}>
                    <div style={{ display:"flex", background: theme.fill, borderRadius:10, padding:3, gap:2 }}>
                    {["List","Map"].map(mode => {
                      const on = fieldMapView ? mode==="Map" : mode==="List";
                      return (
                      <button key={mode}
                        onClick={() => { setFieldMapView(mode === "Map"); setFieldReorderMode(false); }}
                        style={{
                          padding:"5px 13px", fontSize:12.5, fontWeight:700, cursor:"pointer", border:"none", borderRadius:8, fontFamily:"inherit",
                          background: on ? theme.card : "transparent", color: on ? theme.ink : theme.mut,
                          boxShadow: on ? "0 1px 4px rgba(0,0,0,0.15)" : "none",
                        }}
                      >{mode}</button>
                      );
                    })}
                    </div>
                    {!fieldMapView && form.selectedFields.length > 1 && (
                      <button
                        onClick={() => setFieldReorderMode(m => !m)}
                        title="Reorder fields"
                        style={{
                          padding:"6px 10px", fontSize:13, fontWeight:700, cursor:"pointer", border:"none", borderRadius:9,
                          background: fieldReorderMode ? theme.tintGreen : theme.fill, color: fieldReorderMode ? theme.onGreen : theme.ink2,
                        }}
                      >⇅</button>
                    )}
                  </div>
                </div>

                <FieldFilter
                  value={fieldFilters}
                  onChange={setFieldFilters}
                  fields={fieldLibrary}
                  tickets={historyTickets}
                  matchCount={filterLeft}
                  onShow={() => { if (!fieldMapView) setShowDrop(true); }}
                  theme={theme}
                  isMobile={isMobile}
                />

                {form.selectedFields.length > 0 && (
                  <div style={{ fontSize:12.5, color: theme.mut, marginBottom:8 }}>
                    Crop / site: <span style={{ fontWeight:700, color: form.crop ? theme.onGreen : theme.amber }}>{form.crop || "not set — give these fields a crop in Library"}</span>
                  </div>
                )}

                {/* Drift risks beside the chosen fields. Fields the ticket's wind blows toward a risk from
                    are held, grouped by a wind they share, and can be split off to their own tickets. */}
                {(() => {
                  const mix = (form.chemRows || []).filter(r => r.chemId).map(r => chemicals.find(c => c.id === r.chemId)).filter(Boolean);
                  const waiting = (form.waitWinds || []).length > 0;
                  const rows = form.selectedFields
                    .map(sf => ({ f: sf, hz: driftHazards.filter(h => h.field_id === sf.id) }))
                    .filter(r => r.hz.length);
                  if (!rows.length && !waiting && !pendingSplits.length) return null;
                  const { ok, hold } = splitByWind(form.selectedFields, driftHazards, form.windDir, mix);
                  const groups = groupByWind(hold);
                  const acres = (fs) => fs.reduce((sum, f) => sum + (parseFloat(f.acres) || 0), 0).toFixed(0);
                  const canSplit = hold.length > 0 && !waiting && (ok.length > 0 || groups.length > 1);
                  const split = () => {
                    const toTicket = (g) => ({ fields: g.items.map(x => x.field), winds: g.winds });
                    if (ok.length) {
                      setForm(f => ({ ...f, selectedFields: ok, waitWinds: [] }));
                      setPendingSplits(groups.map(toTicket));
                    } else {
                      setForm(f => ({ ...f, selectedFields: toTicket(groups[0]).fields, waitWinds: groups[0].winds }));
                      setPendingSplits(groups.slice(1).map(toTicket));
                    }
                    setAcresOverride(""); setShowAcresInput(false);
                  };
                  return (
                    <div style={{ display:"flex", flexDirection:"column", gap:7, marginBottom:10, fontSize:12.5, color: theme.ink }}>
                      {waiting && (
                        <div style={{ background: theme.tintAmber, border:`1px solid ${theme.amber}`, borderRadius:11, padding:"9px 11px", display:"flex", alignItems:"center", gap:8 }}>
                          <span style={{ flex:1, fontWeight:800, color: theme.amber }}>⏸ Split for drift · waiting for a {windList(form.waitWinds)} wind</span>
                          <button type="button" onClick={() => set("waitWinds", [])} title="Clear: no longer waiting"
                            style={{ background:"none", border:"none", color: theme.mut, fontSize:18, lineHeight:1, cursor:"pointer", padding:2 }}>×</button>
                        </div>
                      )}
                      {rows.length > 0 && hold.length === 0 && (
                        <div style={{ background: theme.tintAmber, border:`1px solid ${theme.amber}`, borderRadius:11, padding:"9px 11px" }}>
                          <div style={{ fontWeight:800, color: theme.amber, marginBottom:4 }}>Drift risks next to these fields · all OK in a {form.windDir} wind</div>
                          {rows.map(({ f, hz }) => (
                            <div key={f.id} style={{ marginTop:2, color: theme.ink2 }}>{f.name}: {hz.map(h => hazardLine(h, mix)).join(", ")} · no {avoidWinds(hz).join("/")} wind</div>
                          ))}
                        </div>
                      )}
                      {hold.length > 0 && (<>
                        {ok.length > 0 && (
                          <div style={{ background: theme.tintGreen, border:`1px solid ${theme.green}`, borderRadius:11, padding:"9px 11px" }}>
                            <div style={{ fontWeight:800, color: theme.onGreen }}>✓ OK with a {form.windDir} wind · {ok.length} field{ok.length > 1 ? "s" : ""}, {acres(ok)} ac</div>
                            <div style={{ color: theme.ink2, marginTop:2 }}>{ok.map(f => f.name).join(", ")}</div>
                          </div>
                        )}
                        <div style={{ background: theme.tintRed, border:`1px solid ${theme.red}`, borderRadius:11, padding:"9px 11px" }}>
                          <div style={{ fontWeight:800, color: theme.red }}>✋ {form.windDir} wind blows toward a drift risk · {hold.length} field{hold.length > 1 ? "s" : ""}, {acres(hold.map(h => h.field))} ac</div>
                          {groups.map((g, gi) => (
                            <div key={gi} style={{ marginTop:6 }}>
                              {groups.length > 1 || ok.length > 0 ? (
                                <div style={{ fontWeight:800 }}>{g.winds.length ? `Spray on a ${windList(g.winds)} wind` : "No wind works with this mix"}</div>
                              ) : null}
                              {g.items.map(({ field, risk, good }) => (
                                <div key={field.id} style={{ color: theme.ink2, marginTop:1 }}>
                                  <b style={{ color: theme.ink }}>{field.name}</b> · {risk.map(h => hazardLine(h, mix)).join(", ")} · OK on {windList(good) || "no wind"}
                                </div>
                              ))}
                            </div>
                          ))}
                        </div>
                        {canSplit && (
                          <button type="button" onClick={split}
                            style={{ padding:"11px 14px", borderRadius:11, border:"none", background: theme.header || theme.green, color:"#fff", fontWeight:800, fontSize:13.5, cursor:"pointer", fontFamily:"inherit" }}>
                            Move held fields to {groups.length + (ok.length ? 0 : -1) > 1 ? `${groups.length + (ok.length ? 0 : -1)} new tickets` : "a new ticket"}
                          </button>
                        )}
                      </>)}
                      {pendingSplits.length > 0 && (
                        <div style={{ background: theme.tintBlue, color: theme.blue, borderRadius:11, padding:"9px 11px", fontWeight:700 }}>
                          After you save, {pendingSplits.length === 1 ? "a ticket" : `${pendingSplits.length} tickets`} for the held fields will open with the same mix
                          ({pendingSplits.map(p => `${p.fields.length} field${p.fields.length > 1 ? "s" : ""}, ${windList(p.winds) || "no"} wind`).join("; ")}).
                          <button type="button" onClick={() => {
                              setForm(f => ({ ...f, selectedFields: [...f.selectedFields, ...pendingSplits.flatMap(p => p.fields)], waitWinds: [] }));
                              setPendingSplits([]);
                            }}
                            style={{ marginLeft:6, background:"none", border:"none", color: theme.blue, textDecoration:"underline", fontWeight:800, cursor:"pointer", fontFamily:"inherit", fontSize:12.5, padding:0 }}>Undo split</button>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* In list mode, chips go above the input; in map mode they go below the map so the map doesn't jump */}
                {!fieldMapView && form.selectedFields.length > 0 && !fieldReorderMode && (
                  <div style={{ display:"flex", flexWrap:"wrap", gap:2, marginBottom:6 }}>
                    {form.selectedFields.map(f => (
                      <FieldTag
                        key={f.id}
                        field={f}
                        isMobile={isMobile}
                        theme={theme}
                        onRemove={() => removeField(f.id)}
                        onAcresChange={(newAcres) => {
                          set("selectedFields", form.selectedFields.map(sf =>
                            sf.id === f.id
                              ? { ...sf, acres: newAcres, _origAcres: sf._origAcres ?? sf.acres }
                              : sf
                          ));
                        }}
                      />
                    ))}
                  </div>
                )}

                {/* Field reorder panel */}
                {!fieldMapView && fieldReorderMode && form.selectedFields.length > 0 && (
                  <div style={{ border:`1px solid ${theme.line}`, borderRadius:12, overflow:"hidden", marginBottom:8 }}>
                    <div style={{ padding:"8px 12px", background: theme.fill, fontSize:10.5, fontWeight:800, letterSpacing:"0.05em", color: theme.mut, display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                      <span>FIELD ORDER — TAP ↑↓ TO REPRIORITIZE</span>
                      <button onClick={() => setFieldReorderMode(false)} style={{ ...softBtnT, background: theme.card, padding:"4px 10px", fontSize:12 }}>Done</button>
                    </div>
                    {form.selectedFields.map((f, i) => (
                      <div key={f.id} style={{ display:"flex", alignItems:"center", gap:8, padding:"7px 12px", borderBottom:`1px solid ${theme.divider}`, background: theme.card }}>
                        <span style={{ width:22, height:22, borderRadius:7, background: theme.tintGreen, color: theme.onGreen, display:"flex", alignItems:"center", justifyContent:"center", fontSize:11, fontWeight:800, flexShrink:0, fontFamily:"'Space Grotesk',monospace" }}>{i+1}</span>
                        <span style={{ flex:1, fontSize:13, fontWeight:600, color: theme.ink }}>{f.name}</span>
                        <span style={{ fontSize:11.5, color: theme.mut, fontFamily:"'Space Grotesk',monospace" }}>{fmtAcresShort(f.acres, isMetric)}</span>
                        <div style={{ display:"flex", gap:4 }}>
                          <button onClick={() => moveField(i, -1)} disabled={i===0} aria-label="Move up" style={{ background: theme.fill, border:"none", borderRadius:7, width:28, height:28, cursor:i===0?"default":"pointer", color:i===0?theme.dash:theme.ink2, fontSize:13, display:"flex", alignItems:"center", justifyContent:"center", padding:0 }}>↑</button>
                          <button onClick={() => moveField(i,  1)} disabled={i===form.selectedFields.length-1} aria-label="Move down" style={{ background: theme.fill, border:"none", borderRadius:7, width:28, height:28, cursor:i===form.selectedFields.length-1?"default":"pointer", color:i===form.selectedFields.length-1?theme.dash:theme.ink2, fontSize:13, display:"flex", alignItems:"center", justifyContent:"center", padding:0 }}>↓</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {fieldMapView ? (
                  <>
                    <FieldMapPicker
                      fields={fieldLibrary}
                      selectedFields={form.selectedFields}
                      onAdd={addField}
                      onRemove={removeField}
                      cropFilter={form.crop.includes(",") ? "" : form.crop}
                      filterIds={filterMatchIds}
                      offSeasonCrops={offSeasonCrops}
                    />
                    {form.selectedFields.length > 0 && (
                      <div style={{ display:"flex", flexWrap:"wrap", gap:2, marginTop:6 }}>
                        {form.selectedFields.map(f => (
                          <FieldTag
                            key={f.id}
                            field={f}
                            isMobile={isMobile}
                            theme={theme}
                            onRemove={() => removeField(f.id)}
                            onAcresChange={(newAcres) => {
                              set("selectedFields", form.selectedFields.map(sf =>
                                sf.id === f.id
                                  ? { ...sf, acres: newAcres, _origAcres: sf._origAcres ?? sf.acres }
                                  : sf
                              ));
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div style={{ position:"relative" }}>
                    <div style={{
                      border: `1.5px solid ${theme.inputLine}`, borderRadius:10, padding:"5px 8px",
                      background: theme.input, display:"flex", flexWrap:"wrap", alignItems:"center", gap:2, minHeight:40,
                      cursor:"text"
                    }} onClick={() => setShowDrop(true)}>
                      <input
                        value={fieldSearch}
                        onChange={e => { setFieldSearch(e.target.value); setShowDrop(true); }}
                        onFocus={() => setShowDrop(true)}
                        placeholder={fieldFilterOn ? "Search filtered fields…" : form.selectedFields.length ? "Add more fields…" : "Search or select fields…"}
                        style={{ border:"none", background:"transparent", outline:"none", fontSize: isMobile ? 16 : 14, flex:1, minWidth:140, WebkitAppearance:"none", color: theme.ink, fontFamily:"inherit" }}
                      />
                    </div>
                    {showDrop && (
                      <>
                      <div style={{ position:"fixed", inset:0, zIndex:98 }} onClick={() => setShowDrop(false)} />
                      <div style={{
                        position:"absolute", top:"100%", left:0, right:0, zIndex:99,
                        background: theme.card, border:`1px solid ${theme.line}`, borderRadius:12,
                        boxShadow:"0 10px 28px -8px rgba(0,0,0,0.25)", maxHeight: isMobile ? 260 : 300, overflowY:"auto", marginTop:4
                      }}>
                        {addAllFields.length > 1 && (
                          <div onClick={() => { addFields(addAllFields); setShowDrop(false); }}
                            style={{ padding: isMobile ? "12px 13px" : "9px 13px", cursor:"pointer", fontSize: isMobile ? 14 : 13.5, fontWeight:700, color: theme.onGreen, background: theme.tintGreen, borderBottom:`1px solid ${theme.divider}` }}
                          >+ Add all {addAllFields.length} {addAllLabel} fields</div>
                        )}
                        {filteredFields.length === 0 ? (
                          <div style={{ padding:"10px 12px", fontSize:13, color: theme.mut }}>
                            {fieldSearch || fieldFilterOn ? "No matching fields" : "All fields selected or library empty"}
                          </div>
                        ) : filteredFields.map(f => (
                          <div key={f.id} onClick={() => addField(f)}
                            style={{ padding: isMobile ? "12px 13px" : "9px 13px", cursor:"pointer", fontSize: isMobile ? 14 : 13.5, color: theme.ink, borderBottom: `1px solid ${theme.divider}`, display:"flex", justifyContent:"space-between", alignItems:"center" }}
                            onMouseEnter={e => e.currentTarget.style.background = theme.fill}
                            onMouseLeave={e => e.currentTarget.style.background="transparent"}
                          >
                            <span>{f.name}{f.crop && <span style={{ color: fieldMatchesSite(f, form.crop) ? theme.onGreen : theme.mut, fontSize:12, fontWeight: fieldMatchesSite(f, form.crop) ? 700 : 400, marginLeft:6 }}>{f.crop}{isOffSeason(f.crop) ? ` · ${SEASON_LABEL[cropSeasons[f.crop]] || "off season"}` : ""}</span>}{lastSprayed && <span style={{ color: theme.mut, fontSize:12, marginLeft:6 }}>· {sprayedDaysAgo(lastSprayed, f.id) == null ? "never sprayed" : `sprayed ${sprayedDaysAgo(lastSprayed, f.id)}d ago`}</span>}{lastProduct?.[f.id] && <span style={{ color: theme.amber, fontSize:12, fontWeight:700, marginLeft:6 }}>· {lastProduct[f.id].names.join(", ")} {daysAgo(lastProduct[f.id].date)}d ago</span>}</span>
                            <span style={{ color: theme.onGreen, fontWeight:700, fontSize:12, fontFamily:"'Space Grotesk',monospace" }}>{fmtAcresShort(f.acres, isMetric)}</span>
                          </div>
                        ))}
                      </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Live field schedule preview */}
              {form.selectedFields.length > 0 && form.timeStart && (
                <div style={{ marginBottom: isMobile ? 14 : 0, background: theme.tintGreen, borderRadius:10, padding:"9px 12px", display:"flex", alignItems:"center", justifyContent:"space-between", gap:8 }}>
                  <div style={{ fontSize:10.5, fontWeight:800, color: theme.onGreen, letterSpacing:"0.06em" }}>
                    FIELD SCHEDULE <span style={{ fontWeight:600, color: theme.mut }}>@ {isMetric ? `${(acresPerHour * 0.404686).toFixed(1)} ha/hr` : `${acresPerHour} ac/hr`}</span>
                  </div>
                  <div style={{ fontSize:12, color: theme.ink2 }}>
                    Est. finish: <strong style={{ color: theme.onGreen, fontFamily:"'Space Grotesk',monospace" }}>
                      {fmtTime(buildFieldSchedule(form.selectedFields, form.timeStart, acresPerHour).slice(-1)[0]?.timeEnd)}
                    </strong>
                  </div>
                </div>
              )}
            </div>

            {/* Notes — its own card; on phones one row until opened or filled */}
            {isMobile && !notesOpen && !(form.notes || "").trim() && !(form.attachments || []).length ? (
              <button onClick={() => setNotesOpen(true)} style={{
                ...cardT, width:"100%", display:"flex", alignItems:"center", justifyContent:"space-between", gap:10,
                padding:"14px 14px", cursor:"pointer", fontFamily:"inherit", textAlign:"left" }}>
                <span>
                  <span style={{ display:"block", fontSize:14, fontWeight:800, color: theme.ink }}>Notes & photos</span>
                  <span style={{ display:"block", fontSize:12.5, color: theme.mut, marginTop:2 }}>Optional — tap to add</span>
                </span>
                <span aria-hidden="true" style={{ color: theme.green, fontSize:22, fontWeight:700, lineHeight:1 }}>+</span>
              </button>
            ) : (
            <div style={{...cardT, padding: isMobile ? "10px 10px" : "18px 20px"}}>
              <div>
                <label style={{ fontSize: isMobile ? 14 : 15, fontWeight:800, color:theme.ink, display:"block", marginBottom: isMobile ? 11 : 12 }}>Notes</label>
                <textarea value={form.notes} onChange={e => set("notes",e.target.value)} placeholder="Optional…"
                  style={{ width:"100%", minHeight: isMobile ? 74 : 64, boxSizing:"border-box", resize:"vertical", border:`1.5px solid ${theme.inputLine}`, borderRadius:12, padding:"11px 12px", fontSize: isMobile ? 16 : 14, color:theme.ink, background:theme.input, fontFamily:"inherit", lineHeight:1.45, outline:"none" }}
                />
              </div>
              <div style={{ marginTop: 12 }}>
                <label style={{ ...labelT, marginBottom: 7 }}>Photos & maps</label>
                <AttachmentPicker value={form.attachments || []} onChange={(next) => set("attachments", next)}
                  orgId={currentOrg?.id} kind="tickets" theme={theme} isMobile={isMobile} showToast={showToast} onBusyChange={setAttachBusy}
                  hint="Field photos, drone maps or a prescription PDF — the applicator sees them in the cab." />
              </div>
            </div>
            )}

            </div>
            <div>
            {/* Tank Setup */}
            <div style={{...cardT, padding: isMobile ? "10px 10px" : "18px 20px"}}>
              <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:10 }}>
                <span style={{ ...sectionTitleT, marginBottom:0 }}>Tank Setup & Calculations</span>
                <button onClick={() => setShowTankGear(g => !g)} title="Customize presets"
                  aria-label="Customize presets"
                  style={{ background: showTankGear ? theme.tintGreen : theme.fill, border:"none", borderRadius:9, cursor:"pointer", fontSize:15, color: showTankGear ? theme.onGreen : theme.mut, width:32, height:32, lineHeight:1 }}>⚙</button>
              </div>
              {showTankGear && (
                <div style={{ background: theme.fill, borderRadius:12, padding:"10px 12px", marginBottom:12 }}>
                  <div style={{ fontSize:11, fontWeight:800, color: theme.ink2, marginBottom:8 }}>Customize preset buttons</div>
                  {[
                    { label:`Tank Size (${tankLabel(isMetric)})`, presets: tankPresets, setPresets: setTankPresets, key:"bl_tankPresets" },
                    { label:"Pressure (PSI)",                    presets: psiPresets,  setPresets: setPsiPresets,  key:"bl_psiPresets"  },
                    { label:"Gal / Acre",      presets: gpaPresets,  setPresets: setGpaPresets,  key:"bl_gpaPresets"  },
                  ].map(({ label, presets, setPresets, key }) => (
                    <div key={key} style={{ display:"flex", alignItems:"center", gap:6, marginBottom:6 }}>
                      <span style={{ fontSize:11, color: theme.ink2, minWidth:100 }}>{label}</span>
                      {presets.map((v, i) => (
                        <input key={i} type="number" defaultValue={v}
                          onBlur={e => {
                            const num = parseFloat(e.target.value);
                            if (isNaN(num) || num <= 0) { e.target.value = String(presets[i]); return; }
                            const updated = presets.map((x, j) => j === i ? num : x);
                            setPresets(updated);
                            localStorage.setItem(key, JSON.stringify(updated));
                          }}
                          style={{ width:52, border:`1.5px solid ${theme.inputLine}`, borderRadius:7, padding:"4px", fontSize: isMobile ? 16 : 12.5, fontFamily:"inherit", textAlign:"center", background: theme.input, color: theme.ink }}
                        />
                      ))}
                    </div>
                  ))}
                  <button onClick={() => setShowTankGear(false)} style={{ marginTop:4, fontSize:12, background: theme.green, color:"#fff", border:"none", borderRadius:9, padding:"6px 14px", cursor:"pointer", fontWeight:700, fontFamily:"inherit" }}>Done</button>
                </div>
              )}
              <div style={{ display:"grid", gridTemplateColumns: formTwoCol || isMobile ? "1fr" : "repeat(3, minmax(0,1fr))", gap: isMobile ? 10 : 12, marginBottom:12 }}>
                <div>
                  <label style={labelT}>Tank Size ({tankLabel(isMetric)})</label>
                  <div style={{ display:"flex", flexDirection:"column", gap:5 }}>
                    <div style={{ display:"flex", gap:4 }}>
                      {tankPresets.map(size => (
                        <button key={size}
                          onClick={() => { set("tankSize", String(size)); setManualTank(false); }}
                          style={{
                            flex:1, padding: isMobile ? "10px 4px" : "9px 4px", border:"1.5px solid",
                            borderRadius:6, cursor:"pointer", fontSize: isMobile ? 14 : 13.5, fontWeight:700, fontFamily:"'Space Grotesk',monospace",
                            transition:"all 0.12s",
                            ...pillBtn(!manualTank && form.tankSize===String(size)),
                          }}
                        >{size}</button>
                      ))}
                      <button
                        onClick={() => { setManualTank(true); set("tankSize",""); }}
                        style={{
                          flex:1, padding: isMobile ? "10px 4px" : "9px 4px", border:"1.5px solid",
                          borderRadius:6, cursor:"pointer", fontSize: isMobile ? 13 : 12.5, fontWeight:700, fontFamily:"inherit",
                          transition:"all 0.12s",
                          ...pillBtn(manualTank),
                        }}
                      >Other</button>
                    </div>
                    {manualTank && (
                      <input type="number" value={form.tankSize}
                        onChange={e => set("tankSize", e.target.value)}
                        style={inp} placeholder="Enter gallons" min="0" autoFocus/>
                    )}
                  </div>
                </div>
                <div>
                  <label style={labelT}>Pressure (PSI)</label>
                  <div style={{ display:"flex", flexDirection:"column", gap:5 }}>
                    <div style={{ display:"flex", gap:4 }}>
                      {psiPresets.map(psi => (
                        <button key={psi} type="button"
                          onClick={() => { set("pressure", String(psi)); setManualPsi(false); }}
                          style={{
                            flex:1, padding: isMobile ? "10px 4px" : "9px 4px", border:"1.5px solid",
                            borderRadius:6, cursor:"pointer", fontSize: isMobile ? 14 : 13.5, fontWeight:700, fontFamily:"'Space Grotesk',monospace",
                            transition:"all 0.12s",
                            ...pillBtn(!manualPsi && form.pressure===String(psi)),
                          }}
                        >{psi}</button>
                      ))}
                      <button type="button"
                        onClick={() => { setManualPsi(true); set("pressure",""); }}
                        style={{
                          flex:1, padding: isMobile ? "10px 4px" : "9px 4px", border:"1.5px solid",
                          borderRadius:6, cursor:"pointer", fontSize: isMobile ? 13 : 12.5, fontWeight:700, fontFamily:"inherit",
                          transition:"all 0.12s",
                          ...pillBtn(manualPsi),
                        }}
                      >Other</button>
                    </div>
                    {manualPsi && (
                      <input type="number" value={form.pressure}
                        onChange={e => set("pressure", e.target.value)}
                        style={inp} placeholder="PSI" min="0" max="100" autoFocus/>
                    )}
                  </div>
                </div>
                <div>
                  <label style={labelT}>{sprayRateLabel(isMetric)}</label>
                  <div style={{ display:"flex", flexDirection:"column", gap:5 }}>
                    <div style={{ display:"flex", gap:4 }}>
                      {gpaPresets.map(gpa => (
                        <button key={gpa} type="button"
                          onClick={() => { set("galPerAcre", String(gpa)); setManualGpa(false); }}
                          style={{
                            flex:1, padding: isMobile ? "10px 4px" : "9px 4px", border:"1.5px solid",
                            borderRadius:6, cursor:"pointer", fontSize: isMobile ? 14 : 13.5, fontWeight:700, fontFamily:"'Space Grotesk',monospace",
                            transition:"all 0.12s",
                            ...pillBtn(!manualGpa && form.galPerAcre===String(gpa)),
                          }}
                        >{gpa}</button>
                      ))}
                      <button type="button"
                        onClick={() => { setManualGpa(true); set("galPerAcre",""); }}
                        style={{
                          flex:1, padding: isMobile ? "10px 4px" : "9px 4px", border:"1.5px solid",
                          borderRadius:6, cursor:"pointer", fontSize: isMobile ? 13 : 12.5, fontWeight:700, fontFamily:"inherit",
                          transition:"all 0.12s",
                          ...pillBtn(manualGpa),
                        }}
                      >Other</button>
                    </div>
                    {manualGpa && (
                      <input type="number" value={form.galPerAcre}
                        onChange={e => set("galPerAcre", e.target.value)}
                        style={inp} placeholder={isMetric ? "Enter L/ha" : "Enter gal/acre"} min="0" step="0.01" autoFocus/>
                    )}
                  </div>
                </div>
              </div>

              {/* Target zone (spot spray) — calc-only rate reduction */}
              {(targetZoneEnabled || form.targetZone) && <div style={toggleCardT(form.targetZone, theme.purple, theme.tintPurple, { marginBottom:10, display:"block" })}>
                <label style={{ display:"flex", alignItems:"center", gap:10, cursor:"pointer" }}>
                  <input type="checkbox" checked={!!form.targetZone}
                    onChange={e => setForm(f => ({ ...f, targetZone: e.target.checked, targetZonePct: f.targetZonePct || "28" }))}
                    style={{ width:20, height:20, accentColor: theme.purple, flexShrink:0 }}/>
                  <div style={{ flex:1 }}>
                    <div style={{ fontWeight:700, fontSize:14, color: form.targetZone ? theme.purple : theme.ink }}>Target Zone</div>
                    <div style={{ fontSize:11, color: theme.mut }}>Spot sprayer — calculations only, ticket still shows broadcast rate</div>
                  </div>
                </label>
                {form.targetZone && (
                  <div style={{ display:"flex", alignItems:"center", gap:8, marginTop:10, flexWrap:"wrap" }}>
                    <input type="number" value={form.targetZonePct}
                      onChange={e => set("targetZonePct", e.target.value)}
                      style={{ ...inp, width:80 }} min="1" max="99" step="0.1" placeholder="28"/>
                    <span style={{ fontSize:13, color: theme.purple, fontWeight:600 }}>% less than broadcast</span>
                    {parseFloat(form.galPerAcre) > 0 && parseFloat(form.targetZonePct) > 0 && parseFloat(form.targetZonePct) < 100 && (
                      <span style={{ fontSize:12, color: theme.ink2 }}>
                        {form.galPerAcre} gal/ac → <strong style={{ color: theme.purple }}>{calcGpa(form).toFixed(2)} gal/ac</strong> effective
                      </span>
                    )}
                  </div>
                )}
              </div>}

              {/* Prime boom + Flush checkboxes — compact side by side */}
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, marginBottom:14 }}>
                <label style={toggleCardT(form.primeBoom, theme.amber, theme.tintAmber)}>
                  <input type="checkbox" checked={form.primeBoom}
                    onChange={e => set("primeBoom", e.target.checked)}
                    style={{ width:20, height:20, accentColor: theme.amber, flexShrink:0 }}/>
                  <div>
                    <div style={{ fontWeight:700, fontSize:14, color: form.primeBoom ? theme.amber : theme.ink }}>Prime</div>
                    <div style={{ fontSize:11, color: theme.mut }}>20 gal before start</div>
                  </div>
                </label>
                <label style={toggleCardT(form.flushCleanout, theme.blue, theme.tintBlue)}>
                  <input type="checkbox" checked={form.flushCleanout}
                    onChange={e => set("flushCleanout", e.target.checked)}
                    style={{ width:20, height:20, accentColor: theme.blue, flexShrink:0 }}/>
                  <div>
                    <div style={{ fontWeight:700, fontSize:14, color: form.flushCleanout ? theme.blue : theme.ink }}>Flush</div>
                    <div style={{ fontSize:11, color: theme.mut }}>Rinse when done</div>
                  </div>
                </label>
              </div>

              {/* ── Full-loads optimizer ── */}
              {(() => {
                const ts  = parseFloat(form.tankSize)   || 0;
                const broadcastGpa = parseFloat(form.galPerAcre) || 0;
                const gpa = calcGpa(form);
                const ta  = totalAcres;
                if (!ts || !gpa || !ta) return null;
                // Suggestions are computed on the effective rate but offered as broadcast rates
                const toBroadcast = (eff) => parseFloat((eff * broadcastGpa / gpa).toFixed(4));
                const currentLoads = ts > 0 && gpa > 0 ? ta / (ts / gpa) : 0;

                // Candidate whole-load counts: round and round+1
                const suggestions = [];
                // Precision helper: round gal/acre to enough decimals that the math stays clean
                // We use 4 decimal places — enough precision that ts/gpa*n ≈ ta within 0.05 ac
                const preciseGpa = (tankGal, acres, loads) => {
                  const raw = tankGal / (acres / loads);
                  // Round to at most 4 decimal places
                  return parseFloat(raw.toFixed(4));
                };

                [Math.round(currentLoads), Math.ceil(currentLoads)].forEach(n => {
                  if (n < 1) return;
                  const idealGpa = preciseGpa(ts, ta, n);
                  if (!idealGpa || idealGpa <= 0) return;
                  if (!suggestions.find(s => s.n === n))
                    suggestions.push({ n, idealGpa });
                });

                // Also add floor if different
                const floorN = Math.floor(currentLoads);
                if (floorN >= 1 && !suggestions.find(s => s.n === floorN)) {
                  const idealGpa = preciseGpa(ts, ta, floorN);
                  suggestions.push({ n: floorN, idealGpa });
                }
                suggestions.sort((a, b) => a.n - b.n);

                // Filter: meaningful difference, and only suggest 5–15 gal/acre range, cap at 2
                const filtered = suggestions
                  .map(s => ({ ...s, broadcastGpa: toBroadcast(s.idealGpa) }))
                  .filter(s => Math.abs(s.broadcastGpa - broadcastGpa) > 0.005 && s.broadcastGpa >= 5 && s.broadcastGpa <= 15)
                  .slice(0, 2);
                if (!filtered.length) return (
                  <div style={{ background: theme.tintGreen, borderRadius:9, padding:"6px 11px", fontSize:12, color: theme.onGreen, fontWeight:700, marginBottom:10 }}>
                    ✓ Exact full loads
                  </div>
                );

                return (
                  <div style={{ background: theme.tintAmber, borderRadius:12, padding:"9px 11px", marginBottom:10 }}>
                    <div style={{ fontSize:10, fontWeight:800, letterSpacing:"0.05em", color: theme.amber, marginBottom:6 }}>ADJUST FOR FULL LOADS</div>
                    <div style={{ display:"flex", gap:6 }}>
                      {filtered.map(s => {
                        const partAc = ta - s.n * (ts / s.idealGpa);
                        return (
                          <button key={s.n} onClick={() => set("galPerAcre", String(s.broadcastGpa))}
                            style={{
                              flex:1, border:"none", borderRadius:9, padding:"7px 9px",
                              background: theme.card, cursor:"pointer", fontFamily:"inherit",
                              display:"flex", flexDirection:"column", alignItems:"flex-start", gap:1
                            }}>
                            <span style={{ fontSize:13, fontWeight:800, color: theme.ink, fontFamily:"'Space Grotesk',monospace" }}>
                              {s.broadcastGpa % 1 === 0 ? s.broadcastGpa : s.broadcastGpa.toFixed(2)} gal/ac
                            </span>
                            <span style={{ fontSize:10.5, color: theme.ink2 }}>
                              {s.n} load{s.n!==1?"s":""} · {(ts/s.idealGpa).toFixed(1)} ac/tank
                            </span>
                            <span style={{ fontSize:10.5, fontWeight:600, color: Math.abs(partAc) < 0.1 ? theme.onGreen : theme.amber }}>
                              {Math.abs(partAc) < 0.1 ? "✓ no partial" : `~${partAc.toFixed(1)} ac partial`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {(() => {
                const mainCalcLive = calcTotals({ ...form, totalAcres });
                const partAcLive   = mainCalcLive.partialAcres;
              return (
                  <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", background: theme.header, borderRadius:14, overflow:"hidden" }}>
                    <div style={{ padding:"13px 10px" }}>
                      <div style={{ fontSize:9.5, fontWeight:700, letterSpacing:"0.05em", color: theme.headerSub }}>ACRES/LOAD</div>
                      <div style={{ fontFamily:"'Space Grotesk',monospace", fontSize:24, fontWeight:700, color:"#fff", lineHeight:1.15 }}>{acreLoads}</div>
                    </div>
                    <div style={{ padding:"13px 10px", background:"rgba(255,255,255,0.06)" }}>
                      <div style={{ fontSize:9.5, fontWeight:700, letterSpacing:"0.05em", color: theme.headerSub }}>FULL LOADS</div>
                      <div style={{ fontFamily:"'Space Grotesk',monospace", fontSize:24, fontWeight:700, color:"#fff", lineHeight:1.15 }}>{fullLoads}</div>
                    </div>
                    <div style={{ padding:"13px 10px" }}>
                      <div style={{ fontSize:9.5, fontWeight:700, letterSpacing:"0.05em", color: theme.headerSub }}>PARTIAL</div>
                      {partAcLive > 0.01 ? (
                        <>
                          <div style={{ fontFamily:"'Space Grotesk',monospace", fontSize:24, fontWeight:700, color: theme.amber, lineHeight:1.15 }}>{partAcLive.toFixed(1)}</div>
                          <div style={{ fontSize:9.5, color: theme.headerSub }}>ac remaining</div>
                        </>
                      ) : (
                        <>
                          <div style={{ fontSize:18, fontWeight:700, color:"#fff" }}>✓ None</div>
                          <div style={{ fontSize:9.5, color: theme.headerSub }}>all full loads</div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>

            </div>
            </div>

            {/* Chemical Mix */}
            <div style={{...cardT, padding: isMobile ? "10px 10px" : "18px 20px"}}>
              <div style={{ ...sectionTitleT, display:"flex", alignItems:"center", gap:8 }}>
                Chemical Mix
                {!isViewer && (() => {
                  const { acreLoadsRaw } = calcTotals({ ...form, totalAcres });
                  const items = form.chemRows.map(r => {
                    const chem = chemicals.find(c => c.id === r.chemId);
                    return chem && { name: chem.name, unit: chem.unit, ratePerAcre: resolveChemRow(r, chem, acreLoadsRaw, form, totalAcres).effRate };
                  }).filter(Boolean);
                  return <CostButton theme={theme} lines={costLines(items, chemicals)} acresPerLoad={acreLoadsRaw} totalAcres={totalAcres} isMetric={isMetric}
                    spotLessPct={isTargetZone(form) ? parseFloat(form.targetZonePct) : 0} />;
                })()}
              </div>

              {/* ── Recently used chemicals — quick-pick chips ── */}
              {(() => {
                // Collect last 6 unique chemicals used across saved tickets (most recent first)
                const seen = new Set();
                const recent = [];
                outer: for (const t of tickets) {
                  for (const c of (t.chemicals || [])) {
                    if (recent.length >= 6) break outer;
                    if (!seen.has(c.name)) {
                      seen.add(c.name);
                      const lib = chemicals.find(x => x.name === c.name);
                      if (lib) recent.push(lib);
                    }
                  }
                }
                if (!recent.length) return null;
                const selectedIds = form.chemRows.map(r=>r.chemId).filter(Boolean);
                const available   = recent.filter(c => !selectedIds.includes(c.id));
                if (!available.length) return null;
                return (
                  <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginBottom:10 }}>
                    <span style={{ ...labelT, marginBottom:0, alignSelf:"center", whiteSpace:"nowrap" }}>Recent:</span>
                    {available.map(c => (
                      <button key={c.id} type="button"
                        onClick={() => addChemRow(c.id)}
                        style={{
                          padding:"7px 11px", border:"none", borderRadius:9, cursor:"pointer", fontSize:12.5, fontWeight:700,
                          fontFamily:"inherit", background: theme.tintBlue, color: theme.blue, whiteSpace:"nowrap",
                        }}
                        title={c.name}
                      >+ {c.name}</button>
                    ))}
                  </div>
                );
              })()}

              {/* ── Searchable picker — adds a row to the table ── */}
              <div style={{ position:"relative", marginBottom:10 }}>
                <input
                  id="chemSearchInput"
                  value={chemSearch.__main__ || ""}
                  onChange={e => {
                    setChemSearch(s => ({...s, __main__: e.target.value}));
                    setShowChemDrop(s => ({...s, __main__: true}));
                  }}
                  onFocus={() => setShowChemDrop(s => ({...s, __main__: true}))}
                  placeholder="Search chemicals to add…"
                  style={{ ...inp, borderRadius:12, ...(isMobile ? { fontSize:16 } : null) }}
                />
                {showChemDrop.__main__ && (() => {
                  const q = (chemSearch.__main__ || "").toLowerCase();
                  const selectedIds = form.chemRows.map(r=>r.chemId).filter(Boolean);
                  const filtered = chemicals.filter(c =>
                    c.name.toLowerCase().includes(q) && !selectedIds.includes(c.id)
                  );
                  return (
                    <>
                    <div style={{ position:"fixed", inset:0, zIndex:98 }} onClick={() => setShowChemDrop(s=>({...s,__main__:false}))} />
                    <div style={{
                      position:"absolute", bottom:"100%", left:0, right:0, zIndex:99,
                      background: theme.card, border:`1px solid ${theme.line}`, borderRadius:12,
                      boxShadow:"0 -8px 24px -8px rgba(0,0,0,0.25)", maxHeight: isMobile ? 220 : 300, overflowY:"auto",
                      marginBottom:4
                    }}>
                      {filtered.length === 0 ? (
                        <div style={{ padding:"10px 12px", fontSize:13, color: theme.mut }}>
                          {q ? "No matching chemicals" : "All chemicals already added or library empty"}
                        </div>
                      ) : filtered.map(c => (
                        <div key={c.id}
                          // Keep focus in the search box so the next product can be typed straight away.
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => {
                            addChemRow(c.id);
                            setChemSearch(s => ({...s, __main__: ""}));
                            document.getElementById("chemSearchInput")?.focus({ preventScroll: true });
                          }}
                          style={{
                            padding: isMobile ? "12px 13px" : "10px 12px", cursor:"pointer", fontSize: isMobile ? 14 : 13,
                            borderBottom: `1px solid ${theme.divider}`,
                            color: theme.ink,
                            display:"flex", justifyContent:"space-between", alignItems:"center"
                          }}
                          onMouseEnter={e => e.currentTarget.style.background = theme.fill}
                          onMouseLeave={e => e.currentTarget.style.background="transparent"}
                        >
                          <span style={{ fontWeight:600 }}>{c.name}</span>
                          <span style={{ fontSize:11, color: theme.mut }}>{c.formType}</span>
                        </div>
                      ))}
                    </div>
                    </>
                  );
                })()}
              </div>

              {form.chemRows.length > 0 && (
                <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                  {form.chemRows.map(row => (
                    <ChemicalRow
                      key={row.id} chem={row} chemicals={chemicals}
                      tankSize={form.tankSize} galPerAcre={calcGpa(form)} totalAcres={totalAcres}
                      onChange={(k,v) => updateChemRow(row.id,k,v)}
                      onRemove={() => removeChemRow(row.id)}
                      isMobile={isMobile}
                      theme={theme}
                    />
                  ))}
                </div>
              )}
              {/* Compatibility warning */}
              {!aiCompatLoading && aiCompatWarning?.warnings?.length > 0 && (
                <div style={{ background: theme.tintAmber, borderRadius:12, padding:"10px 13px", marginTop:10 }}>
                  <div style={{ fontWeight:800, color: theme.amber, fontSize:12.5, marginBottom:4 }}>
                    Tank Mix Advisory
                    <span style={{ fontWeight:400, fontSize:10, marginLeft:6 }}>(AI-based — verify against product labels)</span>
                  </div>
                  {aiCompatWarning.warnings.map((w, i) => (
                    <div key={i} style={{ fontSize:12.5, color: theme.ink2, marginTop:3 }}>⚠ {w}</div>
                  ))}
                </div>
              )}
              {!aiCropSafetyLoading && aiCropSafety?.violations?.length > 0 && (
                <div style={{ background: theme.tintRed, border:`1.5px solid ${theme.red}`, borderRadius:12, padding:"10px 13px", marginTop:10 }}>
                  <div style={{ fontWeight:800, color: theme.red, fontSize:12.5, marginBottom:4 }}>
                    Crop Trait Warning
                    <span style={{ fontWeight:400, fontSize:10, marginLeft:6 }}>(AI-based — verify against product labels)</span>
                  </div>
                  {aiCropSafety.violations.map((v, i) => (
                    <div key={i} style={{ fontSize:12.5, color: theme.ink, marginTop:3 }}>
                      🚫 <strong>{v.field}</strong>: {v.chemical} — {v.reason}
                    </div>
                  ))}
                </div>
              )}
              {/* Adjuvant recommendations */}
              {!aiAdjuvantsLoading && aiAdjuvants?.adjuvants?.length > 0 && (
                <div style={{ background: theme.tintGreen, borderRadius:12, padding:"10px 13px", marginTop:10 }}>
                  <div style={{ fontWeight:800, color: theme.onGreen, fontSize:12.5, marginBottom:8 }}>
                    Adjuvant / Surfactant Recommendations
                    <span style={{ fontWeight:400, fontSize:10, marginLeft:6 }}>(AI-based — verify against product labels)</span>
                  </div>
                  <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
                    {aiAdjuvants.adjuvants.map((a, i) => {
                      // Find best library match: any word in the AI name matches any word in chem name
                      const aiWords = a.name.toLowerCase().replace(/[()]/g,"").split(/\s+/);
                      const libChem = chemicals.find(c => {
                        const chemWords = c.name.toLowerCase().split(/\s+/);
                        return aiWords.some(w => w.length > 2 && chemWords.some(cw => cw.includes(w) || w.includes(cw)));
                      });
                      const alreadyAdded = libChem && form.chemRows.some(r => r.chemId === libChem.id);
                      const canAdd = !!libChem && !alreadyAdded;

                      // Find last used rate for this chemical from ticket history (tickets sorted newest-first)
                      const lastUsedRate = libChem ? (() => {
                        for (const tk of tickets) {
                          const rows = tk.chem_rows || tk.chemRows || [];
                          const row = rows.find(r => r.chemId === libChem.id && r.ratePerAcre);
                          if (row) return row.ratePerAcre;
                        }
                        return "";
                      })() : "";

                      const handleAdd = () => {
                        if (!canAdd) return;
                        setForm(f => ({ ...f, chemRows: [{
                          id: crypto.randomUUID(),
                          chemId: libChem.id,
                          ratePerAcre: lastUsedRate,
                          inputMode: "rate",
                          galPerTank: "",
                        }, ...f.chemRows]}));
                      };

                      return (
                        <div key={i}>
                          <div style={{ display:"flex", alignItems:"center", gap:0, flexWrap:"wrap" }}>
                            {/* Name chip */}
                            <button
                              onClick={handleAdd}
                              disabled={!canAdd}
                              title={
                                alreadyAdded ? "Already added" :
                                !libChem ? `"${a.name}" not found in your chemical library — add it to Chems first` :
                                `Click to add ${libChem.name}${lastUsedRate ? ` @ ${lastUsedRate} ${libChem.unit}/ac` : ""}`
                              }
                              style={{
                                padding:"5px 11px", borderRadius: lastUsedRate ? "9px 0 0 9px" : 9,
                                border:"1.5px solid", cursor: canAdd ? "pointer" : "default",
                                fontSize:12, fontWeight:700, fontFamily:"inherit",
                                borderColor: alreadyAdded ? theme.line : (libChem ? theme.green : theme.line),
                                background: alreadyAdded ? theme.card : (libChem ? theme.green : theme.fill),
                                color: alreadyAdded ? theme.mut : (libChem ? "#fff" : theme.mut),
                                whiteSpace:"nowrap",
                              }}
                            >
                              {alreadyAdded ? "✓ " : (libChem ? "+ " : "")}{libChem ? libChem.name : a.name}
                            </button>
                            {/* Last used rate chip */}
                            {lastUsedRate && (
                              <button
                                onClick={handleAdd}
                                disabled={!canAdd}
                                title={canAdd ? `Last used rate: ${lastUsedRate} ${libChem.unit}/ac` : ""}
                                style={{
                                  padding:"5px 9px", borderRadius:"0 9px 9px 0",
                                  border:`1.5px solid ${theme.line}`, borderLeft:"none",
                                  cursor: canAdd ? "pointer" : "default",
                                  fontSize:11, fontWeight:600, fontFamily:"'Space Grotesk',monospace",
                                  background: theme.card, color: theme.ink2,
                                  whiteSpace:"nowrap",
                                }}
                              >{lastUsedRate} {libChem.unit}/ac</button>
                            )}
                          </div>
                          <div style={{ fontSize:11, color: theme.ink2, marginTop:3, marginLeft:2 }}>
                            {a.summary || a.reason}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>


            <div style={{ display:"flex", gap:10, flexDirection:"column", marginTop:16 }}>
              <div style={isMobile ? { display:"flex", flexDirection:"column", gap:10 } : { display:"flex", gap:10, alignItems:"center" }}>
                {!isMobile && editingId && (
                  <button onClick={deleteEditingTicket} style={{
                    padding:"12px 18px", borderRadius:12, border:`1.5px solid ${theme.inputLine}`, background: theme.card, color: theme.red,
                    fontSize:14, fontWeight:700, cursor:"pointer", fontFamily:"inherit", display:"flex", alignItems:"center", gap:7,
                  }}>🗑 Delete ticket</button>
                )}
                {!isMobile && <div style={{ flex:1 }} />}
                {!isMobile && (
                  <button onClick={() => { setForm(blank()); setManualTank(false); setManualGpa(false); setAcresOverride(""); setShowAcresInput(false); setEditingId(null); }}
                    title="Clear the form" style={{
                    padding:"12px 20px", borderRadius:12, border:`1.5px solid ${theme.inputLine}`, background: theme.card, color: theme.ink2,
                    fontSize:14, fontWeight:700, cursor:"pointer", fontFamily:"inherit",
                  }}>Clear</button>
                )}
                <button onClick={saveTicket} disabled={isSaving} style={{
                  width: isMobile ? "100%" : "auto", minWidth: isMobile ? undefined : 200, background: isMobile ? theme.header : theme.green, color:"#fff", border:"none",
                  borderRadius: isMobile ? 15 : 12, padding: isMobile ? 16 : "13px 28px", fontSize: isMobile ? 16 : 15, fontWeight:800,
                  cursor: isSaving ? "not-allowed" : "pointer", opacity: isSaving ? 0.7 : 1, fontFamily:"inherit",
                  boxShadow:"0 8px 18px -6px rgba(14,92,50,0.5)",
                }}>{isSaving ? "Saving…" : (editingId ? "Save changes" : "Save ticket")}</button>
              </div>

              {isMobile && editingId && (
                <button onClick={deleteEditingTicket} style={{
                  width:"100%", marginTop:10, padding:14, borderRadius:14, border:`1.5px solid ${theme.inputLine}`,
                  background: theme.card, color: theme.red, fontSize:14, fontWeight:700, cursor:"pointer",
                  display:"flex", alignItems:"center", justifyContent:"center", gap:7,
                }}>🗑 Delete ticket</button>
              )}
            </div>
          </div>
        )}

        {/* ══ SAVED TICKETS ══════════════════════════════════════════════════════ */}
                {view === "log" && (
          // Mobile: the whole list (search + every ticket, open or collapsed) reaches 4px from
          // the screen edges, so a ticket doesn't change width when it's opened.
          <div style={isMobile ? { margin:"0 -6px" } : undefined}>

            {showSetupCard && (
              <div style={isMobile ? { margin:"0 6px" } : undefined}>
                <GetStartedCard
                  theme={theme}
                  isMobile={isMobile}
                  steps={setupSteps}
                  onGo={goToSetupStep}
                  onDismiss={() => markSetupDone({ setupHidden: true })}
                />
              </div>
            )}

            {tickets.length === 0 ? (
              <div style={{ textAlign:"center", padding: isMobile ? "36px 24px" : "56px 24px", color: theme.mut, fontSize:13.5, lineHeight:1.5, border:`1.5px dashed ${theme.dash}`, borderRadius:16, margin:"4px 2px" }}>
                <div style={{ fontSize:15, fontWeight:800, color: theme.ink, marginBottom:4 }}>No tickets yet</div>
                {fieldLibrary.length === 0 || chemicals.length === 0 ? (
                  <>A ticket is built from your fields and chemicals — add those first and this fills up.</>
                ) : isMobile
                  ? <>Tap <span style={{ fontWeight:700, color: theme.onGreen }}>+</span> below to create your first one.</>
                  : <>Use <span style={{ fontWeight:700, color: theme.onGreen }}>New ticket</span> at the top right to create your first one.</>}
              </div>
            ) : (() => {
              // Filter tickets by field name and/or chemical name
              const fq = logFieldSearch.trim().toLowerCase();
              const cq = logChemSearch.trim().toLowerCase();
              const filtered = tickets.filter(t => {
                const fieldMatch = !fq || (t.selectedFields||[]).some(f => f.name.toLowerCase().includes(fq));
                const chemMatch  = !cq || (t.chemicals||[]).some(c => c.name.toLowerCase().includes(cq));
                return fieldMatch && chemMatch;
              });
              return (
                <>
                  {/* Search bar */}
                  <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap: isMobile ? 8 : 12, marginBottom: isMobile ? 12 : 16, maxWidth: isMobile ? undefined : 640 }}>
                    <div style={{ position:"relative" }}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={theme.mut} strokeWidth="2.2" strokeLinecap="round"
                        style={{ position:"absolute", left: isMobile ? 9 : 12, top:"50%", transform:"translateY(-50%)", pointerEvents:"none" }}>
                        <circle cx="11" cy="11" r="7"/><path d="M21 21l-4-4"/>
                      </svg>
                      <input
                        value={logFieldSearch}
                        onChange={e => setLogFieldSearch(e.target.value)}
                        placeholder={isMobile ? "Field…" : "Search by field…"}
                        style={{ ...inp, paddingLeft: isMobile ? 28 : 32, fontSize: isMobile ? 16 : 13.5, background: isMobile ? theme.input : theme.card }}
                      />
                    </div>
                    <div style={{ position:"relative" }}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={theme.mut} strokeWidth="2.2" strokeLinecap="round"
                        style={{ position:"absolute", left: isMobile ? 9 : 12, top:"50%", transform:"translateY(-50%)", pointerEvents:"none" }}>
                        <circle cx="11" cy="11" r="7"/><path d="M21 21l-4-4"/>
                      </svg>
                      <input
                        value={logChemSearch}
                        onChange={e => setLogChemSearch(e.target.value)}
                        placeholder={isMobile ? "Chemical…" : "Search by chemical…"}
                        style={{ ...inp, paddingLeft: isMobile ? 28 : 32, fontSize: isMobile ? 16 : 13.5, background: isMobile ? theme.input : theme.card }}
                      />
                    </div>
                  </div>
                  {(fq || cq) && (
                    <div style={{ fontSize: isMobile ? 12.5 : 12, color: theme.ink2, marginBottom: isMobile ? 10 : 8, display:"flex", alignItems:"center", gap:8, justifyContent: isMobile ? "space-between" : "flex-start" }}>
                      {filtered.length} of {tickets.length} ticket{tickets.length!==1?"s":""} match
                      <button onClick={() => { setLogFieldSearch(""); setLogChemSearch(""); }}
                        style={{ ...softBtnT, padding:"5px 11px", fontSize:12 }}>
                        ✕ clear
                      </button>
                    </div>
                  )}
                  {filtered.length === 0 ? (
                    <div style={{ textAlign:"center", padding:40, color: theme.mut, fontSize:13 }}>
                      No tickets match your search.
                    </div>
                  ) : <div style={isMobile ? undefined : { background: theme.card, border:`1px solid ${theme.line}`, borderRadius:16, overflow:"hidden",
                        boxShadow: darkMode ? "0 8px 22px -8px rgba(0,0,0,0.55)" : "0 6px 18px -9px rgba(20,40,26,0.16)" }}>
                  {!isMobile && (
                    <div style={{ display:"grid", gridTemplateColumns: deskTicketCols, gap:12, padding:"12px 18px", borderBottom:`1px solid ${theme.divider}`,
                      fontSize:10.5, fontWeight:800, letterSpacing:"0.06em", color: theme.mut, textTransform:"uppercase" }}>
                      <span>No.</span><span>Crop</span><span>Fields</span><span style={{ textAlign:"right" }}>{isMetric ? "Hectares" : "Acres"}</span>
                      <span>Applicator</span><span>Date</span><span>Status</span><span />
                    </div>
                  )}
                  {filtered.map(t => {
              const isOpen = expandedTicket === t.id;
              const ticketNum = String(t.ticketNumber || "?").padStart(3, "0");
              const pestStr   = Array.isArray(t.targetPest) ? t.targetPest.join(", ") : (t.targetPest||"");
              const sched      = t.fieldSchedule || [];
              const anyDate    = sched.some(fs => fs.actualDateEnd);
              const allDates   = sched.length > 0 && sched.every(fs => fs.actualDateEnd);
              // Split off for drift and not done yet: the winds it's waiting for.
              const waitingFor = !allDates && (t.waitWinds || []).length ? windList(t.waitWinds) : "";
              const statusPill = allDates
                ? { label:"Completed",   bg: theme.tintGreen, color: theme.onGreen }
                : anyDate
                ? { label:"In progress", bg: theme.tintAmber, color: theme.amber }
                : null;
              return (
                <div key={t.id} id={`ticket-${t.id}`} style={isMobile ? {
                  background: theme.card, scrollMarginTop: headerH + 12,
                  border: `1px solid ${isOpen ? theme.green : theme.line}`,
                  outline: t.team_view ? `2px solid ${theme.blue}` : "none",
                  borderRadius:14, marginBottom:8,
                  boxShadow: isOpen ? "0 6px 18px -9px rgba(20,40,26,0.22)" : "0 6px 18px -9px rgba(20,40,26,0.16)",
                  overflow:"hidden", transition:"box-shadow 0.15s"
                } : {
                  borderBottom:`1px solid ${theme.divider}`,
                  boxShadow: isOpen ? `inset 3px 0 0 ${theme.green}` : "none",
                  background: isOpen ? theme.fieldTint : "transparent",
                }}>

                  {/* ── Collapsed row — always visible, tap to toggle */}
                  {isMobile ? (
                    <div onClick={() => {
                        const next = isOpen ? null : t.id;
                        setExpandedTicket(next);
                        if (calcTicketId && calcTicketId !== next) setCalcTicketId(null);
                      }}
                      style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 12px", cursor:"pointer", userSelect:"none" }}>
                      <div style={{
                        flexShrink:0, width:36, height:36, borderRadius:10, background: theme.tintGreen,
                        display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center",
                      }}>
                        <div style={{ fontSize:6.5, fontWeight:700, color: theme.navOff, letterSpacing:"0.06em", lineHeight:1 }}>NO.</div>
                        <div style={{ fontFamily:"'Space Grotesk',monospace", fontSize:13, fontWeight:700, color: theme.onGreen, lineHeight:1.05 }}>{ticketNum}</div>
                      </div>
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                          <span style={{ fontSize:14, fontWeight:700, color: theme.ink }}>{t.crop || "Ticket"}</span>
                          {t.team_view && (
                            <span style={{ display:"inline-flex", alignItems:"center", gap:3, background: theme.tintGreen, color: theme.onGreen, borderRadius:6, padding:"2px 6px", fontSize:9.5, fontWeight:800, whiteSpace:"nowrap" }}>● CAB</span>
                          )}
                          {isTargetZone(t) && (
                            <span title="Spot sprayed: loads and tank mix are calculated on the target zone rate"
                              style={{ display:"inline-flex", alignItems:"center", background: theme.tintPurple, color: theme.purple, borderRadius:6, padding:"2px 6px", fontSize:9.5, fontWeight:800, whiteSpace:"nowrap" }}>◎ SPOT</span>
                          )}
                        </div>
                        <div style={{ fontSize:11.5, color: theme.mut, marginTop:1, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>
                          {t.selectedFields?.map(f=>f.name).join(", ") || "No fields"}
                        </div>
                        {waitingFor && (
                          <div style={{ fontSize:11.5, fontWeight:800, color: theme.amber, marginTop:2 }}>⏸ Waiting for a {waitingFor} wind</div>
                        )}
                      </div>
                      <div style={{ flexShrink:0, display:"flex", flexDirection:"column", alignItems:"flex-end", gap:4, minWidth:70 }}>
                        <div style={{ fontFamily:"'Space Grotesk',monospace", fontSize:13, fontWeight:700, color: theme.ink }}>
                          {t.totalAcres ? fmtAcresShort(t.totalAcres, isMetric) : ""}
                        </div>
                        {statusPill && <span style={{ background: statusPill.bg, color: statusPill.color, borderRadius:6, padding:"2px 7px", fontSize:10, fontWeight:700, whiteSpace:"nowrap" }}>{statusPill.label}</span>}
                      </div>
                    </div>
                  ) : (
                  <div onClick={() => {
                      const next = isOpen ? null : t.id;
                      setExpandedTicket(next);
                      if (calcTicketId && calcTicketId !== next) setCalcTicketId(null);
                    }}
                    onMouseEnter={e => { if (!isOpen) e.currentTarget.style.background = theme.fieldTint; }}
                    onMouseLeave={e => { e.currentTarget.style.background = "transparent"; }}
                    style={{ display:"grid", gridTemplateColumns: deskTicketCols, gap:12, alignItems:"center", padding:"12px 18px", cursor:"pointer", userSelect:"none" }}>
                    <span style={{ fontFamily:"'Space Grotesk',monospace", fontSize:14, fontWeight:700, color: theme.onGreen }}>{ticketNum}</span>
                    <span style={{ display:"flex", alignItems:"center", gap:6, minWidth:0 }}>
                      <span style={{ fontSize:13.5, fontWeight:700, color: theme.ink, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{t.crop || "—"}</span>
                      {isTargetZone(t) && (
                        <span title="Spot sprayed: loads and tank mix are calculated on the target zone rate"
                          style={{ background: theme.tintPurple, color: theme.purple, borderRadius:6, padding:"2px 6px", fontSize:9.5, fontWeight:800, whiteSpace:"nowrap" }}>◎ SPOT</span>
                      )}
                    </span>
                    <span title={t.selectedFields?.map(f=>f.name).join(", ")} style={{ fontSize:13, color: theme.ink2, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis", minWidth:0 }}>
                      {t.selectedFields?.map(f=>f.name).join(", ") || "No fields"}
                    </span>
                    <span style={{ textAlign:"right", fontFamily:"'Space Grotesk',monospace", fontSize:14, fontWeight:700, color: theme.ink }}>
                      {t.totalAcres ? (parseFloat(t.totalAcres) * (isMetric ? AC_TO_HA : 1)).toFixed(1) : "—"}
                    </span>
                    <span style={{ fontSize:13, color: theme.ink2, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis", minWidth:0 }}>{t.licensedApplicant || t.nonLicensedApplicant || "—"}</span>
                    <span style={{ fontSize:13, color: theme.ink2, whiteSpace:"nowrap" }}>
                      {t.date ? new Date(t.date + "T12:00:00").toLocaleDateString("en-US", { month:"short", day:"numeric", year: t.date.slice(0,4) === String(new Date().getFullYear()) ? undefined : "2-digit" }) : "—"}
                    </span>
                    <span style={{ display:"flex", alignItems:"center", gap:5, minWidth:0 }}>
                      {statusPill
                        ? <span style={{ background: statusPill.bg, color: statusPill.color, borderRadius:7, padding:"3px 8px", fontSize:11, fontWeight:700, whiteSpace:"nowrap" }}>{statusPill.label}</span>
                        : waitingFor
                        ? <span title={`Split for drift: waiting for a ${waitingFor} wind`} style={{ background: theme.tintAmber, color: theme.amber, borderRadius:7, padding:"3px 8px", fontSize:11, fontWeight:800, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>⏸ {t.waitWinds.join("/")} wind</span>
                        : <span style={{ background: theme.fill, color: theme.mut, borderRadius:7, padding:"3px 8px", fontSize:11, fontWeight:700, whiteSpace:"nowrap" }}>Planned</span>}
                    </span>
                    <span style={{ display:"flex", justifyContent:"flex-end" }}>
                      {isOwner && !allDates ? (
                        <button
                          disabled={!isPro}
                          onClick={e => { e.stopPropagation(); if (isPro) toggleTeamView(t.id, t.team_view); }}
                          title={!isPro ? "Cab queue — Pro feature" : t.team_view ? "In cab queue — click to remove" : "Add to cab queue"}
                          aria-label={t.team_view ? "Remove from cab queue" : "Add to cab queue"}
                          style={{
                            width:30, height:30, borderRadius:9, border:"none", cursor: isPro ? "pointer" : "not-allowed", padding:0, opacity: isPro ? 1 : 0.4,
                            background: t.team_view ? theme.green : theme.fill,
                            color:      t.team_view ? "#fff"      : theme.ink2,
                            display:"flex", alignItems:"center", justifyContent:"center",
                          }}
                        >
                          {t.team_view
                            ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>
                            : <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 16V6h11v10M14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/></svg>}
                        </button>
                      ) : t.team_view ? (
                        <span title="In cab queue" style={{ color: theme.green, fontSize:11, fontWeight:800 }}>● CAB</span>
                      ) : null}
                    </span>
                  </div>
                  )}

                  {/* ── Expanded detail */}
                  {isOpen && (
                    <div style={isMobile
                      ? { padding:"10px 10px 12px", borderTop:`1px solid ${theme.divider}` }
                      : { padding:"4px 18px 18px 82px" }}>
                      {isMobile && isOwner && !allDates && (
                        <button
                          disabled={!isPro}
                          onClick={() => { if (isPro) toggleTeamView(t.id, t.team_view); }}
                          style={{
                            width:"100%", padding:12, borderRadius:11, border:"none", cursor: isPro ? "pointer" : "not-allowed", opacity: isPro ? 1 : 0.4,
                            marginBottom:9, fontSize:14, fontWeight:700,
                            background: t.team_view ? theme.tintGreen : theme.header,
                            color: t.team_view ? theme.onGreen : "#fff",
                          }}
                        >{!isPro ? "🔒 Add to cab queue — Pro" : t.team_view ? "✓ In cab queue" : "+ Add to cab queue"}</button>
                      )}

                      {/* Summary row */}
                      <div style={{ display:"flex", gap: isMobile ? 5 : 6, fontSize: isMobile ? 11.5 : 12, color: theme.ink2, flexWrap:"wrap", marginBottom: isMobile ? 10 : 14 }}>
                        {[
                          t.totalAcres        && fmtAcres(t.totalAcres, isMetric),
                          t.galPerAcre        && (isTargetZone(t)
                            ? `${fmtGpa(t.galPerAcre, isMetric)} broadcast · ${fmtGpa(calcGpa(t).toFixed(2), isMetric)} effective`
                            : fmtGpa(t.galPerAcre, isMetric)),
                          t.equipmentType,
                          t.licensedApplicant,
                        ].filter(Boolean).map((item, i) => (
                          <span key={i} style={{ background: isMobile ? theme.fill : theme.card, border: isMobile ? "none" : `1px solid ${theme.line}`, color: theme.ink2, borderRadius:7, padding:"3px 8px", whiteSpace:"nowrap", fontWeight:600 }}>{item}</span>
                        ))}
                        {(() => {
                          const remAcres = sched.filter(fs => !fs.actualDateEnd).reduce((sum, fs) => sum + (parseFloat(fs.acres) || 0), 0);
                          if (!sched.length || remAcres <= 0) return null;
                          return <span style={{ background: theme.tintAmber, color: theme.amber, borderRadius:7, padding:"3px 8px", whiteSpace:"nowrap", fontWeight:700 }}>{isMetric ? `${(remAcres * 0.404686).toFixed(1)} ha` : `${remAcres.toFixed(1)} ac`} remaining</span>;
                        })()}
                      </div>

                      <div style={isMobile ? undefined : { display:"grid", gridTemplateColumns:"minmax(0,1.55fr) minmax(0,1fr)", gap:28, alignItems:"start", marginBottom:16 }}>
                      <div>
                      {/* Field schedule — desktop: table. Mobile: a compact one-line grid per
                          field (tappable Date / Wind / Temp cells); the active editor opens in a
                          strip under its row so the row itself never reflows. */}
                      <div style={{ fontSize:10, fontWeight:700, letterSpacing:"0.08em", color: theme.mut, marginBottom:5 }}>FIELD SCHEDULE</div>
                      {(() => {
                        // status · name · acres · date · wind · temp
                        const mCols = "14px minmax(0,1fr) 40px 60px 46px 30px";
                        const rows = (t.fieldSchedule || buildFieldSchedule(t.selectedFields||[], t.timeStart, t.acresPerHour || 75)).map((fs,i) => {
                          const editingDate = editingActualTime?.ticketId === t.id && editingActualTime?.fieldIdx === i && editingActualTime?.key === "actualDateEnd";
                          const editingWind = editingActualTime?.ticketId === t.id && editingActualTime?.fieldIdx === i && editingActualTime?.key === "fieldWeather.windSpeed";
                          const editingTemp = editingActualTime?.ticketId === t.id && editingActualTime?.fieldIdx === i && editingActualTime?.key === "fieldWeather.airTemp";
                          const w = fs.fieldWeather || {};
                          const editDate = () => !editingDate && setEditingActualTime({ ticketId: t.id, fieldIdx: i, key: "actualDateEnd" });
                          const editWind = () => !editingWind && setEditingActualTime({ ticketId: t.id, fieldIdx: i, key: "fieldWeather.windSpeed" });
                          const editTemp = () => !editingTemp && setEditingActualTime({ ticketId: t.id, fieldIdx: i, key: "fieldWeather.airTemp" });

                          // Display values
                          const dateVal = fs.actualDateEnd ? (
                            <span style={{ color: theme.ink }}>
                              {new Date(fs.actualDateEnd + "T12:00:00").toLocaleDateString("en-US", { month:"numeric", day:"numeric", year:"2-digit" })}
                            </span>
                          ) : <span style={{ color: theme.mut, fontSize:11 }}>—</span>;
                          const windVal = w.windSpeed != null
                            ? `${isMetric ? (w.windSpeed * 1.60934).toFixed(1) : w.windSpeed}${w.windDir ? ` ${w.windDir}` : ""}`
                            : "—";
                          const tempVal = w.airTemp != null
                            ? (isMetric ? ((w.airTemp - 32) * 5/9).toFixed(1) : w.airTemp)
                            : "—";

                          // Inline editors (unchanged behavior: save on blur / Enter, Escape cancels)
                          const dateEditor = (
                            <input type="date" autoFocus defaultValue={fs.actualDateEnd||""}
                              style={isMobile ? { ...inp, padding:"4px 6px", fontSize:16, width:150 } : { ...inp, padding:"3px 6px", fontSize:13, width:136 }}
                              onBlur={e => { saveActualTime(t, i, "actualDateEnd", e.target.value); setEditingActualTime(null); }}
                              onKeyDown={e => { if (e.key==="Enter") { saveActualTime(t, i, "actualDateEnd", e.target.value); setEditingActualTime(null); } else if (e.key==="Escape") setEditingActualTime(null); }}
                            />
                          );
                          const windEditor = (
                            <div style={{ display:"flex", gap:3, justifyContent: isMobile ? "flex-start" : "flex-end" }}>
                              <input type="number" autoFocus defaultValue={w.windSpeed??""} min="0"
                                style={isMobile ? { ...inp, padding:"4px 6px", fontSize:16, width:64 } : { ...inp, padding:"3px 6px", fontSize:13, width:56 }}
                                onBlur={e => { saveActualTime(t, i, "fieldWeather.windSpeed", e.target.value !== "" ? parseFloat(e.target.value) : null); setEditingActualTime(null); }}
                                onKeyDown={e => { if (e.key==="Enter") { saveActualTime(t, i, "fieldWeather.windSpeed", e.target.value !== "" ? parseFloat(e.target.value) : null); setEditingActualTime(null); } else if (e.key==="Escape") setEditingActualTime(null); }}
                              />
                              <select defaultValue={w.windDir||""}
                                style={isMobile ? { ...inp, padding:"4px 4px", fontSize:16, width:72 } : { ...inp, padding:"3px 4px", fontSize:13, width:62 }}
                                onChange={e => saveActualTime(t, i, "fieldWeather.windDir", e.target.value || null)}>
                                <option value="">—</option>
                                {WIND_DIRS.map(d => <option key={d}>{d}</option>)}
                              </select>
                            </div>
                          );
                          const tempEditor = (
                            <input type="number" autoFocus defaultValue={w.airTemp??""} min="0"
                              style={isMobile ? { ...inp, padding:"4px 6px", fontSize:16, width:72 } : { ...inp, padding:"3px 6px", fontSize:13, width:62 }}
                              onBlur={e => { saveActualTime(t, i, "fieldWeather.airTemp", e.target.value !== "" ? parseFloat(e.target.value) : null); setEditingActualTime(null); }}
                              onKeyDown={e => { if (e.key==="Enter") { saveActualTime(t, i, "fieldWeather.airTemp", e.target.value !== "" ? parseFloat(e.target.value) : null); setEditingActualTime(null); } else if (e.key==="Escape") setEditingActualTime(null); }}
                            />
                          );

                          if (isMobile) {
                            const done = !!fs.actualDateEnd;
                            const editing = editingDate ? ["Date", dateEditor] : editingWind ? [`Wind (${windSpeedLabel(isMetric)})`, windEditor] : editingTemp ? [`Temp (${tempLabel(isMetric)})`, tempEditor] : null;
                            const cell = (val, onTap, active, align = "center") => (
                              <div onClick={onTap} style={{ minHeight:30, display:"flex", alignItems:"center", justifyContent: align, padding:"0 4px", borderRadius:7, cursor:"pointer",
                                background: active ? theme.tintGreen : theme.fill, boxShadow: active ? `inset 0 0 0 1.5px ${theme.green}` : "none",
                                fontFamily:"'Space Grotesk',monospace", fontSize:12, fontWeight:600, color: theme.ink, whiteSpace:"nowrap", overflow:"hidden" }}>{val}</div>
                            );
                            return (
                              <div key={fs.id || i} style={{ borderBottom:`1px solid ${theme.divider}` }}>
                                <div style={{ display:"grid", gridTemplateColumns: mCols, gap:4, alignItems:"center", padding:"3px 0" }}>
                                  <span title={done ? "Sprayed" : "Not yet sprayed"} style={{ width:14, height:14, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center",
                                    background: done ? theme.green : "transparent", border: done ? "none" : `1.5px solid ${theme.dash}`, boxSizing:"border-box", color:"#fff" }}>
                                    {done && <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>}
                                  </span>
                                  <span style={{ minWidth:0, fontSize:13, fontWeight:600, color: done ? theme.ink : theme.ink2, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{i+1}. {fs.name}</span>
                                  <span style={{ textAlign:"right", fontFamily:"'Space Grotesk',monospace", fontSize:12, fontWeight:600, color: theme.ink2 }}>{(parseFloat(fs.acres||0) * (isMetric ? AC_TO_HA : 1)).toFixed(1)}</span>
                                  {cell(dateVal, editDate, editingDate)}
                                  {cell(windVal, editWind, editingWind)}
                                  {cell(tempVal, editTemp, editingTemp)}
                                </div>
                                {editing && (
                                  <div style={{ display:"flex", alignItems:"center", gap:8, padding:"4px 0 7px 18px" }}>
                                    <span style={{ fontSize:10, fontWeight:700, letterSpacing:"0.05em", textTransform:"uppercase", color: theme.mut }}>{editing[0]}</span>
                                    {editing[1]}
                                  </div>
                                )}
                              </div>
                            );
                          }
                          // Desktop: a not-yet-sprayed field is dimmed (design handoff); editable cells get a hover fill.
                          const done = !!fs.actualDateEnd;
                          const cellT = { padding:"7px 8px", textAlign:"right", borderBottom:`1px solid ${theme.divider}`, cursor:"pointer", whiteSpace:"nowrap",
                            fontFamily:"'Space Grotesk',monospace", fontSize:13, color: theme.ink };
                          const hov = { onMouseEnter: e => { e.currentTarget.style.background = theme.fill; }, onMouseLeave: e => { e.currentTarget.style.background = "transparent"; } };
                          return (
                            <tr key={fs.id || i}>
                              <td style={{ padding:"7px 8px 7px 0", borderBottom:`1px solid ${theme.divider}`, fontSize:13, fontWeight:600, color: theme.ink, opacity: done ? 1 : 0.55 }}>
                                <span style={{ display:"inline-block", width:8, height:8, borderRadius:"50%", marginRight:8, verticalAlign:"middle",
                                  background: done ? theme.green : "transparent", border: done ? "none" : `1.5px solid ${theme.dash}`, boxSizing:"border-box" }} />
                                {i+1}. {fs.name}
                              </td>
                              <td style={{ ...cellT, cursor:"default", color: theme.ink2, opacity: done ? 1 : 0.55 }}>{(parseFloat(fs.acres||0) * (isMetric ? AC_TO_HA : 1)).toFixed(1)}</td>
                              <td style={cellT} onClick={editDate} {...hov}>{editingDate ? dateEditor : dateVal}</td>
                              <td style={cellT} onClick={editWind} {...hov}>{editingWind ? windEditor : windVal}</td>
                              <td style={cellT} onClick={editTemp} {...hov}>{editingTemp ? tempEditor : tempVal}</td>
                            </tr>
                          );
                        });
                        return isMobile ? (
                          <div style={{ marginBottom:12 }}>
                            <div style={{ display:"grid", gridTemplateColumns: mCols, gap:4, fontSize:9, fontWeight:700, letterSpacing:"0.05em", textTransform:"uppercase", color: theme.mut, paddingBottom:2, borderBottom:`1px solid ${theme.divider}` }}>
                              <span />
                              <span>Field</span>
                              <span style={{ textAlign:"right" }}>{isMetric ? "ha" : "Ac"}</span>
                              <span style={{ textAlign:"center" }}>Date</span>
                              <span style={{ textAlign:"center" }}>Wind</span>
                              <span style={{ textAlign:"center" }}>{tempLabel(isMetric)}</span>
                            </div>
                            {rows}
                          </div>
                        ) : (
                          <table style={{ width:"100%", borderCollapse:"collapse", background: theme.card, borderRadius:12, overflow:"hidden", boxShadow:`0 0 0 1px ${theme.line}` }}>
                            <thead>
                              <tr>{["Field", isMetric ? "Hectares" : "Acres", "App. Date", `Wind (${windSpeedLabel(isMetric)})`, `Temp (${tempLabel(isMetric)})`].map((h, hi) => (
                                <th key={h} style={{ ...th, padding:"8px", textAlign: hi === 0 ? "left" : "right", paddingLeft: hi === 0 ? 12 : 8 }}>{h}</th>
                              ))}</tr>
                            </thead>
                            <tbody>{rows}</tbody>
                          </table>
                        );
                      })()}
                      </div>
                      <div>

                      {/* Chemicals */}
                      {t.chemicals.length > 0 && (
                        <>
                          <div style={{ fontSize:10, fontWeight:700, letterSpacing:"0.08em", color: theme.mut, marginBottom:3, display:"flex", alignItems:"center", gap:7 }}>
                            TANK MIX
                            {!isViewer && (
                              <CostButton theme={theme} lines={costLines(t.chemicals, chemicals)} isMetric={isMetric}
                                acresPerLoad={calcTotals({ ...t, ratePerAcre: 0 }).acreLoadsRaw} totalAcres={parseFloat(t.totalAcres) || 0}
                                spotLessPct={isTargetZone(t) ? parseFloat(t.targetZonePct) : 0} />
                            )}
                          </div>
                            <div style={{ marginBottom:14 }}>
                              {t.chemicals.map((c,i) => (
                                <div key={i} style={{ display:"flex", alignItems:"baseline", justifyContent:"space-between", gap:10, padding:"6px 0", borderBottom:`1px solid ${theme.divider}` }}>
                                  <span style={{ fontSize:13, fontWeight:600, color: theme.ink, minWidth:0 }}>{c.name}</span>
                                  <span style={{ flexShrink:0, whiteSpace:"nowrap" }}>
                                    <span style={{ fontFamily:"'Space Grotesk',monospace", fontSize:13, fontWeight:700, color: theme.ink }}>{c.ratePerAcre ? parseFloat(c.ratePerAcre).toFixed(2) : "—"}</span>
                                    <span style={{ fontSize:11.5, color: theme.mut, marginLeft:4 }}>{c.unit}/ac</span>
                                  </span>
                                </div>
                              ))}
                            </div>
                        </>
                      )}

                      {t.notes && (
                        <div style={{
                          fontSize:13, color: theme.ink2, lineHeight:1.45, background: isMobile ? theme.fill : theme.card,
                          border: isMobile ? "none" : `1px solid ${theme.line}`,
                          borderRadius:10, padding:"9px 11px", marginBottom:14,
                        }}>
                          {!isMobile && <div style={{ fontSize:10, fontWeight:700, letterSpacing:"0.08em", color: theme.mut, marginBottom:3 }}>NOTES</div>}
                          {t.notes}
                        </div>
                      )}
                      {attachmentList(t.attachments).length > 0 && (
                        <div style={{ marginBottom:14 }}>
                          {!isMobile && <div style={{ fontSize:10, fontWeight:700, letterSpacing:"0.08em", color: theme.mut }}>PHOTOS & MAPS</div>}
                          <AttachmentStrip items={attachmentList(t.attachments)} theme={theme} />
                        </div>
                      )}
                      </div>
                      </div>

                      {/* Actions */}
                      <div style={isMobile ? { display:"flex", gap:8 } : { display:"flex", justifyContent:"flex-start", gap:8, flexWrap:"wrap", alignItems:"stretch" }}>
                        <button onClick={() => {
                          setForm({
                            ...blank(),
                            crop:        t.crop || "",
                            targetPest:  Array.isArray(t.targetPest) ? t.targetPest : [],
                            tankSize:    t.tankSize || "",
                            pressure:    t.pressure || "",
                            galPerAcre:  t.galPerAcre || "",
                            targetZone:  !!t.targetZone,
                            targetZonePct: t.targetZonePct || "28",
                            acresPerHour: t.acresPerHour || 75,
                            equipmentType: t.equipmentType || "",
                            licensedApplicant: t.licensedApplicant || "",
                            nonLicensedApplicant: t.nonLicensedApplicant || "",
                            chemRows: (t.chemicals || []).filter(c => c.name).map(c => ({
                              id: crypto.randomUUID(),
                              chemId: chemicals.find(x => x.name === c.name)?.id || "",
                              ratePerAcre: c.ratePerAcre,
                              inputMode: c.inputMode || "rate",
                              galPerTank: c.galPerTank || "",
                              roundQtrGal: c.roundQtrGal || false,
                              jug2_5gal: c.jug2_5gal || false,
                            })),
                          });
                          setManualTank(!tankPresets.map(String).includes(String(t.tankSize)));
                          setEditingId(null);
                          setExpandedTicket(null);
                          setCalcTicketId(null);
                          setView("form");
                        }} style={{
                          flex: isMobile ? 1 : "none", padding: isMobile ? 11 : "9px 18px", borderRadius:11, border:`1.5px solid ${theme.inputLine}`,
                          background: theme.card, color: theme.onGreen, fontSize:13, fontWeight:700, cursor:"pointer", fontFamily:"inherit",
                        }}>Copy mix</button>
                        <button onClick={() => {
                          printTicket(
                            t,
                            chemicals,
                            parseFloat(t.totalAcres) || 0,
                            t.fieldSchedule || buildFieldSchedule(t.selectedFields || [], t.timeStart),
                            currentOrg?.name,
                            isMetric
                          );
                        }} style={{
                          flex: isMobile ? 1 : "none", padding: isMobile ? 11 : "9px 20px", borderRadius:11, border:"none", cursor:"pointer",
                          background: theme.btnDark, color:"#fff", fontSize:13, fontWeight:700, fontFamily:"inherit",
                        }}>Print</button>
                        <button onClick={() => {
                          setForm({
                            ...t,
                            targetPest: Array.isArray(t.targetPest) ? t.targetPest : [],
                            chemRows: t.chemicals.map(c => ({
                              id: crypto.randomUUID(),
                              chemId: chemicals.find(x=>x.name===c.name)?.id || "",
                              ratePerAcre: c.ratePerAcre,
                              inputMode: c.inputMode || "rate",
                              galPerTank: c.galPerTank || "",
                              roundQtrGal: c.roundQtrGal || false,
                              jug2_5gal: c.jug2_5gal || false,
                            }))
                          });
                          setEditingId(t.id);
                          setManualTank(!tankPresets.map(String).includes(String(t.tankSize)));
                          setAcresOverride("");
                          setShowAcresInput(false);
                          setManualGpa(false);
                          setExpandedTicket(null);
                          setCalcTicketId(null);
                          setView("form");
                        }} style={{
                          flex: isMobile ? 1 : "none", padding: isMobile ? 11 : "9px 22px", borderRadius:11, cursor:"pointer", fontFamily:"inherit",
                          border: isMobile ? `1.5px solid ${theme.inputLine}` : "none",
                          background: isMobile ? theme.card : theme.green, color: isMobile ? theme.ink : "#fff", fontSize:13, fontWeight:700,
                        }}>Edit</button>
                        <button
                          onClick={() => setCalcTicketId(t.id)}
                          title="Partial load calculator"
                          aria-label="Partial load calculator"
                          style={{
                            background: theme.tintGreen, color: theme.onGreen, border:"none", borderRadius:11,
                            cursor:"pointer", width: isMobile ? 44 : 40, minHeight: isMobile ? 44 : 38, alignSelf:"stretch",
                            display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, padding:0
                          }}>
                          {/* Inline SVG: 🖩 (U+1F5A9) renders as tofu on iOS/Android and 🧮 is an abacus */}
                          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="4" y="2" width="16" height="20" rx="2" />
                            <line x1="8" y1="6" x2="16" y2="6" />
                            <line x1="8" y1="11" x2="8" y2="11" />
                            <line x1="12" y1="11" x2="12" y2="11" />
                            <line x1="16" y1="11" x2="16" y2="11" />
                            <line x1="8" y1="15" x2="8" y2="15" />
                            <line x1="12" y1="15" x2="12" y2="15" />
                            <line x1="16" y1="15" x2="16" y2="18" />
                            <line x1="8" y1="18" x2="12" y2="18" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
                  </div>}
                </>
              );
            })()}
          </div>
        )}

        {view === "fieldMgr" && (
          <div>
            {/* Always-mounted file inputs so mobile sheet can trigger them */}
            <input ref={fmFileRef} type="file" accept=".zip" style={{ display:"none" }} onChange={e => handleFmZip(e.target.files[0])} />
            <input ref={fieldFileRef} type="file" accept=".csv,.txt" onChange={handleFieldCSV} style={{ display:"none" }}/>
            {/* The combined box above browses with this one; the two single-purpose
                inputs stay for the mobile chips and the empty state, which already
                know which kind of file they're asking for. */}
            <input ref={fieldImportRef} type="file" accept=".zip,.shp,.dbf,.csv,.txt" style={{ display:"none" }}
              onChange={e => { handleFieldImportFile(e.target.files[0]); e.target.value = ""; }} />

            {/* Mobile: collapsed entry point */}
            {isMobile && isOwner && (
              <button onClick={() => { setAddFieldOpen(true); setAddFieldMode(null); }} style={{
                width:"100%", border:`1.5px dashed ${theme.dash}`, borderRadius:13, padding:13,
                background: theme.card, color: theme.onGreen, fontSize:14, fontWeight:800, cursor:"pointer", marginBottom:13,
              }}>+ Add field</button>
            )}

            {/* Mobile: bottom sheet */}
            {isMobile && addFieldOpen && (
              <div style={{ position:"fixed", inset:0, zIndex:200, display:"flex", flexDirection:"column", justifyContent:"flex-end" }}>
                <div onClick={() => setAddFieldOpen(false)} style={{ position:"absolute", inset:0, background:"rgba(10,20,14,0.45)" }} />
                <div style={{ position:"relative", background: theme.canvas, borderRadius:"26px 26px 0 0", padding:"16px 16px 90px", boxShadow:"0 -12px 40px rgba(0,0,0,0.28)", maxHeight:"85vh", overflowY:"auto" }}>
                  <div style={{ width:40, height:4, borderRadius:999, background: theme.dash, margin:"0 auto 14px" }} />

                  {addFieldMode === null && (<>
                    <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:18 }}>
                      <div style={{ fontSize:19, fontWeight:800, color: theme.ink }}>Add field</div>
                      <button onClick={() => setAddFieldOpen(false)} style={{ background: theme.fill, border:"none", width:32, height:32, borderRadius:10, color: theme.ink2, fontSize:19, lineHeight:1, cursor:"pointer" }}>×</button>
                    </div>
                    {[
                      ["🗺", "Import boundaries", "Shapefile .zip", () => { setAddFieldMode("shape"); setTimeout(() => fmFileRef.current?.click(), 50); }],
                      ["📄", "Import from CSV",  "Any CSV or spreadsheet export", () => { setAddFieldMode("csv"); setTimeout(() => fieldFileRef.current?.click(), 50); }],
                      ["✏️", "Add manually",     "Enter field details by hand",   () => setAddFieldMode("manual")],
                    ].map(([icon, title, sub, onPress]) => (
                      <button key={title} onClick={onPress} style={{
                        width:"100%", background: theme.card, border:`1px solid ${theme.line}`, borderRadius:14,
                        padding:"14px 16px", cursor:"pointer", display:"flex", alignItems:"center", gap:14, marginBottom:9, textAlign:"left",
                      }}>
                        <span style={{ fontSize:22, width:36, textAlign:"center" }}>{icon}</span>
                        <div>
                          <div style={{ fontSize:14, fontWeight:700, color: theme.ink }}>{title}</div>
                          <div style={{ fontSize:12, color: theme.mut }}>{sub}</div>
                        </div>
                      </button>
                    ))}
                  </>)}

                  {addFieldMode === "shape" && (
                    <div>
                      <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:16 }}>
                        <button onClick={() => { setAddFieldMode(null); setFmStage("upload"); setFmParseError(""); }} style={{ background: theme.fill, border:"none", width:32, height:32, borderRadius:10, color: theme.ink2, fontSize:17, cursor:"pointer" }}>←</button>
                        <div style={{ fontSize:19, fontWeight:800, color: theme.ink }}>Import boundaries</div>
                      </div>
                      {fmParsing && <div style={{ color: theme.onGreen, fontWeight:700, textAlign:"center", padding:24 }}>⏳ Parsing shapefile…</div>}
                      {fmParseError && <div style={{ color: theme.red, padding:12, background: theme.fill, borderRadius:10, marginBottom:12 }}>{fmParseError}</div>}
                      {fmStage === "upload" && !fmParsing && (
                        <button onClick={() => fmFileRef.current?.click()} style={{ width:"100%", background: theme.fill, border:`1.5px dashed ${theme.dash}`, borderRadius:13, padding:20, color: theme.ink2, fontSize:14, fontWeight:700, cursor:"pointer" }}>
                          📂 Tap to browse shapefile .zip
                        </button>
                      )}
                      {fmStage === "result" && fmResult && (
                        <div>
                          <div style={{ color: theme.onGreen, fontWeight:700, marginBottom:10 }}>✓ Import complete</div>
                          <div style={{ fontSize:13, color: theme.ink2, marginBottom:16 }}>{fmResult.imported} imported · {fmResult.updated} updated · {fmResult.skipped} skipped</div>
                          <button onClick={() => { setAddFieldOpen(false); setFmStage("upload"); setFmResult(null); }} style={{ width:"100%", background: theme.header, color:"#fff", border:"none", borderRadius:13, padding:14, fontSize:15, fontWeight:700, cursor:"pointer" }}>Done</button>
                        </div>
                      )}
                    </div>
                  )}

                  {addFieldMode === "csv" && (
                    <div>
                      <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:16 }}>
                        <button onClick={() => { setAddFieldMode(null); setCsvStage("idle"); }} style={{ background: theme.fill, border:"none", width:32, height:32, borderRadius:10, color: theme.ink2, fontSize:17, cursor:"pointer" }}>←</button>
                        <div style={{ fontSize:19, fontWeight:800, color: theme.ink }}>Import from CSV</div>
                      </div>
                      {csvStage === "idle" && (
                        <button onClick={() => fieldFileRef.current?.click()} style={{ width:"100%", background: theme.fill, border:`1.5px dashed ${theme.dash}`, borderRadius:13, padding:20, color: theme.ink2, fontSize:14, fontWeight:700, cursor:"pointer" }}>
                          📂 Tap to browse CSV file
                        </button>
                      )}
                      {csvStage !== "idle" && csvStage !== "done" && (
                        <div style={{ color: theme.onGreen, fontWeight:700, textAlign:"center", padding:24 }}>⏳ Processing CSV…</div>
                      )}
                      {csvStage === "done" && (
                        <div>
                          <div style={{ color: theme.onGreen, fontWeight:700, marginBottom:10 }}>✓ Import complete</div>
                          <button onClick={() => { setAddFieldOpen(false); setCsvStage("idle"); }} style={{ marginTop:8, width:"100%", background: theme.header, color:"#fff", border:"none", borderRadius:13, padding:14, fontSize:15, fontWeight:700, cursor:"pointer" }}>Done</button>
                        </div>
                      )}
                    </div>
                  )}

                  {addFieldMode === "manual" && (
                    <div>
                      <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:16 }}>
                        <button onClick={() => setAddFieldMode(null)} style={{ background: theme.fill, border:"none", width:32, height:32, borderRadius:10, color: theme.ink2, fontSize:17, cursor:"pointer" }}>←</button>
                        <div style={{ fontSize:19, fontWeight:800, color: theme.ink }}>New field</div>
                      </div>
                      <div style={{ display:"flex", flexDirection:"column", gap:13, marginBottom:14 }}>
                        <div>
                          <label style={{ ...labelT, marginBottom:5 }}>Field Name</label>
                          <input value={newField.name} onChange={e => setNewField(f=>({...f,name:e.target.value}))} placeholder="e.g. South Field 3" style={inp} autoFocus />
                        </div>
                        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:9 }}>
                          <div>
                            <label style={{ ...labelT, marginBottom:5 }}>Acres</label>
                            <input type="number" value={newField.acres} onChange={e => setNewField(f=>({...f,acres:e.target.value}))} placeholder="0.0" min="0" step="0.1" style={inp} />
                          </div>
                          <div>
                            <label style={{ ...labelT, marginBottom:5 }}>Crop</label>
                            <select value={newField.crop||""} onChange={e => setNewField(f=>({...f,crop:e.target.value,traits:[]}))} style={{ ...inp, fontFamily:"inherit" }}>
                              <option value="">— select —</option>
                              {orgCrops.map(c => <option key={c} value={c}>{c}</option>)}
                            </select>
                          </div>
                        </div>
                        {CROP_TRAITS[newField.crop] && (
                          <div>
                            <label style={{ ...labelT, marginBottom:5 }}>Herbicide Tolerances</label>
                            <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                              {CROP_TRAITS[newField.crop].map(t => (
                                <label key={t.key} style={{ display:"flex", alignItems:"center", gap:4, fontSize:12, cursor:"pointer",
                                  background: (newField.traits||[]).includes(t.key) ? theme.tintBlue : theme.fill,
                                  border:`1px solid ${(newField.traits||[]).includes(t.key) ? theme.blue : "transparent"}`,
                                  borderRadius:7, padding:"4px 9px" }}>
                                  <input type="checkbox" checked={(newField.traits||[]).includes(t.key)}
                                    onChange={e => setNewField(f => ({ ...f, traits: e.target.checked ? [...(f.traits||[]),t.key] : (f.traits||[]).filter(x=>x!==t.key) }))} />
                                  {t.label}
                                </label>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                      <div style={{ display:"flex", gap:9 }}>
                        <button onClick={() => setAddFieldMode(null)} style={{ flex:1, padding:14, borderRadius:13, border:`1.5px solid ${theme.inputLine}`, background: theme.card, color: theme.ink2, fontSize:15, fontWeight:700, cursor:"pointer" }}>Back</button>
                        <button onClick={() => { addManualField(); setAddFieldOpen(false); }} disabled={!newField.name || !newField.acres} style={{
                          flex:1, padding:14, borderRadius:13, border:"none", fontSize:15, fontWeight:700,
                          cursor: (!newField.name || !newField.acres) ? "default" : "pointer",
                          background: (!newField.name || !newField.acres) ? theme.fill : theme.header,
                          color: (!newField.name || !newField.acres) ? theme.mut : "#fff",
                        }}>Save</button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Desktop: full import/add cards. On mobile the bottom sheet only covers picking
                a file — once an import reaches column mapping / review, its card shows here
                (the sheet closes itself; see the effect next to handleFmZip). */}
            {(!isMobile || fmStage !== "upload" || csvStage !== "idle") && (<>
            {/* ── FarmMobile Shapefile Importer ─────────────────────────────── */}
            {(!isMobile || fmStage !== "upload") && (() => {
              const resetFm = () => {
                setFmStage("upload"); setFmFeatures([]); setFmMatches({});
                setFmParseError(""); setFmImportError(""); setFmResult(null);
                setFmAvailCols([]); setFmColMap({ nameCol:"", idCol:"", farmCol:"", cropCol:"" });
              };

              // Normalize mapped columns → standard names, then run matching → go to review
              const confirmMapping = () => {
                const normalized = fmFeatures.map((feat, i) => {
                  const p = feat.properties || {};
                  return {
                    ...feat,
                    properties: {
                      ...p,
                      FLD_FMID:   fmColMap.idCol   ? String(p[fmColMap.idCol]   ?? `_idx_${i}`) : `_idx_${i}`,
                      FLD_NM:     String(p[fmColMap.nameCol] || `Feature ${i+1}`),
                      FARM_NM:    fmColMap.farmCol  ? String(p[fmColMap.farmCol]  ?? "") : "",
                      CROP_CYCLE: fmColMap.cropCol  ? String(p[fmColMap.cropCol]  ?? "") : "",
                    }
                  };
                });
                setFmFeatures(normalized);
                const ms = {};
                normalized.forEach(feat => {
                  const fmid = feat.properties.FLD_FMID;
                  const name = feat.properties.FLD_NM;
                  if (!fmid) return;
                  const byName = fieldLibrary.find(f => f.name.toLowerCase() === name.toLowerCase());
                  if (byName) { ms[fmid] = { status:"auto", fieldId: byName.id, confirmed: true }; return; }
                  let best = null, bestScore = 0;
                  fieldLibrary.forEach(f => { const s = fmSimilarity(name, f.name); if (s > bestScore) { bestScore = s; best = f; } });
                  ms[fmid] = best && bestScore >= 0.8
                    ? { status:"suggested", fieldId: best.id, confirmed: false }
                    : { status:"unmatched", fieldId: "__new__", confirmed: false };
                });
                setFmMatches(ms);
                setFmStage("review");
              };

              const handleMapAssign = (fmid, fieldId) => {
                setFmMatches(prev => ({
                  ...prev,
                  [fmid]: {
                    ...prev[fmid],
                    fieldId,
                    confirmed: !!fieldId,
                    status: fieldId === "__new__" ? "unmatched" : "suggested",
                  }
                }));
              };

              const runImport = async (forceCreateRemaining) => {
                setFmImporting(true); setFmImportError("");
                const resultRows = [];
                let updated = 0, created = 0;
                for (const feat of fmFeatures) {
                  const fmid = feat.properties?.FLD_FMID;
                  const m = fmMatches[fmid];
                  if (!m) continue;
                  const fieldId = m.fieldId;
                  const geojson = JSON.stringify(feat.geometry);

                  if (fieldId === "__new__" || (!fieldId && forceCreateRemaining)) {
                    if (!fieldId && !forceCreateRemaining) continue;
                    const { error } = await supabase.rpc("create_field_with_boundary", {
                      p_fmid:    fmid,
                      p_name:    feat.properties.FLD_NM,
                      p_geojson: geojson,
                      p_org_id:  currentOrg?.id,
                      p_user_id: session.user.id,
                    });
                    if (error) {
                      setFmImportError(`Error creating "${feat.properties.FLD_NM}": ${error.message}`);
                      setFmImporting(false); return;
                    }
                    created++;
                    resultRows.push({ name: feat.properties.FLD_NM, outcome: "Created new field" });
                  } else if (fieldId) {
                    const existing = fieldLibrary.find(f => f.id === fieldId);
                    if (!existing) continue;
                    if (fmFillMissingOnly && existing.boundary_geojson) {
                      resultRows.push({ name: existing.name, outcome: "Skipped — already has boundary" });
                      continue;
                    }
                    const { error } = await supabase.rpc("update_field_boundary", {
                      p_id:      existing.id,
                      p_fmid:    fmid,
                      p_geojson: geojson,
                      p_org_id:  currentOrg?.id,
                    });
                    if (error) {
                      setFmImportError(`Error updating "${existing.name}": ${error.message}`);
                      setFmImporting(false); return;
                    }
                    updated++;
                    resultRows.push({ name: existing.name, outcome: "Boundary added" });
                  }
                }
                // Refresh field library
                const { data: refreshed } = await supabase.from("fields").select("*, boundary_geojson").order("name");
                if (refreshed) setFieldLibrary(refreshed.map(x => ({ ...x, traits: x.traits || [] })));
                setFmResult({ updated, created, rows: resultRows });
                setFmStage("result");
                setFmImporting(false);
              };

              const autoCount     = Object.values(fmMatches).filter(m => m.status === "auto").length;
              const suggestedCount= Object.values(fmMatches).filter(m => m.status === "suggested").length;
              const unmatchedCount= Object.values(fmMatches).filter(m => m.status === "unmatched").length;
              const unconfirmed   = Object.values(fmMatches).filter(m => m.status === "suggested" && !m.confirmed).length;

              return (
                <div style={{...cardT, padding: isMobile ? "10px 10px" : "18px 20px"}}>
                  <div style={sectionTitleT}>Import Fields</div>

                  {/* Stage 1: Upload */}
                  {fmStage === "upload" && (
                    <div>
                      <div
                        onDragOver={e => e.preventDefault()}
                        onDrop={e => { e.preventDefault(); handleFieldImportFile(e.dataTransfer.files[0]); }}
                        style={{ border:`2px dashed ${theme.dash}`, borderRadius:14, padding:"30px 20px",
                          textAlign:"center", color: theme.mut, marginBottom:4, background: theme.fieldTint, cursor:"pointer",
                          display:"flex", flexDirection:"column", alignItems:"center", gap:6 }}
                        onClick={() => fieldImportRef.current.click()}
                      >
                        {fmParsing ? (
                          <span style={{ color: theme.onGreen, fontWeight:600 }}>⏳ Parsing shapefile…</span>
                        ) : (
                          <>
                            <div style={{ width:56, height:56, borderRadius:16, background: theme.tintGreen, color: theme.onGreen, display:"flex", alignItems:"center", justifyContent:"center", marginBottom:4 }}>
                              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4M8 8l4-4 4 4"/><path d="M4 14v4a2 2 0 002 2h12a2 2 0 002-2v-4"/></svg>
                            </div>
                            <div style={{ fontSize:16, fontWeight:800, color: theme.ink }}>Drag &amp; drop to import</div>
                            <div style={{ fontSize:13, color: theme.ink2, maxWidth:440 }}>
                              A zipped <b>shapefile</b> (.zip with .shp / .dbf) brings boundaries and acreage across.
                              A <b>CSV</b> or spreadsheet export needs only a column of field names — acres, crop, lat
                              and long are picked up if they're there. Drop either one, or click to browse.
                            </div>
                            <div style={{ display:"flex", gap:7, marginTop:4 }}>
                              {[".zip", ".shp", ".dbf", ".csv"].map(x => (
                                <span key={x} style={{ background: theme.card, border:`1px solid ${theme.line}`, color: theme.ink2, borderRadius:7, padding:"3px 9px", fontSize:11, fontWeight:700 }}>{x}</span>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                      {fmParseError && <div style={{ color: theme.red, fontSize:12, marginTop:6 }}>{fmParseError}</div>}
                    </div>
                  )}

                  {/* Stage 1b: Column Mapping — shown for non-FarmMobile shapefiles */}
                  {fmStage === "mapping" && (
                    <div>
                      <div style={{ ...noteT, marginBottom:14 }}>
                        <strong style={isMobile ? { color: theme.ink } : undefined}>{fmFeatures.length} features found.</strong> We couldn't auto-detect the format.
                        Tell us which column holds each piece of data.
                      </div>

                      {[
                        { key:"nameCol", label:"Field Name", required:true,  hint:"The column that holds each field's name" },
                        { key:"idCol",   label:"Unique ID",  required:false, hint:"Optional — improves matching accuracy" },
                        { key:"farmCol", label:"Farm Name",  required:false, hint:"Display only" },
                        { key:"cropCol", label:"Crop / Year",required:false, hint:"Display only" },
                      ].map(({ key, label, required, hint }) => (
                        <div key={key} style={{ marginBottom:12 }}>
                          {isMobile ? (
                            <label style={{ ...labelT, marginBottom:5 }}>
                              {label}{required && <span style={{ color: theme.red }}> *</span>}
                              <span style={{ display:"block", fontWeight:500, textTransform:"none", letterSpacing:0, fontSize:11.5, marginTop:1 }}>{hint}</span>
                            </label>
                          ) : (
                          <label style={{ ...labelT, fontSize:12 }}>
                            {label}{required && <span style={{ color: theme.red }}> *</span>}
                            <span style={{ fontWeight:400, color: theme.mut, marginLeft:6 }}>{hint}</span>
                          </label>
                          )}
                          <select value={fmColMap[key]} onChange={e => setFmColMap(m => ({ ...m, [key]: e.target.value }))}
                            style={isMobile ? sel : { ...inp, fontSize:13, width:"100%", maxWidth:320 }}>
                            <option value="">— {required ? "required" : "not used"} —</option>
                            {fmAvailCols.map(col => (
                              <option key={col} value={col}>{col}
                                {fmFeatures[0]?.properties?.[col] != null
                                  ? ` (e.g. "${String(fmFeatures[0].properties[col]).slice(0,30)}")`
                                  : ""
                                }
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}

                      {/* Preview first 3 features with current mapping */}
                      {fmColMap.nameCol && isMobile && (
                        <div style={{ marginBottom:14 }}>
                          <div style={{ ...labelT, marginBottom:6 }}>Preview — first 3 features</div>
                          <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
                            {fmFeatures.slice(0,3).map((feat,i) => {
                              const p = feat.properties || {};
                              const sub = [fmColMap.farmCol && p[fmColMap.farmCol], fmColMap.cropCol && p[fmColMap.cropCol]].filter(Boolean).join(" · ");
                              return (
                                <div key={i} style={{ background: theme.fill, borderRadius:10, padding:"9px 11px" }}>
                                  <div style={{ fontSize:14, fontWeight:700, color: theme.ink }}>{p[fmColMap.nameCol] || "—"}</div>
                                  <div style={{ fontSize:11.5, color: theme.mut }}>
                                    {sub || "No farm / crop"} · ID <span style={{ fontFamily:"'Space Grotesk',monospace" }}>{fmColMap.idCol ? p[fmColMap.idCol] : "auto"}</span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      {fmColMap.nameCol && !isMobile && (
                        <div style={{ marginBottom:14 }}>
                          <div style={{ fontSize:11, fontWeight:700, color: theme.ink2, marginBottom:4 }}>Preview (first 3 features):</div>
                          <div style={{ overflowX:"auto" }}>
                            <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
                              <thead>
                                <tr>{["Field Name","Farm","Crop/Year","ID"].map(h => (
                                  <th key={h} style={{ ...th, fontSize:10 }}>{h}</th>
                                ))}</tr>
                              </thead>
                              <tbody>
                                {fmFeatures.slice(0,3).map((feat,i) => {
                                  const p = feat.properties || {};
                                  return (
                                    <tr key={i} style={{ borderBottom:`1px solid ${theme.divider}` }}>
                                      <td style={td}>{fmColMap.nameCol ? p[fmColMap.nameCol] : "—"}</td>
                                      <td style={td}>{fmColMap.farmCol ? p[fmColMap.farmCol] : "—"}</td>
                                      <td style={td}>{fmColMap.cropCol ? p[fmColMap.cropCol] : "—"}</td>
                                      <td style={{ ...td, color: theme.mut, fontSize:10 }}>{fmColMap.idCol ? p[fmColMap.idCol] : "(auto)"}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      <div style={{ display:"flex", gap:8 }}>
                        <button
                          disabled={!fmColMap.nameCol}
                          onClick={confirmMapping}
                          style={{ ...addBtnT(!!fmColMap.nameCol), flex:1, minHeight:46, fontSize:14 }}>
                          Continue to Review →
                        </button>
                        <button onClick={resetFm}
                          style={{ ...softBtnT, minHeight:46 }}>
                          Start Over
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Stage 2: Review */}
                  {fmStage === "review" && (
                    <div>
                      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", gap:8, marginBottom:10 }}>
                        {isMobile ? (
                          <div style={{ width:"100%" }}>
                            <div style={{ fontSize:13, color: theme.ink2, marginBottom:7 }}><strong style={{ color: theme.ink }}>{fmFeatures.length}</strong> fields found</div>
                            <div style={{ display:"flex", gap:5, flexWrap:"wrap" }}>
                              <span style={badgeT(theme.tintGreen, theme.onGreen)}>{autoCount} auto-matched</span>
                              <span style={badgeT(theme.tintAmber, theme.amber)}>{suggestedCount} suggested</span>
                              <span style={badgeT(theme.tintRed, theme.red)}>{unmatchedCount} unmatched</span>
                            </div>
                          </div>
                        ) : (
                        <div style={{ fontSize:12, color: theme.ink2 }}>
                          <strong>{fmFeatures.length}</strong> fields found ·{" "}
                          <span style={{ color: theme.onGreen, fontWeight:700 }}>{autoCount} auto-matched</span> ·{" "}
                          <span style={{ color: theme.amber, fontWeight:700 }}>{suggestedCount} suggested</span> ·{" "}
                          <span style={{ color: theme.red, fontWeight:700 }}>{unmatchedCount} unmatched</span>
                        </div>
                        )}
                        <div style={isMobile ? { display:"flex", background: theme.fill, borderRadius:10, padding:3, gap:2 } : { display:"flex", gap:2 }}>
                          {["Table","Map"].map(mode => (
                            <button key={mode}
                              onClick={() => setFmReviewMode(mode.toLowerCase())}
                              style={{
                                padding:"5px 14px", fontSize:12.5, fontWeight:700, cursor:"pointer", border:"none", borderRadius:8, fontFamily:"inherit",
                                background: fmReviewMode === mode.toLowerCase() ? theme.card : "transparent",
                                color:      fmReviewMode === mode.toLowerCase() ? theme.ink : theme.mut,
                                boxShadow:  fmReviewMode === mode.toLowerCase() ? "0 1px 4px rgba(0,0,0,0.15)" : "none",
                              }}
                            >{mode}</button>
                          ))}
                        </div>
                      </div>

                      {fmReviewMode === "map" && (
                        <div style={{ marginBottom:10 }}>
                          <BoundaryAssignMap
                            features={fmFeatures}
                            matches={fmMatches}
                            fieldLibrary={fieldLibrary}
                            onAssign={handleMapAssign}
                          />
                        </div>
                      )}

                      {fmReviewMode === "table" && (() => {
                        // One entry per shapefile feature: a table row on desktop, a card on mobile.
                        const rows = fmFeatures.map((feat, idx) => {
                          const p    = feat.properties || {};
                          const fmid = p.FLD_FMID;
                          const m    = fmMatches[fmid] || {};
                          const isAuto      = m.status === "auto";
                          const isSuggested = m.status === "suggested";
                          const isUnmatched = m.status === "unmatched";
                          const isNew       = m.fieldId === "__new__";

                          const badgeStyle = isMobile
                            ? (isAuto ? badgeT(theme.tintGreen, theme.onGreen)
                              : isSuggested && !isNew ? badgeT(theme.tintAmber, theme.amber)
                              : isNew ? badgeT(theme.tintBlue, theme.blue)
                              : badgeT(theme.tintRed, theme.red))
                            : isAuto
                            ? { background: theme.tintGreen, color: theme.onGreen, borderRadius:4, padding:"1px 7px", fontSize:10, fontWeight:700 }
                            : isSuggested && !isNew
                            ? { background: theme.tintAmber, color: theme.amber, borderRadius:4, padding:"1px 7px", fontSize:10, fontWeight:700 }
                            : isNew
                            ? { background: theme.tintBlue, color: theme.blue, borderRadius:4, padding:"1px 7px", fontSize:10, fontWeight:700 }
                            : { background: theme.tintRed, color: theme.red, borderRadius:4, padding:"1px 7px", fontSize:10, fontWeight:700 };

                          const badgeLabel = isAuto ? "Auto" : isNew ? "New" : isSuggested ? "Suggested" : "Unmatched";

                          const matchedField = fieldLibrary.find(f => f.id === m.fieldId);
                          const hasBoundary  = !!matchedField?.boundary_geojson;
                          const willSkip     = fmFillMissingOnly && hasBoundary && !isNew && m.fieldId;

                          // "Your field" search-and-pick — shared by the table cell and the mobile card.
                          const picker = (() => {
                            const isOpen = fmDropState?.fmid === fmid;
                            const displayName = matchedField?.name || (m.fieldId === "__new__" ? "＋ New field" : "");
                            const dropResults = fieldLibrary
                              .filter(f => !fmDropState?.search || f.name.toLowerCase().includes(fmDropState.search.toLowerCase()))
                              .slice(0, 18);
                            return (
                              <div style={{ position:"relative" }}>
                                <input
                                  value={isOpen ? (fmDropState.search ?? "") : displayName}
                                  onChange={e => setFmDropState({ fmid, search: e.target.value })}
                                  onFocus={() => { if (!isOpen) setFmDropState({ fmid, search: "" }); }}
                                  placeholder="— type to search —"
                                  style={{ ...inp, padding:"8px 10px", color: displayName ? theme.ink : theme.mut }}
                                />
                                {isOpen && (
                                  <>
                                    <div style={{ position:"fixed", inset:0, zIndex:198 }} onClick={() => setFmDropState(null)} />
                                    <div style={{
                                      position:"absolute", top:"100%", left:0, right:0, marginTop:4, zIndex:199,
                                      background: theme.card, border:`1px solid ${theme.line}`, borderRadius:12,
                                      boxShadow:"0 8px 24px rgba(0,0,0,0.18)", maxHeight:240, overflowY:"auto"
                                    }}>
                                      {dropResults.map(f => {
                                        const on = matchedField?.id === f.id;
                                        const hover = theme.fill;
                                        return (
                                        <div key={f.id}
                                          onClick={() => {
                                            setFmMatches(prev => ({ ...prev, [fmid]: { ...prev[fmid], fieldId: f.id, confirmed: true, status: prev[fmid]?.status === "auto" ? "auto" : "suggested" } }));
                                            setFmDropState(null);
                                          }}
                                          style={{ padding: isMobile ? "11px 12px" : "6px 10px", cursor:"pointer", fontSize: isMobile ? 14 : 12,
                                            borderBottom: `1px solid ${theme.divider}`, color: isMobile ? theme.ink : undefined,
                                            display:"flex", justifyContent:"space-between", alignItems:"center",
                                            background: on ? (theme.tintGreen) : "transparent" }}
                                          onMouseEnter={e => { if (!on) e.currentTarget.style.background = hover; }}
                                          onMouseLeave={e => { if (!on) e.currentTarget.style.background="transparent"; }}
                                        >
                                          <span style={{ fontWeight: on ? 700 : 400 }}>{f.name}</span>
                                          <span style={{ color: theme.mut, fontSize:11, whiteSpace:"nowrap", marginLeft:8 }}>
                                            {f.crop && <span style={{ ...badgeT(theme.tintGreen, theme.onGreen), fontSize:10, padding:"1px 5px", marginRight:4 }}>{f.crop}</span>}
                                            {parseFloat(f.acres||0).toFixed(1)} ac
                                          </span>
                                        </div>
                                        );
                                      })}
                                      {dropResults.length === 0 && <div style={{ padding:"8px 10px", fontSize:12, color: theme.mut }}>No fields found</div>}
                                      <div
                                        onClick={() => {
                                          setFmMatches(prev => ({ ...prev, [fmid]: { ...prev[fmid], fieldId:"__new__", confirmed:true, status:"unmatched" } }));
                                          setFmDropState(null);
                                        }}
                                        style={{ padding: isMobile ? "11px 12px" : "6px 10px", cursor:"pointer", fontSize: isMobile ? 14 : 12, color: theme.blue, fontWeight:600, borderTop: `1px solid ${theme.line}` }}
                                        onMouseEnter={e => e.currentTarget.style.background = theme.tintBlue}
                                        onMouseLeave={e => e.currentTarget.style.background="transparent"}
                                      >＋ Create as new field</div>
                                    </div>
                                  </>
                                )}
                              </div>
                            );
                          })();

                          const boundary = willSkip
                            ? <span style={{ fontSize: isMobile ? 11 : 10, color: theme.mut, fontStyle:"italic" }}>skip</span>
                            : hasBoundary
                              ? <span style={badgeT(theme.tintAmber, theme.amber)}>replace</span>
                              : <span style={badgeT(theme.tintGreen, theme.onGreen)}>add</span>;

                          if (isMobile) {
                            const sub = [p.FARM_NM, p.CROP_CYCLE].filter(Boolean).join(" · ");
                            return (
                              <div key={fmid || idx} style={{ background: theme.card, border:`1px solid ${isSuggested && !m.confirmed ? theme.amber : theme.line}`, borderRadius:14, padding:"11px 12px", opacity: willSkip ? 0.5 : 1 }}>
                                <div style={{ display:"flex", alignItems:"flex-start", gap:8, marginBottom:8 }}>
                                  <div style={{ flex:1, minWidth:0 }}>
                                    <div style={{ fontSize:14, fontWeight:700, color: theme.ink }}>{p.FLD_NM}</div>
                                    {sub && <div style={{ fontSize:11.5, color: theme.mut }}>{sub}</div>}
                                  </div>
                                  <span style={badgeStyle}>{badgeLabel}</span>
                                </div>
                                <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                                  <div style={{ flex:1, minWidth:0 }}>{picker}</div>
                                  <div style={{ flexShrink:0 }}>{boundary}</div>
                                </div>
                              </div>
                            );
                          }
                          return (
                            <tr key={fmid || idx} style={{ borderBottom:`1px solid ${theme.divider}`, opacity: willSkip ? 0.45 : 1 }}>
                              <td style={td}>{p.FLD_NM}</td>
                              <td style={td}>{p.FARM_NM || "—"}</td>
                              <td style={td}>{p.CROP_CYCLE || "—"}</td>
                              <td style={td}><span style={badgeStyle}>{badgeLabel}</span></td>
                              <td style={{ ...td, position:"relative", minWidth:160 }}>{picker}</td>
                              <td style={td}>{boundary}</td>
                            </tr>
                          );
                        });
                        return isMobile ? (
                          <div style={{ display:"flex", flexDirection:"column", gap:8, marginBottom:12 }}>{rows}</div>
                        ) : (
                          <div style={{ overflowX:"auto", marginBottom:10 }}>
                            <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
                              <thead>
                                <tr>
                                  {["Shapefile Field","Farm","Crop Year","Status","Your Field","Boundary"].map(h => (
                                    <th key={h} style={th}>{h}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>{rows}</tbody>
                            </table>
                          </div>
                        );
                      })()}

                      {(() => {
                        const skipCount = Object.values(fmMatches).filter(m => {
                          const f = fieldLibrary.find(x => x.id === m.fieldId);
                          return fmFillMissingOnly && f?.boundary_geojson && m.fieldId !== "__new__" && m.fieldId;
                        }).length;
                        return (
                          <div style={{ display:"flex", alignItems:"center", gap: isMobile ? 6 : 16, marginBottom: isMobile ? 10 : 8, flexWrap:"wrap" }}>
                            <label style={toggleCardT(fmFillMissingOnly, theme.green, theme.tintGreen, { width:"100%", boxSizing:"border-box", fontSize:13, fontWeight:600, color: theme.ink })}>
                              <input
                                type="checkbox"
                                checked={fmFillMissingOnly}
                                onChange={e => setFmFillMissingOnly(e.target.checked)}
                                style={isMobile ? { width:18, height:18, margin:0, accentColor: theme.green, flexShrink:0 } : undefined}
                              />
                              Fill missing only — skip fields that already have a boundary
                            </label>
                            {fmFillMissingOnly && skipCount > 0 && (
                              <span style={{ fontSize:11, color: theme.mut }}>{skipCount} field{skipCount !== 1 ? "s" : ""} will be skipped</span>
                            )}
                          </div>
                        );
                      })()}
                      {unconfirmed > 0 && (
                        <div style={{ fontSize:12.5, fontWeight:600, color: theme.amber, background: theme.tintAmber, borderRadius:10, padding:"9px 12px", marginBottom:10 }}>
                          ⚠ Review {unconfirmed} {isMobile ? "amber-outlined card" : "yellow row"}{unconfirmed !== 1 ? "s" : ""} before importing
                        </div>
                      )}
                      {fmImportError && <div style={{ color: theme.red, fontSize: isMobile ? 13 : 12, marginBottom:8 }}>{fmImportError}</div>}

                      <div style={isMobile ? { display:"flex", flexDirection:"column", gap:8 } : { display:"flex", gap:8, flexWrap:"wrap", alignItems:"center" }}>
                        <button
                          disabled={fmImporting || unconfirmed > 0}
                          onClick={() => runImport(false)}
                          style={{ ...addBtnT(!(fmImporting || unconfirmed > 0)), minHeight:46, fontSize:14 }}
                        >
                          {fmImporting ? "Importing…" : "Import Matched & Confirmed"}
                        </button>
                        <button
                          disabled={fmImporting}
                          onClick={() => runImport(true)}
                          style={{ ...softBtnT, minHeight:46, fontSize:14, background: theme.tintBlue, color: theme.blue, opacity: fmImporting ? 0.6 : 1, cursor: fmImporting ? "not-allowed" : "pointer" }}
                        >
                          Import All + Create Remaining
                        </button>
                        <button onClick={resetFm}
                          style={{ ...softBtnT, minHeight:42 }}>
                          Start Over
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Stage 3: Result */}
                  {fmStage === "result" && fmResult && (
                    <div>
                      <div style={{ marginBottom:12 }}>
                        <div style={{ color: theme.onGreen, fontWeight:700, fontSize: isMobile ? 14 : 13 }}>✓ {fmResult.updated} boundaries imported to existing fields</div>
                        <div style={{ color: theme.blue, fontWeight:700, fontSize: isMobile ? 14 : 13 }}>✓ {fmResult.created} new fields created</div>
                      </div>
                      {isMobile ? (
                        <div style={{ background: theme.fill, borderRadius:12, marginBottom:12, maxHeight:320, overflowY:"auto" }}>
                          {fmResult.rows.map((r, i) => (
                            <div key={i} style={{ display:"flex", justifyContent:"space-between", gap:10, padding:"9px 12px", borderTop: i ? `1px solid ${theme.divider}` : "none", fontSize:13 }}>
                              <span style={{ color: theme.ink, fontWeight:600, minWidth:0, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{r.name}</span>
                              <span style={{ color: r.outcome.startsWith("Skipped") ? theme.mut : theme.onGreen, fontSize:12, fontWeight:600, flexShrink:0 }}>{r.outcome}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                      <div style={{ overflowX:"auto", marginBottom:12 }}>
                        <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
                          <thead>
                            <tr>
                              <th style={th}>Field Name</th>
                              <th style={th}>Outcome</th>
                            </tr>
                          </thead>
                          <tbody>
                            {fmResult.rows.map((r, i) => (
                              <tr key={i} style={{ borderBottom:`1px solid ${theme.divider}` }}>
                                <td style={td}>{r.name}</td>
                                <td style={{ ...td, color: theme.onGreen, fontWeight:600 }}>{r.outcome}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      )}
                      <button onClick={resetFm}
                        style={{ ...addBtnT(), width:"100%", minHeight:46, fontSize:14 }}>
                        Done
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Only from the mapping step on: dropping a CSV in the box above is how
                this starts now, so an idle "Import from CSV" card would be the second
                of the two front doors the box replaced. */}
            {csvStage !== "idle" && (
            <div style={{...cardT, padding: isMobile ? "10px 10px" : "18px 20px"}}>
              <div style={sectionTitleT}>Import Fields from CSV</div>

              {csvStage === "mapping" && (
                <div>
                  <div style={{ ...noteT, marginBottom:12 }}>
                    <strong style={isMobile ? { color: theme.ink } : undefined}>{csvRows.length} rows found.</strong> Map each column to its data type. Only Field Name is required.
                  </div>

                  <div style={{ display:"grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap:10, marginBottom:14 }}>
                    {[
                      { key:"nameCol",  label:"Field Name", required:true  },
                      { key:"acresCol", label:"Acres",                  required:false },
                      { key:"cropCol",  label:"Crop",                   required:false },
                      { key:"coordCol", label:"Combined Lat/Long",      required:false, hint:'e.g. "26.44, -97.90"' },
                      { key:"latCol",   label:"Latitude (separate col)", required:false },
                      { key:"lngCol",   label:"Longitude (separate col)",required:false },
                    ].map(({ key, label, required, hint }) => (
                      <div key={key}>
                        <label style={isMobile ? { ...labelT, marginBottom:5 } : { ...labelT, fontSize:11 }}>
                          {label}{required && <span style={{ color: theme.red }}> *</span>}
                          {hint && <span style={{ fontWeight:400, color: theme.mut, marginLeft:5, fontSize:10, textTransform: isMobile ? "none" : undefined }}>{hint}</span>}
                        </label>
                        <select value={csvColMap[key]}
                          onChange={e => setCsvColMap(m => ({ ...m, [key]: e.target.value }))}
                          style={isMobile ? sel : { ...inp, fontSize:12, width:"100%" }}>
                          <option value="">— {required ? "select column" : "not used"} —</option>
                          {csvHeaders.map(h => (
                            <option key={h} value={h}>{h}
                              {csvRows[0]?.[h] ? ` (e.g. "${String(csvRows[0][h]).slice(0,25)}")` : ""}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>

                  {/* Crop name review — for values not in CROPS_LIST */}
                  {csvColMap.cropCol && (() => {
                    const rawCrops = [...new Set(
                      csvRows.map(r => r[csvColMap.cropCol]?.trim()).filter(Boolean)
                    )];
                    const unknownCrops = rawCrops.filter(c => !CROPS_LIST.includes(c) && !orgCrops.includes(c));
                    if (!unknownCrops.length) return null;
                    return (
                      <div style={{ background: theme.tintAmber, border:`1.5px solid ${theme.amber}`, borderRadius:14, padding:"11px 12px", marginBottom:12 }}>
                        <div style={{ fontSize: isMobile ? 13 : 12, fontWeight:700, color: theme.amber, marginBottom: isMobile ? 10 : 8, lineHeight: isMobile ? 1.4 : undefined }}>
                          ⚠ {unknownCrops.length} crop name{unknownCrops.length > 1 ? "s" : ""} not in the standard list — map each one or add as custom.
                        </div>
                        {unknownCrops.map(raw => (
                          <div key={raw} style={{ display:"flex", alignItems:"center", gap:8, marginBottom: isMobile ? 8 : 6, flexWrap:"wrap" }}>
                            <code style={{ ...badgeT(theme.card, theme.amber), fontSize:13, fontFamily:"'Space Grotesk',monospace" }}>{raw}</code>
                            <span style={{ fontSize:11, color: theme.amber }}>→</span>
                            <select
                              value={csvCropMap[raw] ?? "__keep__"}
                              onChange={e => setCsvCropMap(prev => ({ ...prev, [raw]: e.target.value === "__keep__" ? undefined : e.target.value }))}
                              style={isMobile ? { ...sel, flex:"1 1 100%", padding:"8px 10px" } : { ...sel, fontSize:13, flex:1, minWidth:180, padding:"6px 8px" }}>
                              <option value="__keep__">Add "{raw}" as a new custom crop</option>
                              <optgroup label="Map to standard crop:">
                                {CROPS_LIST.map(c => (
                                  <option key={c} value={c}>{c}</option>
                                ))}
                              </optgroup>
                            </select>
                          </div>
                        ))}
                      </div>
                    );
                  })()}

                  {/* Preview with row selection for merging */}
                  {csvColMap.nameCol && (() => {
                    const mergedIndices = new Set(csvMergeGroups.flatMap(g => g.indices));
                    const selNames = [...csvSelected].map(i => csvRows[i]?.[csvColMap.nameCol]?.trim()).filter(Boolean);
                    const selAcres = [...csvSelected].reduce((s, i) => s + (parseNum(csvRows[i]?.[csvColMap.acresCol]) || 0), 0);
                    return (
                      <div style={{ marginBottom:12 }}>
                        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom: isMobile ? 8 : 6, gap:8 }}>
                          <span style={{ ...labelT, marginBottom:0 }}>
                            Preview — {csvRows.length} rows ({csvSelected.size > 0 ? `${csvSelected.size} selected` : isMobile ? "tap rows to merge" : "check rows to merge"})
                          </span>
                          {csvSelected.size >= 2 && (
                            <button onClick={() => {
                              const indices = [...csvSelected];
                              const name = csvRows[indices[0]]?.[csvColMap.nameCol]?.trim() || "";
                              const acres = indices.reduce((s, i) => s + (parseNum(csvRows[i]?.[csvColMap.acresCol]) || 0), 0);
                              setCsvMergeGroups(prev => [...prev, { name, indices, acres: Math.round(acres * 100) / 100 }]);
                              setCsvSelected(new Set());
                            }} style={{ ...softBtnT, background: theme.blue, color: theme.card, flexShrink:0 }}>
                              Merge {csvSelected.size} rows →
                            </button>
                          )}
                        </div>

                        {/* Merged groups */}
                        {csvMergeGroups.map((g, gi) => (
                          <div key={gi} style={{ background: theme.tintBlue, border:`1.5px solid ${theme.blue}`, borderRadius:12, padding:"9px 11px", marginBottom:8, display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
                            <span style={{ fontSize: isMobile ? 12.5 : 11, color: theme.blue, fontWeight:700 }}>Merged group {gi+1}:</span>
                            <select value={g.name} onChange={e => setCsvMergeGroups(prev => prev.map((x,i) => i===gi ? {...x, name: e.target.value} : x))}
                              style={isMobile ? { ...sel, flex:"1 1 100%", order:3, padding:"8px 10px" } : { ...sel, width:"auto", fontSize:13, padding:"5px 8px" }}>
                              {g.indices.map(idx => {
                                const n = csvRows[idx]?.[csvColMap.nameCol]?.trim();
                                return n ? <option key={idx} value={n}>{n}</option> : null;
                              })}
                            </select>
                            <span style={{ fontSize: isMobile ? 12 : 11, color: theme.ink2, fontFamily: isMobile ? "'Space Grotesk',monospace" : "inherit" }}>{g.acres.toFixed(1)} ac combined</span>
                            <button onClick={() => setCsvMergeGroups(prev => prev.filter((_,i) => i!==gi))} aria-label={`Undo merged group ${gi+1}`}
                              style={{ ...delBtnT, background: theme.card, marginLeft:"auto" }}>×</button>
                          </div>
                        ))}

                        {/* Mobile: rows as cards — tap to select for merging (same set as the desktop checkboxes) */}
                        {isMobile ? (
                          <div style={{ display:"flex", flexDirection:"column", gap:6, maxHeight:420, overflowY:"auto" }}>
                            {csvRows.map((row, i) => {
                              const isMerged = mergedIndices.has(i);
                              const isSelected = csvSelected.has(i);
                              const name = row[csvColMap.nameCol]?.trim();
                              const acres = csvColMap.acresCol ? parseNum(row[csvColMap.acresCol]) : null;
                              const crop  = csvColMap.cropCol  ? row[csvColMap.cropCol] : "";
                              const exists = name && fieldLibrary.find(f => f.name.toLowerCase() === name.toLowerCase());
                              const toggle = () => setCsvSelected(prev => {
                                const s = new Set(prev);
                                s.has(i) ? s.delete(i) : s.add(i);
                                return s;
                              });
                              return (
                                <div key={i} onClick={isMerged ? undefined : toggle} role={isMerged ? undefined : "checkbox"} aria-checked={isMerged ? undefined : isSelected}
                                  style={{ display:"flex", alignItems:"center", gap:10, padding:"9px 11px", borderRadius:12, cursor: isMerged ? "default" : "pointer",
                                    background: isSelected ? theme.tintBlue : theme.fill, border:`1.5px solid ${isSelected ? theme.blue : "transparent"}`, opacity: isMerged ? 0.45 : 1 }}>
                                  <span style={{ width:22, height:22, borderRadius:7, flexShrink:0, display:"flex", alignItems:"center", justifyContent:"center",
                                    background: isSelected ? theme.blue : theme.card, border: isSelected ? "none" : `1.5px solid ${theme.dash}`, boxSizing:"border-box", color: theme.card }}>
                                    {isSelected && <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>}
                                  </span>
                                  <div style={{ flex:1, minWidth:0 }}>
                                    <div style={{ fontSize:14, fontWeight:700, color: name ? theme.ink : theme.mut, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{name || "— no name —"}</div>
                                    <div style={{ fontSize:11.5, color: theme.mut }}>
                                      <span style={{ fontFamily:"'Space Grotesk',monospace" }}>{acres != null ? `${acres.toFixed(1)} ac` : "— ac"}</span>{crop ? ` · ${crop}` : ""}
                                    </div>
                                  </div>
                                  {isMerged ? <span style={badgeT(theme.tintBlue, theme.blue)}>merged</span>
                                  : !name ? <span style={badgeT(theme.tintRed, theme.red)}>skip</span>
                                  : exists ? <span style={badgeT(theme.tintAmber, theme.amber)}>update</span>
                                  : <span style={badgeT(theme.tintGreen, theme.onGreen)}>add</span>}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                        <div style={{ overflowX:"auto" }}>
                          <table style={{ width:"100%", borderCollapse:"collapse", fontSize:11 }}>
                            <thead>
                              <tr>
                                <th style={{ ...th, fontSize:10, width:24 }}></th>
                                {["Field Name","Acres","Crop","Action"].map(h => (
                                  <th key={h} style={{ ...th, fontSize:10 }}>{h}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {csvRows.map((row, i) => {
                                const isMerged = mergedIndices.has(i);
                                const isSelected = csvSelected.has(i);
                                const name = row[csvColMap.nameCol]?.trim();
                                const acres = csvColMap.acresCol ? parseNum(row[csvColMap.acresCol]) : null;
                                const crop  = csvColMap.cropCol  ? row[csvColMap.cropCol] : "";
                                const exists = name && fieldLibrary.find(f => f.name.toLowerCase() === name.toLowerCase());
                                return (
                                  <tr key={i} style={{ borderBottom:`1px solid ${theme.divider}`, opacity: isMerged ? 0.35 : 1,
                                    background: isSelected ? theme.tintBlue : "transparent" }}>
                                    <td style={{ padding:"3px 4px" }}>
                                      {!isMerged && (
                                        <input type="checkbox" checked={isSelected}
                                          onChange={e => setCsvSelected(prev => {
                                            const s = new Set(prev);
                                            e.target.checked ? s.add(i) : s.delete(i);
                                            return s;
                                          })} />
                                      )}
                                    </td>
                                    <td style={td}>{name || <span style={{ color: theme.mut }}>—</span>}</td>
                                    <td style={td}>{acres?.toFixed(1) ?? "—"}</td>
                                    <td style={td}>{crop || "—"}</td>
                                    <td style={td}>
                                      {isMerged ? <span style={{ fontSize:10, color: theme.blue, fontWeight:700 }}>merged</span>
                                      : !name ? <span style={{ color: theme.red, fontSize:10 }}>skip</span>
                                      : exists ? <span style={{ background: theme.tintAmber, color: theme.amber, borderRadius:3, padding:"1px 5px", fontSize:10, fontWeight:700 }}>update</span>
                                      : <span style={{ background: theme.tintGreen, color: theme.onGreen, borderRadius:3, padding:"1px 5px", fontSize:10, fontWeight:700 }}>add</span>}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        )}
                      </div>
                    );
                  })()}

                  <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
                    <button
                      disabled={!csvColMap.nameCol || csvImporting}
                      onClick={runCSVImport}
                      style={{ ...addBtnT(!!csvColMap.nameCol && !csvImporting), flex:1, minHeight:46, fontSize:14 }}>
                      {csvImporting ? "Importing…" : `Import ${csvRows.length - new Set(csvMergeGroups.flatMap(g=>g.indices)).size + csvMergeGroups.length} rows`}
                    </button>
                    <button onClick={() => { setCsvStage("idle"); setCsvRows([]); setCsvHeaders([]); setCsvMergeGroups([]); setCsvSelected(new Set()); }}
                      style={{ ...softBtnT, minHeight:46, fontSize:14 }}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
            )}

            {!isMobile && (
            <div style={{...cardT, padding: isMobile ? "10px 10px" : "18px 20px"}}>
              <div style={sectionTitleT}>Add Field Manually</div>
              <div style={{ display:"grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "2fr 1fr 1fr auto", gap:10, alignItems:"end" }}>
                <div>
                  <label style={labelT}>Field Name</label>
                  <input value={newField.name} onChange={e => setNewField(f=>({...f,name:e.target.value}))} style={inp} placeholder="e.g. South Field 3"/>
                </div>
                <div>
                  <label style={labelT}>Acres</label>
                  <input type="number" value={newField.acres} onChange={e => setNewField(f=>({...f,acres:e.target.value}))} style={inp} placeholder="0.0" min="0" step="0.1"/>
                </div>
                <div>
                  <label style={labelT}>Crop</label>
                  <select value={newField.crop||""} onChange={e => setNewField(f=>({...f,crop:e.target.value,traits:[]}))} style={{ ...inp, fontFamily:"inherit" }}>
                    <option value="">— select crop —</option>
                    {orgCrops.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <button onClick={addManualField} style={{
                  background: theme.green, color:"#fff", border:"none", borderRadius:6,
                  padding:"8px 18px", cursor:"pointer", fontSize:13, fontWeight:700, whiteSpace:"nowrap"
                }}>+ Add Field</button>
              </div>
              {CROP_TRAITS[newField.crop] && (
                <div style={{ marginTop:10 }}>
                  <div style={{ fontSize:11, fontWeight:700, color: theme.ink2, marginBottom:4 }}>Herbicide Tolerances</div>
                  <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
                    {CROP_TRAITS[newField.crop].map(t => (
                      <label key={t.key} style={{ display:"flex", alignItems:"center", gap:4, fontSize:12, cursor:"pointer",
                        background: (newField.traits||[]).includes(t.key) ? theme.tintGreen : theme.fill,
                        border: `1px solid ${(newField.traits||[]).includes(t.key) ? theme.green : theme.inputLine}`,
                        borderRadius:4, padding:"3px 8px" }}>
                        <input type="checkbox" checked={(newField.traits||[]).includes(t.key)}
                          onChange={e => setNewField(f => ({ ...f, traits: e.target.checked ? [...(f.traits||[]),t.key] : (f.traits||[]).filter(x=>x!==t.key) }))} />
                        {t.label}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              {(NON_GMO_CROPS.includes(newField.crop) || (GRAIN_SORGHUM_CROPS.includes(newField.crop) && !(newField.traits||[]).some(k => GRAIN_GMO_TRAITS.includes(k)))) && (
                <div style={{ marginTop:8, fontSize:12, color: theme.amber, fontWeight:600 }}>
                  {GRAIN_SORGHUM_CROPS.includes(newField.crop)
                    ? "⚠ Conventional sorghum — no herbicide tolerance selected. Grass herbicide applications will be flagged."
                    : "⚠ Non-GMO crop — grass herbicide applications will be flagged automatically."}
                </div>
              )}
            </div>
            )}
            </>)}

            {/* ── Crop Season Status ──────────────────────────────────────────── */}
            {(() => {
              const crops = [...new Set(fieldLibrary.map(f => f.crop).filter(Boolean))].sort();
              if (!crops.length) return null;
              const SEASONS = [
                { key: "pre_season",  label: "Pre-Season" },
                { key: "in_season",   label: "In Season" },
                { key: "post_harvest",label: "Post-Harvest" },
              ];
              return (
                <div style={{...cardT, padding: isMobile ? "12px 14px" : "18px 20px"}}>
                  {isMobile ? (
                    <button onClick={() => setSeasonsOpen(o => !o)} aria-expanded={seasonsOpen} style={{
                      width:"100%", display:"flex", alignItems:"center", justifyContent:"space-between", gap:10,
                      background:"none", border:"none", padding:0, cursor:"pointer", fontFamily:"inherit", textAlign:"left" }}>
                      <span style={{ minWidth:0 }}>
                        <span style={{ ...sectionTitleT, display:"block", marginBottom:2 }}>Crop Season Status</span>
                        <span style={{ display:"block", fontSize:12.5, color: theme.mut, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>
                          {crops.map(c => `${c}: ${SEASONS.find(s => s.key === (cropSeasons[c] || "in_season")).label}`).join(" · ")}
                        </span>
                      </span>
                      <span aria-hidden="true" style={{ color: theme.mut, fontSize:20, lineHeight:1, transform: seasonsOpen ? "rotate(90deg)" : "none", transition:"transform 0.15s" }}>›</span>
                    </button>
                  ) : (
                    <div style={sectionTitleT}>Crop Season Status</div>
                  )}
                  {(!isMobile || seasonsOpen) && (<>
                  <div style={{ ...noteT, margin: isMobile ? "12px 0" : "0 0 12px" }}>
                    Set the current growing stage for each crop. Pre-Season and Post-Harvest suppress crop safety warnings for chemicals used to manage volunteer plants.
                  </div>
                  <div style={{ display:"flex", flexDirection:"column", gap: isMobile ? 12 : 8 }}>
                    {crops.map(crop => {
                      const current = cropSeasons[crop] || "in_season";
                      // Mobile: name above a full-width segmented control; the active
                      // season takes its own color (blue / green / amber).
                      if (isMobile) {
                        const tone = { pre_season: [theme.tintBlue, theme.blue], in_season: [theme.tintGreen, theme.onGreen], post_harvest: [theme.tintAmber, theme.amber] };
                        return (
                          <div key={crop}>
                            <div style={{ fontSize:14, fontWeight:700, color: theme.ink, marginBottom:6 }}>{crop}</div>
                            <div style={{ display:"flex", background: theme.fill, borderRadius:11, padding:3, gap:2 }}>
                              {SEASONS.map(s => {
                                const active = current === s.key;
                                return (
                                  <button key={s.key} onClick={() => updateCropSeason(crop, s.key)} style={{
                                    flex:1, padding:"11px 0", border:"none", borderRadius:8, cursor:"pointer", fontSize:13, fontWeight:700, fontFamily:"inherit",
                                    background: active ? tone[s.key][0] : "transparent", color: active ? tone[s.key][1] : theme.mut,
                                    boxShadow: active ? `inset 0 0 0 1.5px ${tone[s.key][1]}` : "none",
                                  }}>{s.label}</button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      }
                      return (
                        <div key={crop} style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
                          <span style={{ fontSize:13, fontWeight:700, color: theme.onGreen, minWidth:110 }}>{crop}</span>
                          <div style={{ display:"flex", gap:4 }}>
                            {SEASONS.map(s => {
                              const active = current === s.key;
                              const color = s.key === "in_season" ? theme.green : s.key === "pre_season" ? theme.blue : theme.amber;
                              return (
                                <button key={s.key} onClick={() => updateCropSeason(crop, s.key)}
                                  style={{
                                    padding:"3px 10px", borderRadius:5, cursor:"pointer", fontSize:11, fontWeight:700,
                                    fontFamily:"inherit", border:`1.5px solid ${active ? color : "transparent"}`,
                                    background: active ? color : theme.fill,
                                    color: active ? "#fff" : theme.ink2,
                                  }}>
                                  {s.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  </>)}
                </div>
              );
            })()}

            <div style={{...cardT, padding: isMobile ? "10px 10px" : "18px 20px"}}>
              <div style={{ ...sectionTitleT, display:"flex", alignItems:"center", justifyContent:"space-between", gap:10 }}>
                {isMobile ? (
                  <div style={{ minWidth:0 }}>
                    <div>Field Library</div>
                    <div style={{ fontSize:12, fontWeight:500, color: theme.mut, marginTop:1 }}>
                      {fieldLibrary.length} fields · <span style={{ fontFamily:"'Space Grotesk',monospace" }}>{fmtAcresShort(fieldLibrary.reduce((s,f)=>s+(parseFloat(f.acres)||0),0), isMetric)}</span>
                    </div>
                  </div>
                ) : (
                <span>Field Library — {fieldLibrary.length} fields · {fieldLibrary.reduce((s,f)=>s+(parseFloat(f.acres)||0),0).toFixed(1)} total acres</span>
                )}
                {isOwner && <button onClick={() => { setFieldMergeMode(m => !m); setFieldMergeIds(new Set()); setFieldMergeName(""); setFieldMergeKeepId(null); }}
                  style={{ ...softBtnT, background: fieldMergeMode ? theme.blue : theme.tintBlue, color: fieldMergeMode ? theme.card : theme.blue }}>
                  {isMobile && fieldMergeMode ? "Done" : "⊕ Merge"}
                </button>}
              </div>
              {/* Mobile merge hint — fields are picked by tapping their cards below */}
              {isMobile && isOwner && fieldMergeMode && fieldMergeIds.size < 2 && (
                <div style={{ background: theme.tintBlue, color: theme.blue, borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, marginBottom:10 }}>
                  Tap fields below to select them — pick at least 2 to merge{fieldMergeIds.size === 1 ? " (1 selected)" : ""}.
                </div>
              )}
              {(() => {
                const cropOptions = [...new Set(fieldLibrary.map(f => f.crop).filter(Boolean))].sort();
                if (cropOptions.length < 2) return null;
                return (
                  <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginBottom:10 }}>
                    {["All", ...cropOptions].map(c => (
                      <button key={c} onClick={() => setFieldCropFilter(c === "All" ? "" : c)} style={{
                        padding:"6px 13px", fontSize:13, fontWeight:700, cursor:"pointer", fontFamily:"inherit",
                        ...pillBtn(c === "All" ? !fieldCropFilter : fieldCropFilter === c), borderRadius:9,
                      }}>{c}</button>
                    ))}
                  </div>
                );
              })()}
              {fieldLibrary.length > 8 && (
                <div style={{ position:"relative", marginBottom:10 }}>
                  <input type="search" value={libFieldSearch} onChange={e => setLibFieldSearch(e.target.value)}
                    placeholder={`Search ${fieldLibrary.length} fields…`} aria-label="Search fields"
                    style={{ ...inp, width:"100%", boxSizing:"border-box", fontSize:16 }} />
                  {libFieldSearch && fieldLibrary.filter(libFieldMatch).length === 0 && (
                    <div style={{ ...noteT, marginTop:8 }}>No fields match “{libFieldSearch}”.</div>
                  )}
                </div>
              )}
              {/* Merge controls */}
              {isOwner && fieldMergeMode && fieldMergeIds.size >= 2 && (
                <div style={{ background: theme.tintBlue, border:`1.5px solid ${theme.blue}`, borderRadius:14, padding:"12px 13px", marginBottom:10 }}>
                  <div style={{ fontSize: isMobile ? 13 : 12, fontWeight:700, color: theme.blue, marginBottom: isMobile ? 10 : 8, lineHeight: isMobile ? 1.4 : undefined }}>
                    Merge {fieldMergeIds.size} fields — boundaries will be unioned, acres recalculated from geometry
                  </div>
                  <div style={isMobile
                    ? { display:"flex", flexDirection:"column", gap:10, alignItems:"stretch" }
                    : { display:"flex", gap:8, flexWrap:"wrap", alignItems:"center" }}>
                    <div>
                      <label style={{ ...labelT, fontSize:11 }}>Keep name:</label>
                      <select value={fieldMergeKeepId || ""}
                        onChange={e => {
                          setFieldMergeKeepId(Number(e.target.value));
                          const f = fieldLibrary.find(x => x.id === Number(e.target.value));
                          if (f) setFieldMergeName(f.name);
                        }}
                        style={isMobile ? sel : { ...inp, fontSize:12, marginRight:6 }}>
                        <option value="">— pick a field —</option>
                        {[...fieldMergeIds].map(id => {
                          const f = fieldLibrary.find(x => x.id === id);
                          return f ? <option key={id} value={id}>{f.name}</option> : null;
                        })}
                      </select>
                    </div>
                    <div style={{ flex:1, minWidth:160 }}>
                      <label style={{ ...labelT, fontSize:11 }}>Final name (edit if needed):</label>
                      <input value={fieldMergeName} onChange={e => setFieldMergeName(e.target.value)}
                        style={isMobile ? inp : { ...inp, fontSize:12 }} placeholder="Merged field name" />
                    </div>
                    <div style={{ display:"flex", gap:6, alignItems:"flex-end", paddingBottom:1 }}>
                      <button onClick={runFieldMerge}
                        disabled={!fieldMergeKeepId || !fieldMergeName.trim() || fieldMerging}
                        style={{
                          ...softBtnT, flex:1, minHeight:42,
                          background: fieldMergeKeepId && fieldMergeName.trim() ? theme.blue : theme.fill,
                          color: fieldMergeKeepId && fieldMergeName.trim() ? theme.card : theme.mut,
                          cursor: fieldMergeKeepId ? "pointer" : "default",
                        }}>
                        {fieldMerging ? "Merging…" : "Merge Fields"}
                      </button>
                      <button onClick={() => { setFieldMergeIds(new Set()); setFieldMergeName(""); setFieldMergeKeepId(null); }}
                        style={{ ...softBtnT, minHeight:42, background: theme.card }}>Cancel</button>
                    </div>
                  </div>
                </div>
              )}

              {fieldLibrary.length === 0 && (
                <EmptyLibrary
                  theme={theme} isMobile={isMobile}
                  title="No fields yet"
                  blurb="Fields are what a ticket is written against. Importing is almost always quicker than typing — a boundary file brings the acreage across with it."
                  actions={isOwner ? [
                    { label: "Import a boundary file", desc: "A shapefile .zip from FarmMobile, Climate, Granular or the FSA",
                      onClick: () => fmFileRef.current?.click() },
                    { label: "Import a CSV", desc: "Any spreadsheet with a field name and acreage",
                      onClick: () => fieldFileRef.current?.click() },
                  ] : []}
                />
              )}

              {isMobile ? (
                <div style={{ display:"flex", flexDirection:"column", gap:9 }}>
                  {fieldLibrary.filter(libFieldMatch).slice(0, libFieldLimit).map(f => {
                    const isEditing = editingFieldId === f.id;
                    const editCrop = editFieldDraft.crop || "";
                    const editTraits = editFieldDraft.traits || [];
                    const fHasGMO2 = (f.traits || []).some(k => GRAIN_GMO_TRAITS.includes(k));
                    const fieldTraits = f.traits || ((NON_GMO_CROPS.includes(f.crop) || (GRAIN_SORGHUM_CROPS.includes(f.crop) && !fHasGMO2)) ? ["non-gmo"] : []);
                    if (isEditing) {
                      return (
                        <div key={f.id} style={{ border:`1.5px solid ${theme.green}`, borderRadius:14, padding:"12px 13px", background: theme.card }}>
                          <div style={{ display:"flex", flexDirection:"column", gap:9, marginBottom:10 }}>
                            <div>
                              <label style={{ ...labelT, fontSize:10 }}>Field Name</label>
                              <input value={editFieldDraft.name||""} onChange={e=>setEditFieldDraft(d=>({...d,name:e.target.value}))} style={inp} />
                            </div>
                            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:9 }}>
                              <div>
                                <label style={{ ...labelT, fontSize:10 }}>Crop</label>
                                <select value={editCrop} onChange={e=>setEditFieldDraft(d=>({...d,crop:e.target.value,traits:[]}))} style={{ ...inp, fontFamily:"inherit" }}>
                                  <option value="">— select crop —</option>
                                  {orgCrops.map(c => <option key={c} value={c}>{c}</option>)}
                                  {editCrop && !orgCrops.includes(editCrop) && <option value={editCrop}>{editCrop} (current)</option>}
                                </select>
                              </div>
                              <div>
                                <label style={{ ...labelT, fontSize:10 }}>Acres</label>
                                <input type="number" value={editFieldDraft.acres||""} onChange={e=>setEditFieldDraft(d=>({...d,acres:e.target.value}))} style={inp} min="0" step="0.1" />
                              </div>
                            </div>
                          </div>
                          {CROP_TRAITS[editCrop] && (
                            <div style={{ marginBottom:10 }}>
                              <div style={{ fontSize:10, fontWeight:700, color: theme.mut, marginBottom:5 }}>Herbicide Tolerances</div>
                              <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                                {CROP_TRAITS[editCrop].map(t => (
                                  <label key={t.key} style={{ display:"flex", alignItems:"center", gap:4, fontSize:11.5, cursor:"pointer",
                                    background: editTraits.includes(t.key) ? theme.tintBlue : theme.fill,
                                    border: `1px solid ${editTraits.includes(t.key) ? theme.blue : "transparent"}`,
                                    borderRadius:7, padding:"4px 9px" }}>
                                    <input type="checkbox" checked={editTraits.includes(t.key)}
                                      onChange={e => setEditFieldDraft(d => ({ ...d, traits: e.target.checked ? [...editTraits, t.key] : editTraits.filter(x=>x!==t.key) }))} />
                                    {t.label}
                                  </label>
                                ))}
                              </div>
                            </div>
                          )}
                          <div style={{ display:"flex", gap:8 }}>
                            <button onClick={() => setEditingFieldId(null)} style={{ flex:1, padding:10, borderRadius:10, border:`1.5px solid ${theme.inputLine}`, background: theme.card, color: theme.ink2, fontWeight:700, fontSize:13, cursor:"pointer" }}>Cancel</button>
                            <button onClick={saveFieldEdit} style={{ flex:1, padding:10, borderRadius:10, border:"none", background: theme.green, color:"#fff", fontWeight:700, fontSize:13, cursor:"pointer" }}>Save</button>
                          </div>
                          {/* Delete lives here, not on every row next to Edit, so a slip can't reach it */}
                          <button onClick={() => { setEditingFieldId(null); deleteField(f.id); }} style={{
                            width:"100%", marginTop:10, padding:11, borderRadius:10, border:"none", background: theme.tintRed,
                            color: theme.red, fontWeight:700, fontSize:13, cursor:"pointer", fontFamily:"inherit" }}>Delete field</button>
                        </div>
                      );
                    }
                    // Merge mode: the whole card toggles selection (same set the desktop checkboxes use).
                    const merging  = isOwner && fieldMergeMode;
                    const selected = merging && fieldMergeIds.has(f.id);
                    const toggleMerge = () => setFieldMergeIds(prev => {
                      const s = new Set(prev);
                      s.has(f.id) ? s.delete(f.id) : s.add(f.id);
                      return s;
                    });
                    return (
                      <React.Fragment key={f.id}>
                      <div onClick={merging ? toggleMerge : undefined} role={merging ? "checkbox" : undefined} aria-checked={merging ? selected : undefined}
                        style={{ background: selected ? theme.tintBlue : theme.card, borderRadius:14, padding:"13px 14px", border:`1.5px solid ${selected ? theme.blue : theme.line}`, boxShadow:"0 6px 18px -9px rgba(20,40,26,0.16)", display:"flex", alignItems:"flex-start", gap:12, cursor: merging ? "pointer" : "default" }}>
                        {merging ? (
                          <span style={{ width:34, height:34, borderRadius:10, background: selected ? theme.blue : theme.fill, color: theme.card, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, marginTop:1, border: selected ? "none" : `1.5px solid ${theme.dash}`, boxSizing:"border-box" }}>
                            {selected && <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>}
                          </span>
                        ) : (
                        <span style={{ width:34, height:34, borderRadius:10, background: theme.tintGreen, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, marginTop:1 }}>
                          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke={theme.onGreen} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 20h18M5 20V9l7-5 7 5v11"/><path d="M9 20v-5h6v5"/></svg>
                        </span>
                        )}
                        <div style={{ flex:1, minWidth:0 }}>
                          <div style={{ fontSize:14, fontWeight:700, color: theme.ink }}>{f.name}</div>
                          <div style={{ fontSize:11.5, color: theme.mut, marginBottom:6 }}>{f.crop || "No crop set"}</div>
                          {fieldTraits.length > 0 && (
                            <div style={{ display:"flex", flexWrap:"wrap", gap:5 }}>
                              {fieldTraits.map(t => <span key={t} style={{ background: theme.tintBlue, color: theme.blue, borderRadius:6, padding:"3px 8px", fontSize:10.5, fontWeight:700, whiteSpace:"nowrap" }}>{t}</span>)}
                            </div>
                          )}
                          {driftHazards.some(h => h.field_id === f.id) && (
                            <div style={{ marginTop:5 }}><DriftBadge hazards={driftHazards.filter(h => h.field_id === f.id)} theme={theme} /></div>
                          )}
                        </div>
                        <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", gap:8 }}>
                          <span style={{ fontFamily:"'Space Grotesk',monospace", fontSize:14, fontWeight:700, color: theme.onGreen }}>
                            {isMetric ? (parseFloat(f.acres||0)*0.404686).toFixed(1) : parseFloat(f.acres||0).toFixed(1)}
                          </span>
                          {!merging && <div style={{ display:"flex", gap:6 }}>
                            {!isViewer && (
                              <button onClick={() => setDriftFieldId(driftFieldId === f.id ? null : f.id)} aria-label={`Drift risks for ${f.name}`} title="Drift risks"
                                style={{ height:38, borderRadius:9, background: driftFieldId === f.id ? theme.tintAmber : theme.fill, border:"none", cursor:"pointer",
                                  color: driftFieldId === f.id ? theme.amber : theme.ink2, fontSize:12.5, fontWeight:800, padding:"0 11px", fontFamily:"inherit" }}>Drift</button>
                            )}
                            <button onClick={() => { setEditingFieldId(f.id); setEditFieldDraft({...f, traits: f.traits||[]}); }} aria-label={`Edit ${f.name}`}
                              style={{ width:38, height:38, borderRadius:9, background: theme.fill, border:"none", cursor:"pointer", color: theme.ink2, display:"flex", alignItems:"center", justifyContent:"center" }}>
                              <svg width="16" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="M14 6l4 4" /></svg>
                            </button>
                          </div>}
                        </div>
                      </div>
                      {driftFieldId === f.id && !merging && (
                        <DriftEditor field={f} orgId={currentOrg?.id} hazards={driftHazards} onHazardsChange={setDriftHazards}
                          theme={theme} showToast={showToast} canRemove={!isViewer} onDone={() => setDriftFieldId(null)} />
                      )}
                      </React.Fragment>
                    );
                  })}
                </div>
              ) : (
              <div style={{ overflowX:"auto" }}>
                <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13 }}>
                  <thead>
                    <tr>
                      {isOwner && fieldMergeMode && <th style={th}></th>}
                      {["Field Name","Crop","Acres","Traits","Drift risk","Boundary",""].map(h => <th key={h} style={th}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {fieldLibrary.filter(libFieldMatch).slice(0, libFieldLimit).map(f => {
                      const isEditing = editingFieldId === f.id;
                      if (isEditing) {
                        const editCrop = editFieldDraft.crop || "";
                        const editTraits = editFieldDraft.traits || [];
                        return (
                          <tr key={f.id} style={{ background: theme.fieldTint }}>
                            <td style={td} colSpan={6}>
                              <div style={{ display:"grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "2fr 1fr 1fr auto", gap:6, alignItems:"end", padding:"4px 0" }}>
                                <div>
                                  <label style={{ ...labelT, fontSize:10 }}>Field Name</label>
                                  <input value={editFieldDraft.name||""} onChange={e=>setEditFieldDraft(d=>({...d,name:e.target.value}))} style={{ ...inp, fontSize:13, padding:"6px 8px" }} />
                                </div>
                                <div>
                                  <label style={{ ...labelT, fontSize:10 }}>Crop</label>
                                  <select value={editCrop} onChange={e=>setEditFieldDraft(d=>({...d,crop:e.target.value,traits:[]}))} style={{ ...inp, fontSize:12, padding:"3px 6px", fontFamily:"inherit" }}>
                                    <option value="">— select crop —</option>
                                    {orgCrops.map(c => <option key={c} value={c}>{c}</option>)}
                                    {editCrop && !orgCrops.includes(editCrop) && <option value={editCrop}>{editCrop} (current)</option>}
                                  </select>
                                </div>
                                <div>
                                  <label style={{ ...labelT, fontSize:10 }}>Acres</label>
                                  <input type="number" value={editFieldDraft.acres||""} onChange={e=>setEditFieldDraft(d=>({...d,acres:e.target.value}))} style={{ ...inp, fontSize:12, padding:"3px 6px", width:70 }} min="0" step="0.1" />
                                </div>
                                <div style={{ display:"flex", gap:4, alignItems:"flex-end", paddingBottom:1 }}>
                                  <button onClick={saveFieldEdit} style={{ background: theme.green, color:"#fff", border:"none", borderRadius:4, padding:"4px 10px", cursor:"pointer", fontSize:12, fontWeight:700 }}>Save</button>
                                  <button onClick={() => setEditingFieldId(null)} style={{ background:"none", border:`1px solid ${theme.inputLine}`, borderRadius:4, padding:"4px 8px", cursor:"pointer", fontSize:12 }}>Cancel</button>
                                </div>
                              </div>
                              {CROP_TRAITS[editCrop] && (
                                <div style={{ marginTop:6 }}>
                                  <div style={{ fontSize:10, fontWeight:700, color: theme.ink2, marginBottom:3 }}>Herbicide Tolerances</div>
                                  <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                                    {CROP_TRAITS[editCrop].map(t => (
                                      <label key={t.key} style={{ display:"flex", alignItems:"center", gap:3, fontSize:11, cursor:"pointer",
                                        background: editTraits.includes(t.key) ? theme.tintGreen : theme.fill,
                                        border: `1px solid ${editTraits.includes(t.key) ? theme.green : theme.inputLine}`,
                                        borderRadius:4, padding:"2px 7px" }}>
                                        <input type="checkbox" checked={editTraits.includes(t.key)}
                                          onChange={e => setEditFieldDraft(d => ({ ...d, traits: e.target.checked ? [...editTraits, t.key] : editTraits.filter(x=>x!==t.key) }))} />
                                        {t.label}
                                      </label>
                                    ))}
                                  </div>
                                </div>
                              )}
                              {NON_GMO_CROPS.includes(editCrop) && (
                                <div style={{ marginTop:4, fontSize:11, color: theme.amber }}>⚠ Non-GMO — grass herbicide applications will be flagged.</div>
                              )}
                            </td>
                          </tr>
                        );
                      }
                      const fHasGMO2 = (f.traits || []).some(k => GRAIN_GMO_TRAITS.includes(k));
                      const fieldTraits = f.traits || ((NON_GMO_CROPS.includes(f.crop) || (GRAIN_SORGHUM_CROPS.includes(f.crop) && !fHasGMO2)) ? ["non-gmo"] : []);
                      const isCopying   = copyBoundaryTargetId === f.id;
                      const boundarySourceOptions = fieldLibrary.filter(s =>
                        s.id !== f.id &&
                        s.boundary_geojson &&
                        (!boundarySearch || s.name.toLowerCase().includes(boundarySearch.toLowerCase()))
                      );
                      return (
                        <React.Fragment key={f.id}>
                          <tr>
                            {isOwner && fieldMergeMode && (
                              <td style={{ padding:"3px 4px" }}>
                                <input type="checkbox" checked={fieldMergeIds.has(f.id)}
                                  onChange={e => setFieldMergeIds(prev => {
                                    const s = new Set(prev);
                                    e.target.checked ? s.add(f.id) : s.delete(f.id);
                                    return s;
                                  })} />
                              </td>
                            )}
                            <td style={{ ...td, fontWeight:600 }}>{f.name}</td>
                            <td style={td}>{f.crop ? <span style={{ background: theme.tintGreen,color: theme.onGreen,borderRadius:3,padding:"1px 6px",fontWeight:700,fontSize:11 }}>{f.crop}</span> : <span style={{color: theme.mut}}>—</span>}</td>
                            <td style={{ ...td, color: theme.onGreen, fontWeight:700 }}>{isMetric ? (parseFloat(f.acres||0)*0.404686).toFixed(1) : parseFloat(f.acres||0).toFixed(1)}</td>
                            <td style={td}>
                              {fieldTraits.length > 0
                                ? <div style={{ display:"flex", gap:3, flexWrap:"wrap" }}>{fieldTraits.map(t => <span key={t} style={{ background: theme.tintBlue, color: theme.blue, borderRadius:3, padding:"1px 5px", fontSize:10, fontWeight:700 }}>{t}</span>)}</div>
                                : <span style={{ color: theme.mut, fontSize:11 }}>none</span>}
                            </td>
                            <td style={td}>
                              {driftHazards.some(h => h.field_id === f.id)
                                ? <DriftBadge hazards={driftHazards.filter(h => h.field_id === f.id)} theme={theme} />
                                : <span style={{ color: theme.mut, fontSize:11 }}>—</span>}
                            </td>
                            <td style={td}>
                              {f.boundary
                                ? <span style={{ background: theme.tintGreen, color: theme.onGreen, borderRadius:4, padding:"1px 7px", fontSize:10, fontWeight:700 }}>✓ boundary</span>
                                : <span style={{ color: theme.mut, fontSize:11 }}>—</span>}
                            </td>
                            <td style={{ ...td, whiteSpace:"nowrap" }}>
                              {!isViewer && (
                                <button onClick={() => setDriftFieldId(driftFieldId === f.id ? null : f.id)} title="Drift risks"
                                  style={{ background: driftFieldId === f.id ? theme.tintAmber : "none", border:"none", borderRadius:5, cursor:"pointer", color: theme.amber, fontSize:11.5, fontWeight:800, marginRight:4, padding:"2px 6px" }}>Drift</button>
                              )}
                              <button onClick={() => { setEditingFieldId(f.id); setEditFieldDraft({...f, traits: f.traits||[]}); setCopyBoundaryTargetId(null); }} style={{ background:"none", border:"none", cursor:"pointer", color: theme.onGreen, fontSize:13, marginRight:4 }} title="Edit">✏</button>
                              <button
                                onClick={() => { setCopyBoundaryTargetId(isCopying ? null : f.id); setBoundarySearch(""); setEditingFieldId(null); }}
                                title={f.boundary ? "Reassign boundary" : "Copy boundary from another field"}
                                style={{ background:"none", border:"none", cursor:"pointer", fontSize:13, marginRight:4, color: isCopying ? theme.amber : theme.mut }}
                              >⇄</button>
                              <button onClick={() => deleteField(f.id)} style={{ background:"none", border:"none", cursor:"pointer", color: theme.red, fontSize:16 }}>×</button>
                            </td>
                          </tr>
                          {driftFieldId === f.id && (
                            <tr>
                              <td colSpan={7 + (isOwner && fieldMergeMode ? 1 : 0)} style={{ padding:"8px 10px" }}>
                                <div style={{ maxWidth: 420 }}>
                                  <DriftEditor field={f} orgId={currentOrg?.id} hazards={driftHazards} onHazardsChange={setDriftHazards}
                                    theme={theme} showToast={showToast} canRemove={!isViewer} onDone={() => setDriftFieldId(null)} />
                                </div>
                              </td>
                            </tr>
                          )}
                          {isCopying && (
                            <tr>
                              <td colSpan={7} style={{ padding:"10px 14px", background: theme.tintAmber, borderTop:`1px solid ${theme.amber}`, borderBottom:`1px solid ${theme.amber}` }}>
                                <div style={{ fontSize:12, fontWeight:700, color: theme.amber, marginBottom:6 }}>
                                  Copy boundary to <em>{f.name}</em> from:
                                </div>
                                <input
                                  autoFocus
                                  value={boundarySearch}
                                  onChange={e => setBoundarySearch(e.target.value)}
                                  placeholder="Search fields with boundaries…"
                                  style={{ ...inp, fontSize:12, padding:"4px 8px", marginBottom:6 }}
                                />
                                <div style={{ maxHeight:160, overflowY:"auto", border:`1px solid ${theme.amber}`, borderRadius:4, background: theme.card }}>
                                  {boundarySourceOptions.length === 0
                                    ? <div style={{ padding:"8px 12px", fontSize:12, color: theme.mut }}>No fields with boundaries found</div>
                                    : boundarySourceOptions.map(s => (
                                      <div key={s.id}
                                        onClick={() => copyBoundary(s.id)}
                                        style={{ padding:"7px 12px", cursor:"pointer", fontSize:12, borderBottom:`1px solid ${theme.divider}`, display:"flex", justifyContent:"space-between", alignItems:"center" }}
                                        onMouseEnter={e => e.currentTarget.style.background = theme.fill}
                                        onMouseLeave={e => e.currentTarget.style.background="transparent"}
                                      >
                                        <span style={{ fontWeight:600 }}>{s.name}</span>
                                        <span style={{ color: theme.mut, fontSize:11 }}>
                                          {s.crop && <span style={{ background: theme.tintGreen, color: theme.onGreen, borderRadius:3, padding:"1px 5px", fontWeight:700, marginRight:6 }}>{s.crop}</span>}
                                          {parseFloat(s.acres).toFixed(1)} ac
                                        </span>
                                      </div>
                                    ))
                                  }
                                </div>
                                <div style={{ display:"flex", gap:8, marginTop:6, alignItems:"center" }}>
                                  <button onClick={() => setCopyBoundaryTargetId(null)} style={{ background:"none", border:`1px solid ${theme.inputLine}`, borderRadius:4, padding:"3px 10px", cursor:"pointer", fontSize:11, color: theme.ink2 }}>Cancel</button>
                                  {f.boundary && (
                                    <button
                                      onClick={() => { if (window.confirm(`Clear the boundary for "${f.name}"? This cannot be undone.`)) clearBoundary(f.id); }}
                                      style={{ background:"none", border:`1px solid ${theme.red}`, borderRadius:4, padding:"3px 10px", cursor:"pointer", fontSize:11, color: theme.red }}
                                    >✕ Clear boundary</button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              )}
              {(() => {
                const total = fieldLibrary.filter(libFieldMatch).length;
                if (total <= libFieldLimit) return null;
                return (
                  <button onClick={() => setLibFieldLimit(l => l + LIB_PAGE * 2)} style={{
                    ...softBtnT, width:"100%", marginTop:10, padding:"13px 0", fontSize:14 }}>
                    Show more fields ({total - libFieldLimit} not shown)
                  </button>
                );
              })()}
            </div>
          </div>
        )}

        {/* ══ PEOPLE (unified applicators view: Library › People / sidebar › People) ══ */}
        {view === "equipMgr" && libTab === "people" && (() => {
          const people = [
            ...licensed.map(p => ({ ...p, _kind:"lic" })),
            ...nonLicensed.map(p => ({ ...p, _kind:"nonlic" })),
          ].sort((a,b) => a.name.localeCompare(b.name));
          const deletePerson = (p) => {
            if (!confirmDelete(p.name, "applicator")) return;
            if (p._kind === "lic") {
              setLicensed(ops=>ops.filter(x=>x.id!==p.id));
              supabase.from("licensed_applicators").delete().eq("id", p.id).then(({ error }) => {
                if (error) showToast("Failed to delete applicator: " + error.message);
              });
            } else {
              setNonLicensed(ops=>ops.filter(x=>x.id!==p.id));
              supabase.from("non_licensed_applicators").delete().eq("id", p.id).then(({ error }) => {
                if (error) showToast("Failed to delete applicator: " + error.message);
              });
            }
          };
          const saveNewPerson = () => {
            const name = addPersonDraft.name.trim();
            if (!name) return;
            if (addPersonDraft.licensed) {
              // The database assigns the id from its sequence; read it back for the list.
              const rec = { name, license: addPersonDraft.license.trim() };
              supabase.from("licensed_applicators").insert({ ...rec, user_id: session.user.id, org_id: currentOrg?.id }).select("id").single().then(({ data: row, error }) => {
                if (error) { showToast("Failed to save applicator: " + error.message); return; }
                setLicensed(ops => [...ops, { ...rec, id: row.id }]);
              });
            } else {
              const rec = { name };
              supabase.from("non_licensed_applicators").insert({ ...rec, user_id: session.user.id, org_id: currentOrg?.id }).select("id").single().then(({ data: row, error }) => {
                if (error) { showToast("Failed to save applicator: " + error.message); return; }
                setNonLicensed(ops => [...ops, { ...rec, id: row.id }]);
              });
            }
            setAddPersonDraft({ name:"", licensed:true, license:"" });
            setAddPersonOpen(false);
          };
          return (
            <div>
              {isOwner && (
                <button onClick={() => setAddPersonOpen(true)} style={{
                  width: isMobile ? "100%" : "auto", border:`1.5px dashed ${theme.dash}`, borderRadius:13, padding: isMobile ? 13 : "12px 22px",
                  background: theme.card, color: theme.onGreen, fontSize:14, fontWeight:800, cursor:"pointer", marginBottom: isMobile ? 13 : 16, fontFamily:"inherit",
                }}>+ Add applicator</button>
              )}
              <div style={isMobile ? { display:"flex", flexDirection:"column", gap:9 } : { display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(300px, 1fr))", gap:12 }}>
                {people.map(p => (
                  <div key={`${p._kind}-${p.id}`} style={{ background: theme.card, borderRadius:14, padding:"13px 14px", border:`1px solid ${theme.line}`, boxShadow:"0 6px 18px -9px rgba(20,40,26,0.16)", display:"flex", alignItems:"center", gap:12 }}>
                    <span style={{ width:38, height:38, borderRadius:11, background: p._kind==="lic" ? theme.header : theme.fill, color: p._kind==="lic" ? "#fff" : theme.ink2, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, fontSize:13, fontWeight:800 }}>
                      {p.name.split(" ").map(x=>x[0]).slice(0,2).join("").toUpperCase()}
                    </span>
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ fontSize:14, fontWeight:700, color: theme.ink }}>{p.name}</div>
                      <div style={{ fontSize:11.5, color: theme.mut }}>{p._kind==="lic" ? `Licensed${p.license ? " · "+p.license : ""}` : "Non-licensed"}</div>
                    </div>
                    <span style={{ background: p._kind==="lic" ? theme.tintGreen : theme.fill, color: p._kind==="lic" ? theme.onGreen : theme.ink2, borderRadius:6, padding:"3px 8px", fontSize:10, fontWeight:800 }}>
                      {p._kind==="lic" ? "LIC" : "NON-LIC"}
                    </span>
                    {isOwner && <button onClick={() => deletePerson(p)} aria-label={`Delete ${p.name}`} style={delBtnT}>×</button>}
                  </div>
                ))}
                {people.length === 0 && (
                  <EmptyLibrary
                    theme={theme} isMobile={isMobile}
                    title="No applicators yet"
                    blurb="Every ticket names who made the application. Add the licensed applicator with the number exactly as printed on the license — it goes onto each record you file."
                    actions={isOwner ? [{
                      label: "Add an applicator",
                      desc: "Licensed, or an operator running under supervision",
                      onClick: () => setAddPersonOpen(true),
                      primary: true,
                    }] : []}
                  />
                )}
              </div>

              {addPersonOpen && (
                // Phones: a bottom sheet. Desktop: a centered dialog.
                <div style={{ position:"fixed", inset:0, zIndex:200, display:"flex", flexDirection:"column", justifyContent: isMobile ? "flex-end" : "center", alignItems: isMobile ? "stretch" : "center" }}>
                  <div onClick={() => setAddPersonOpen(false)} style={{ position:"absolute", inset:0, background:"rgba(10,20,14,0.45)" }} />
                  <div role="dialog" aria-label="New applicator" style={{ position:"relative", background: theme.canvas, borderRadius: isMobile ? "26px 26px 0 0" : 20, padding: isMobile ? "16px 16px 26px" : "22px 22px 22px",
                    width: isMobile ? "auto" : 440, boxSizing:"border-box", boxShadow:"0 -12px 40px rgba(0,0,0,0.28)", maxHeight:"85vh", overflowY:"auto" }}>
                    {isMobile && <div style={{ width:40, height:4, borderRadius:999, background: theme.dash, margin:"0 auto 14px" }} />}
                    <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:16 }}>
                      <div style={{ fontSize:19, fontWeight:800, color: theme.ink }}>New applicator</div>
                      <button onClick={() => setAddPersonOpen(false)} style={{ background: theme.fill, border:"none", width:32, height:32, borderRadius:10, color: theme.ink2, fontSize:19, lineHeight:1, cursor:"pointer" }}>×</button>
                    </div>
                    <div style={{ display:"flex", flexDirection:"column", gap:13, marginBottom:18 }}>
                      <div>
                        <label style={{ ...labelT, marginBottom:5 }}>Name</label>
                        <input value={addPersonDraft.name} onChange={e => setAddPersonDraft(d=>({...d,name:e.target.value}))} placeholder="Required" style={inp} autoFocus />
                      </div>
                      <div>
                        <label style={{ ...labelT, marginBottom:5 }}>Type</label>
                        <div style={{ display:"flex", background: theme.fill, borderRadius:12, padding:3, gap:2 }}>
                          <button onClick={() => setAddPersonDraft(d=>({...d,licensed:true}))} style={{
                            flex:1, padding:"9px 0", border:"none", borderRadius:9, cursor:"pointer", fontSize:13, fontWeight:700,
                            background: addPersonDraft.licensed ? theme.card : "transparent", color: addPersonDraft.licensed ? theme.ink : theme.mut,
                            boxShadow: addPersonDraft.licensed ? "0 1px 4px rgba(0,0,0,0.15)" : "none",
                          }}>Licensed</button>
                          <button onClick={() => setAddPersonDraft(d=>({...d,licensed:false}))} style={{
                            flex:1, padding:"9px 0", border:"none", borderRadius:9, cursor:"pointer", fontSize:13, fontWeight:700,
                            background: !addPersonDraft.licensed ? theme.card : "transparent", color: !addPersonDraft.licensed ? theme.ink : theme.mut,
                            boxShadow: !addPersonDraft.licensed ? "0 1px 4px rgba(0,0,0,0.15)" : "none",
                          }}>Non-licensed</button>
                        </div>
                      </div>
                      {addPersonDraft.licensed && (
                        <div>
                          <label style={{ ...labelT, marginBottom:5 }}>License No.</label>
                          <input value={addPersonDraft.license} onChange={e => setAddPersonDraft(d=>({...d,license:e.target.value}))} placeholder="e.g. 0186663" style={{ ...inp, fontFamily:"'Space Grotesk',monospace" }} />
                        </div>
                      )}
                    </div>
                    <div style={{ display:"flex", gap:9 }}>
                      <button onClick={() => setAddPersonOpen(false)} style={{ flex:1, padding:14, borderRadius:13, border:`1.5px solid ${theme.inputLine}`, background: theme.card, color: theme.ink2, fontSize:15, fontWeight:700, cursor:"pointer" }}>Cancel</button>
                      <button onClick={saveNewPerson} disabled={!addPersonDraft.name.trim()} style={{
                        flex:1, padding:14, borderRadius:13, border:"none", fontSize:15, fontWeight:700, cursor: addPersonDraft.name.trim() ? "pointer" : "default",
                        background: addPersonDraft.name.trim() ? theme.header : theme.fill, color: addPersonDraft.name.trim() ? "#fff" : theme.mut,
                      }}>Save</button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* ══ EQUIPMENT & OPERATORS MANAGER ════════════════════════════════════ */}
        {view === "equipMgr" && libTab !== "people" && (
          <div>
            {/* Equipment */}
            <div style={{...cardT, padding: isMobile ? "10px 10px" : "18px 20px"}}>
              <div style={sectionTitleT}>Equipment Library</div>
              {isOwner && <div style={{ display:"grid", gridTemplateColumns:"2fr 1fr auto", gap:10, alignItems:"end", marginBottom:12 }}>
                <div>
                  <label style={labelT}>Equipment Name</label>
                  <input id="newEquipName" style={inp} placeholder="e.g. 4440 Sprayer"/>
                </div>
                <div>
                  <label style={labelT}>Acres / Hr</label>
                  <input id="newEquipAph" type="number" style={inp} placeholder="75" min="1" defaultValue="75"/>
                </div>
                <button onClick={() => {
                  const nameEl = document.getElementById("newEquipName");
                  const aphEl  = document.getElementById("newEquipAph");
                  const name = nameEl.value.trim();
                  if (!name) return alert("Enter an equipment name.");
                  const aph = parseFloat(aphEl.value) || 75;
                  supabase.from("equipment").insert({ name, acres_per_hour: aph, user_id: session.user.id, org_id: currentOrg?.id }).select("id").single().then(({ data: row, error }) => {
                    if (error) { showToast("Failed to save equipment: " + error.message); return; }
                    setEquipment(eq => [...eq, { id: row.id, name, acresPerHour: aph }]);
                  });
                  nameEl.value = "";
                  aphEl.value  = "75";
                }} style={isMobile ? addBtnT() : { ...addBtnT(), minHeight:40 }}>+ Add</button>
              </div>}
              {(
                <div style={isMobile ? { display:"flex", flexDirection:"column", gap:9 } : { display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(300px, 1fr))", gap:12 }}>
                  {equipment.map(eq => (
                    <div key={eq.id} style={{ background: theme.card, borderRadius:14, padding:"13px 14px", border:`1px solid ${theme.line}`, boxShadow:"0 6px 18px -9px rgba(20,40,26,0.16)", display:"flex", alignItems:"center", gap:12 }}>
                      <span style={{ width:34, height:34, borderRadius:10, background: theme.fill, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke={theme.ink2} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.6 1.6 0 00-2.7 1.1V21a2 2 0 11-4 0v-.1A1.6 1.6 0 005 19.4l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.6 1.6 0 00-1.1-2.7H1a2 2 0 110-4h.1A1.6 1.6 0 002.6 5l-.1-.1a2 2 0 112.8-2.8l.1.1a1.6 1.6 0 001.8.3H9a1.6 1.6 0 001-1.5V1a2 2 0 114 0v.1a1.6 1.6 0 001 1.5 1.6 1.6 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.6 1.6 0 00-.3 1.8V9a1.6 1.6 0 001.5 1H23a2 2 0 110 4h-.1a1.6 1.6 0 00-1.5 1z"/></svg>
                      </span>
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ fontSize:14, fontWeight:700, color: theme.ink }}>{eq.name}</div>
                        <div style={{ fontSize:11.5, color: theme.mut }}>Sprayer / tractor</div>
                      </div>
                      <div style={{ textAlign:"right" }}>
                        <div style={{ fontFamily:"'Space Grotesk',monospace", fontSize:14, fontWeight:700, color: theme.onGreen }}>{eq.acresPerHour || 75}</div>
                        <div style={{ fontSize:10.5, color: theme.mut }}>ac/hr</div>
                      </div>
                      {isOwner && <button onClick={() => {
                        if (!confirmDelete(eq.name, "equipment")) return;
                        setEquipment(e=>e.filter(x=>x.id!==eq.id));
                        supabase.from("equipment").delete().eq("id", eq.id).then(({ error }) => {
                          if (error) showToast("Failed to delete equipment: " + error.message);
                        });
                      }} aria-label={`Delete ${eq.name}`} style={delBtnT}>×</button>}
                    </div>
                  ))}
                  {equipment.length === 0 && (
                    <EmptyLibrary
                      theme={theme} isMobile={isMobile}
                      title="No equipment yet"
                      blurb={isOwner
                        ? "Add each sprayer you run, using the form above. Acres per hour is what spaces out the start and finish time for every field on a ticket — 75 is a fair opening guess, and tickets will tell you soon enough."
                        : "No sprayers have been added to this farm yet. An owner can add them here."}
                    />
                  )}
                </div>
              )}

            </div>
          </div>
        )}

        {/* ══ CHEMICAL MANAGER ═══════════════════════════════════════════════════ */}

        {view === "chemMgr" && (
          <div>
            <input ref={scanLabelRef} type="file" accept="image/*" capture="environment" onChange={scanLabel} style={{ display:"none" }}/>
            <input ref={chemFileRef} type="file" accept=".csv" onChange={handleChemCSV} style={{ display:"none" }}/>

            {!isMobile && (
            <div style={{...cardT, padding:"18px 20px"}}>
              <div style={sectionTitleT}>Upload Chemical List (CSV)</div>
              <div style={{ fontSize:12.5, color: theme.ink2, marginBottom:12, lineHeight:1.55 }}>
                CSV format: <code style={{ background: theme.tintGreen, color: theme.onGreen, padding:"1px 6px", borderRadius:5 }}>ID, Name, EPA #, REI, Unit, Formulation Type, Container Size, Active Ingredient, Price, Price Unit</code> — first row is header.<br/>
                <span style={{ fontSize:11.5, color: theme.mut }}>Download the library below, fill in <strong>Active Ingredient</strong> from the product labels, then re-upload — rows with a matching ID or name are <strong>updated in place</strong>, not duplicated. Values containing commas are fine.</span><br/>
                <span style={{ fontSize:11.5, color: theme.mut }}>Unit options: <strong>oz</strong> (liquid fl oz), <strong>dry oz</strong> (dry ounce → shows lb+oz), <strong>lb</strong> &nbsp;·&nbsp; Form type: <strong>L, SC, CS, E, EC, S, WDG, WP, D, A</strong> &nbsp;·&nbsp; Container size in gal (oz) or lb (dry/lb); leave blank for tote/bulk &nbsp;·&nbsp; Price per <strong>gal</strong>, <strong>oz</strong>, <strong>lb</strong> or <strong>dry oz</strong> (Price Unit), optional</span>
              </div>
              <div style={{ display:"flex", gap:10, alignItems:"center" }}>
                <button onClick={() => chemFileRef.current.click()} style={{ ...addBtnT(), minHeight:40, padding:"0 18px" }}>📂 Upload CSV</button>
                <button onClick={downloadChemTemplateCSV} title="Blank CSV with the columns an import expects"
                  style={{ ...addBtnT(), minHeight:40, padding:"0 18px" }}>⬇ Template</button>
                <button onClick={() => downloadChemLibraryCSV(chemicals, currentOrg?.name)} disabled={!chemicals.length} style={{
                  ...softBtnT, minHeight:40, padding:"0 18px", border:`1.5px solid ${theme.inputLine}`, background: theme.card, color: theme.onGreen,
                  cursor: chemicals.length ? "pointer" : "not-allowed", opacity: chemicals.length ? 1 : 0.5
                }}>⬇ Download Library CSV</button>
                {chemUpMsg && <span style={{ color: theme.onGreen, fontSize:13, fontWeight:600 }}>{chemUpMsg}</span>}
              </div>
            </div>
            )}

            {isMobile ? (
              isOwner && (
                <button onClick={() => setAddChemOpen(true)} style={{
                  width:"100%", border:`1.5px dashed ${theme.dash}`, borderRadius:13, padding:13,
                  background: theme.card, color: theme.onGreen, fontSize:14, fontWeight:800, cursor:"pointer", marginBottom:13,
                }}>+ Add chemical</button>
              )
            ) : (
            <div style={{...cardT, padding:"18px 20px"}}>
              <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:12 }}>
                <div style={{ ...sectionTitleT, marginBottom:0 }}>Add Chemical Manually</div>
                {isPro ? (
                  <button
                    onClick={() => scanLabelRef.current.click()}
                    disabled={scanLabelLoading}
                    style={{ background: theme.tintBlue, color: theme.blue, border:"none", borderRadius:10,
                      padding:"8px 14px", cursor: scanLabelLoading ? "default" : "pointer", fontFamily:"inherit",
                      fontSize:13, fontWeight:700, opacity: scanLabelLoading ? 0.7 : 1 }}
                  >
                    {scanLabelLoading ? "⏳ Scanning…" : "📷 Scan Label"}
                  </button>
                ) : (
                  <button disabled title="Pro feature"
                    style={{ background: theme.fill, color: theme.mut, border:"none", borderRadius:10,
                      padding:"8px 14px", cursor:"not-allowed", fontSize:13, fontWeight:700, fontFamily:"inherit" }}>
                    📷 Scan Label 🔒
                  </button>
                )}
              </div>
              <div style={{ display:"grid", gridTemplateColumns:"2fr 2fr 1fr 1fr", gap:12, alignItems:"end" }}>
                {[["name","Chemical Name","text"],["activeIngredient","Active Ingredient","text"],["epa","EPA #","text"],["rei","REI","text"]].map(([k,lbl,type]) => (
                  <div key={k}>
                    <label style={labelT}>{lbl}</label>
                    <input type={type} value={newChem[k]} onChange={e => { setNewChem(c=>({...c,[k]:e.target.value})); if (k==="name"||k==="epa") setChemDupWarning(""); }} style={inp} placeholder={lbl}/>
                  </div>
                ))}
                <div>
                  <label style={labelT}>Unit</label>
                  <select value={newChem.unit||"oz"} onChange={e => setNewChem(c=>({...c,unit:e.target.value}))} style={sel}>
                    <optgroup label="Imperial">
                      <option value="oz">Oz (liquid fl oz)</option>
                      <option value="dry oz">Dry Oz</option>
                      <option value="lb">Lb</option>
                      <option value="gal">Gal</option>
                      <option value="pt">Pt</option>
                      <option value="qt">Qt</option>
                    </optgroup>
                    <optgroup label="Metric">
                      <option value="mL">mL</option>
                      <option value="L">L</option>
                      <option value="g">g</option>
                      <option value="kg">kg</option>
                    </optgroup>
                  </select>
                </div>
                <div>
                  <label style={labelT}>Formulation Type</label>
                  <select value={newChem.formType||"L"} onChange={e => setNewChem(c=>({...c,formType:e.target.value}))} style={sel}>
                    <option value="L">L — Liquid Flowable</option>
                    <option value="SC">SC — Suspension Concentrate</option>
                    <option value="CS">CS — Capsule Suspension</option>
                    <option value="E">E — Emulsifiable</option>
                    <option value="EC">EC — Emulsifiable Concentrate</option>
                    <option value="S">S — Soluble Liquid</option>
                    <option value="WDG">WDG — Dispersible Granule</option>
                    <option value="WP">WP — Wettable Powder</option>
                    <option value="D">D — Dry Flowable</option>
                    <option value="A">A — Adjuvant</option>
                  </select>
                </div>
                <div>
                  <label style={labelT}>
                    Container Size
                    <span style={{ fontWeight:600, color: theme.mut, marginLeft:4, textTransform:"none" }}>
                      {chemContainerIsLb(newChem) ? "(lb)" : "(gal)"}
                    </span>
                  </label>
                  <input
                    type="number" min="0" step="0.01"
                    value={newChem.containerSize||""}
                    onChange={e => setNewChem(c=>({...c,containerSize:e.target.value}))}
                    style={inp} placeholder="blank = tote/bulk"
                  />
                </div>
                <div>
                  <label style={labelT}>
                    Price
                    <span style={{ fontWeight:600, color: theme.mut, marginLeft:4, textTransform:"none" }}>
                      {priceIsPerLb(newChem) ? "($/lb)" : "($/gal)"}
                    </span>
                  </label>
                  <input type="number" min="0" step="0.01" value={newChem.price ?? ""}
                    onChange={e => setNewChem(c=>({...c,price:e.target.value}))}
                    style={inp} placeholder="optional" />
                </div>
              </div>
              {chemDupWarning && (
                <div style={{ marginTop:12, padding:"9px 12px", background: theme.tintAmber, border:`1px solid ${theme.amber}`,
                  borderRadius:10, color: theme.amber, fontSize:13, fontWeight:600 }}>
                  ⚠️ Duplicate — {chemDupWarning}
                </div>
              )}
              <button onClick={addManualChem} disabled={!!chemDupWarning} style={{ ...addBtnT(!chemDupWarning), marginTop:14, minHeight:40, padding:"0 20px" }}>+ Add Chemical</button>
            </div>
            )}

            {isMobile && addChemOpen && (
              <div style={{ position:"fixed", inset:0, zIndex:200, display:"flex", flexDirection:"column", justifyContent:"flex-end" }}>
                <div onClick={() => setAddChemOpen(false)} style={{ position:"absolute", inset:0, background:"rgba(10,20,14,0.45)" }} />
                <div style={{ position:"relative", background: theme.canvas, borderRadius:"26px 26px 0 0", padding:"16px 16px 26px", boxShadow:"0 -12px 40px rgba(0,0,0,0.28)", maxHeight:"85vh", overflowY:"auto" }}>
                  <div style={{ width:40, height:4, borderRadius:999, background: theme.dash, margin:"0 auto 14px" }} />
                  <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:16 }}>
                    <div style={{ fontSize:19, fontWeight:800, color: theme.ink }}>New chemical</div>
                    <button onClick={() => setAddChemOpen(false)} style={{ background: theme.fill, border:"none", width:32, height:32, borderRadius:10, color: theme.ink2, fontSize:19, lineHeight:1, cursor:"pointer" }}>×</button>
                  </div>

                  {isPro ? (
                    <button
                      onClick={() => scanLabelRef.current.click()}
                      disabled={scanLabelLoading}
                      style={{ width:"100%", background: theme.tintBlue, color: theme.blue, border:"none", borderRadius:12,
                        padding:12, cursor: scanLabelLoading ? "default" : "pointer", fontSize:14, fontWeight:700,
                        opacity: scanLabelLoading ? 0.7 : 1, marginBottom:16 }}
                    >
                      {scanLabelLoading ? "⏳ Scanning…" : "📷 Scan label to fill in fields"}
                    </button>
                  ) : (
                    <button disabled title="Pro feature" style={{
                      width:"100%", background: theme.fill, color: theme.mut, border:"none", borderRadius:12,
                      padding:12, cursor:"not-allowed", fontSize:14, fontWeight:700, marginBottom:16,
                    }}>📷 Scan label to fill in fields 🔒</button>
                  )}

                  <div style={{ display:"flex", flexDirection:"column", gap:13, marginBottom:18 }}>
                    <div>
                      <label style={{ ...labelT, marginBottom:5 }}>Name</label>
                      <input value={newChem.name} onChange={e => { setNewChem(c=>({...c,name:e.target.value})); setChemDupWarning(""); }} placeholder="Required" style={inp} />
                    </div>
                    <div>
                      <label style={{ ...labelT, marginBottom:5 }}>Active Ingredient</label>
                      <input value={newChem.activeIngredient||""} onChange={e => setNewChem(c=>({...c,activeIngredient:e.target.value}))} placeholder="From the label, e.g. Atrazine 42.2%" style={inp} />
                    </div>
                    <div>
                      <label style={{ ...labelT, marginBottom:5 }}>EPA Reg. No.</label>
                      <input value={newChem.epa} onChange={e => { setNewChem(c=>({...c,epa:e.target.value})); setChemDupWarning(""); }} placeholder="e.g. 524-537" style={inp} />
                    </div>
                    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:9 }}>
                      <div>
                        <label style={{ ...labelT, marginBottom:5 }}>Formulation</label>
                        <select value={newChem.formType||"L"} onChange={e => setNewChem(c=>({...c,formType:e.target.value}))} style={{ ...inp, fontFamily:"inherit" }}>
                          <option value="L">L</option>
                          <option value="E">E</option>
                          <option value="S">S</option>
                          <option value="WDG">WDG</option>
                          <option value="WP">WP</option>
                          <option value="D">D</option>
                          <option value="A">A</option>
                        </select>
                      </div>
                      <div>
                        <label style={{ ...labelT, marginBottom:5 }}>REI</label>
                        <input value={newChem.rei} onChange={e => setNewChem(c=>({...c,rei:e.target.value}))} placeholder="e.g. 12 hr" style={inp} />
                      </div>
                    </div>
                    <div>
                      <label style={{ ...labelT, marginBottom:5 }}>Price ({priceIsPerLb(newChem) ? "$/lb" : "$/gal"})</label>
                      <input type="number" min="0" step="0.01" inputMode="decimal" value={newChem.price ?? ""}
                        onChange={e => setNewChem(c=>({...c,price:e.target.value}))} placeholder="Optional, for cost estimates" style={inp} />
                    </div>
                    <div style={{ marginTop:12 }}>
                      <label style={{ ...labelT, marginBottom:5 }}>Safety data sheet (link)</label>
                      <input value={newChem.sdsUrl||""} onChange={e => setNewChem(c=>({...c,sdsUrl:e.target.value}))}
                        placeholder="https://… the manufacturer's SDS page" style={inp} />
                      <div style={{ fontSize:11.5, color: theme.mut, marginTop:4, lineHeight:1.45 }}>
                        Shown on the field posting. The re-entry display has to carry an SDS for every
                        product applied, so a product without one is flagged there.
                      </div>
                    </div>
                  </div>

                  {chemDupWarning && (
                    <div style={{ marginBottom:14, padding:"9px 12px", background: theme.tintAmber, border:`1px solid ${theme.amber}`,
                      borderRadius:10, color: theme.amber, fontSize:13, fontWeight:600 }}>
                      ⚠️ Duplicate — {chemDupWarning}
                    </div>
                  )}

                  <div style={{ display:"flex", gap:9 }}>
                    <button onClick={() => setAddChemOpen(false)} style={{ flex:1, padding:14, borderRadius:13, border:`1.5px solid ${theme.inputLine}`, background: theme.card, color: theme.ink2, fontSize:15, fontWeight:700, cursor:"pointer" }}>Cancel</button>
                    <button onClick={() => { addManualChem(); setAddChemOpen(false); }} disabled={!!chemDupWarning || !newChem.name || !newChem.epa || !newChem.rei} style={{
                      flex:1, padding:14, borderRadius:13, border:"none", fontSize:15, fontWeight:700,
                      cursor: (chemDupWarning || !newChem.name || !newChem.epa || !newChem.rei) ? "default" : "pointer",
                      background: (chemDupWarning || !newChem.name || !newChem.epa || !newChem.rei) ? theme.fill : theme.header,
                      color:      (chemDupWarning || !newChem.name || !newChem.epa || !newChem.rei) ? theme.mut  : "#fff",
                    }}>Save</button>
                  </div>
                </div>
              </div>
            )}

            <div style={{...cardT, padding: isMobile ? "10px 10px" : "18px 20px"}}>
              <div style={sectionTitleT}>Chemical Library ({chemicals.length})</div>
              {chemicals.length > 8 && (
                <div style={{ marginBottom:10 }}>
                  <input type="search" value={libChemSearch} onChange={e => setLibChemSearch(e.target.value)}
                    placeholder={`Search ${chemicals.length} chemicals by name, ingredient or EPA #…`} aria-label="Search chemicals"
                    style={{ ...inp, width:"100%", boxSizing:"border-box", fontSize: isMobile ? 16 : 13 }} />
                  {libChemSearch && chemicals.filter(libChemMatch).length === 0 && (
                    <div style={{ ...noteT, marginTop:8 }}>No chemicals match “{libChemSearch}”.</div>
                  )}
                </div>
              )}
              {isMobile ? (
                <div style={{ display:"flex", flexDirection:"column", gap:9 }}>
                  {chemicals.filter(libChemMatch).slice(0, libChemLimit).map(c => {
                    const isEditing = editingChemId === c.id;
                    if (isEditing) {
                      const draftIsDryOrLb = chemContainerIsLb(editChemDraft);
                      return (
                        <div key={c.id} style={{ border:`1.5px solid ${theme.green}`, borderRadius:14, padding:"12px 13px", background: theme.card }}>
                          <div style={{ display:"flex", flexDirection:"column", gap:9, marginBottom:10 }}>
                            <div>
                              <label style={{ ...labelT, fontSize:10 }}>Chemical Name</label>
                              <input value={editChemDraft.name||""} onChange={e=>setEditChemDraft(d=>({...d,name:e.target.value}))} style={inp} />
                            </div>
                            <div>
                              <label style={{ ...labelT, fontSize:10 }}>Active Ingredient</label>
                              <input value={editChemDraft.activeIngredient||""} onChange={e=>setEditChemDraft(d=>({...d,activeIngredient:e.target.value}))} style={inp} placeholder="from label" />
                            </div>
                            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:9 }}>
                              <div>
                                <label style={{ ...labelT, fontSize:10 }}>EPA #</label>
                                <input value={editChemDraft.epa||""} onChange={e=>setEditChemDraft(d=>({...d,epa:e.target.value}))} style={inp} />
                              </div>
                              <div>
                                <label style={{ ...labelT, fontSize:10 }}>REI</label>
                                <input value={editChemDraft.rei||""} onChange={e=>setEditChemDraft(d=>({...d,rei:e.target.value}))} style={inp} />
                              </div>
                            </div>
                            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:9 }}>
                              <div>
                                <label style={{ ...labelT, fontSize:10 }}>Unit</label>
                                <select value={editChemDraft.unit||"oz"} onChange={e=>setEditChemDraft(d=>({...d,unit:e.target.value}))} style={{ ...inp, fontFamily:"inherit" }}>
                                  <optgroup label="Imperial">
                                    <option value="oz">oz (liquid)</option>
                                    <option value="dry oz">dry oz</option>
                                    <option value="lb">lb</option>
                                    <option value="gal">gal</option>
                                    <option value="pt">pt</option>
                                    <option value="qt">qt</option>
                                  </optgroup>
                                  <optgroup label="Metric">
                                    <option value="mL">mL</option>
                                    <option value="L">L</option>
                                    <option value="g">g</option>
                                    <option value="kg">kg</option>
                                  </optgroup>
                                </select>
                              </div>
                              <div>
                                <label style={{ ...labelT, fontSize:10 }}>Form. Type</label>
                                <select value={editChemDraft.formType||"L"} onChange={e=>setEditChemDraft(d=>({...d,formType:e.target.value}))} style={{ ...inp, fontFamily:"inherit" }}>
                                  <option value="L">L</option>
                                  <option value="E">E</option>
                                  <option value="S">S</option>
                                  <option value="WDG">WDG</option>
                                  <option value="WP">WP</option>
                                  <option value="D">D</option>
                                  <option value="A">A</option>
                                </select>
                              </div>
                            </div>
                            <div>
                              <label style={{ ...labelT, fontSize:10 }}>Container ({draftIsDryOrLb ? "lb" : "gal"})</label>
                              <input type="number" min="0" step="0.01" value={editChemDraft.containerSize||""} onChange={e=>setEditChemDraft(d=>({...d,containerSize:e.target.value}))} style={inp} placeholder="blank=tote" />
                            </div>
                            <div>
                              <label style={{ ...labelT, fontSize:10 }}>Price ({priceIsPerLb(editChemDraft) ? "$/lb" : "$/gal"})</label>
                              <input type="number" min="0" step="0.01" inputMode="decimal" value={editChemDraft.price ?? ""} onChange={e=>setEditChemDraft(d=>({...d,price:e.target.value}))} style={inp} placeholder="optional" />
                            </div>
                            <div>
                              <label style={{ ...labelT, fontSize:10 }}>Safety data sheet (link)</label>
                              <input value={editChemDraft.sdsUrl||""} onChange={e=>setEditChemDraft(d=>({...d,sdsUrl:e.target.value}))} style={inp} placeholder="https://…" />
                            </div>
                          </div>
                          <div style={{ display:"flex", gap:8 }}>
                            <button onClick={() => setEditingChemId(null)} style={{ flex:1, padding:10, borderRadius:10, border:`1.5px solid ${theme.inputLine}`, background: theme.card, color: theme.ink2, fontWeight:700, fontSize:13, cursor:"pointer" }}>Cancel</button>
                            <button onClick={saveChemEdit} style={{ flex:1, padding:10, borderRadius:10, border:"none", background: theme.green, color:"#fff", fontWeight:700, fontSize:13, cursor:"pointer" }}>Save</button>
                          </div>
                        </div>
                      );
                    }
                    const csVal = parseFloat(c.containerSize);
                    const isDryOrLb = chemContainerIsLb(c);
                    return (
                      <div key={c.id} style={{ background: theme.card, borderRadius:14, padding:"13px 14px", border:`1px solid ${theme.line}`, boxShadow:"0 6px 18px -9px rgba(20,40,26,0.16)", display:"flex", alignItems:"center", gap:12 }}>
                        <span style={{ width:34, height:34, borderRadius:10, background: theme.tintBlue, color: theme.blue, fontSize:10, fontWeight:800, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>{c.formType||"—"}</span>
                        <div style={{ flex:1, minWidth:0 }}>
                          <div style={{ fontSize:14, fontWeight:700, color: theme.ink }}>{c.name}</div>
                          <div style={{ fontSize:11.5, color: c.activeIngredient ? theme.ink2 : theme.amber, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}
                            title={c.activeIngredient ? undefined : "Required on TDA records"}>
                            {c.activeIngredient || "Active ingredient missing"}
                          </div>
                          <div style={{ fontSize:11.5, color: theme.mut, fontFamily:"'Space Grotesk',monospace" }}>
                            EPA {c.epa || "—"}{parsePrice(c.price) != null && ` · $${parsePrice(c.price).toFixed(2)}/${priceIsPerLb(c) ? "lb" : "gal"}`}
                          </div>
                        </div>
                        <div style={{ textAlign:"right", flexShrink:0 }}>
                          <div style={{ fontSize:11, color: theme.mut }}>REI</div>
                          <div style={{ fontSize:13, fontWeight:700, color: theme.ink2 }}>{c.rei || "—"}</div>
                        </div>
                        {isOwner && (
                          <div style={{ display:"flex", flexDirection:"column", gap:6, marginLeft:2, flexShrink:0 }}>
                            <button onClick={() => { setEditingChemId(c.id); setEditChemDraft({...c, containerSize: c.containerSize ?? ""}); }} aria-label={`Edit ${c.name}`}
                              style={{ width:38, height:38, borderRadius:9, background: theme.fill, border:"none", cursor:"pointer", color: theme.ink2, display:"flex", alignItems:"center", justifyContent:"center" }}>
                              <svg width="16" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="M14 6l4 4" /></svg>
                            </button>
                            <button onClick={() => deleteChem(c.id)} aria-label={`Delete ${c.name}`} style={delBtnT}>×</button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {chemicals.length === 0 && (
                    <EmptyLibrary
                      theme={theme} isMobile={isMobile}
                      title="No chemicals yet"
                      blurb="This is the library a ticket draws its tank mix from. Copy each product off its own label — the EPA number and the REI end up on a filed record, so don't work from memory."
                      actions={isOwner ? [
                        { label: "Import a CSV", desc: "Quickest if you already have a product list",
                          onClick: () => chemFileRef.current?.click() },
                        { label: "Download the template", desc: "A blank CSV with the right columns",
                          onClick: downloadChemTemplateCSV },
                      ] : []}
                    />
                  )}
                </div>
              ) : (
              <div style={{ overflowX:"auto" }}>
                <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13 }}>
                  <thead>
                    <tr>{["Chemical Name","Active Ingredient","Form.","EPA #","REI","Unit","Container","Price",""].map(h=>(
                      <th key={h} style={th}>{h}</th>
                    ))}</tr>
                  </thead>
                  <tbody>
                    {chemicals.filter(libChemMatch).slice(0, libChemLimit).map(c => {
                      const isEditing = editingChemId === c.id;
                      if (isEditing) {
                        const draftIsDryOrLb = chemContainerIsLb(editChemDraft);
                        return (
                          <tr key={c.id} style={{ background: theme.fieldTint }}>
                            <td style={{ ...td, boxShadow:`inset 3px 0 0 ${theme.green}` }} colSpan={9}>
                              <div style={{ display:"grid", gridTemplateColumns:"2fr 2fr 1fr 1fr", gap:8, alignItems:"end", padding:"6px 0" }}>
                                <div>
                                  <label style={{ ...labelT, fontSize:10 }}>Chemical Name</label>
                                  <input value={editChemDraft.name||""} onChange={e=>setEditChemDraft(d=>({...d,name:e.target.value}))} style={{ ...inp, fontSize:13, padding:"6px 8px" }} />
                                </div>
                                <div>
                                  <label style={{ ...labelT, fontSize:10 }}>Active Ingredient</label>
                                  <input value={editChemDraft.activeIngredient||""} onChange={e=>setEditChemDraft(d=>({...d,activeIngredient:e.target.value}))} style={{ ...inp, fontSize:13, padding:"6px 8px" }} placeholder="from label" />
                                </div>
                                <div>
                                  <label style={{ ...labelT, fontSize:10 }}>EPA #</label>
                                  <input value={editChemDraft.epa||""} onChange={e=>setEditChemDraft(d=>({...d,epa:e.target.value}))} style={{ ...inp, fontSize:13, padding:"6px 8px" }} />
                                </div>
                                <div>
                                  <label style={{ ...labelT, fontSize:10 }}>REI</label>
                                  <input value={editChemDraft.rei||""} onChange={e=>setEditChemDraft(d=>({...d,rei:e.target.value}))} style={{ ...inp, fontSize:13, padding:"6px 8px" }} />
                                </div>
                                <div>
                                  <label style={{ ...labelT, fontSize:10 }}>Unit</label>
                                  <select value={editChemDraft.unit||"oz"} onChange={e=>setEditChemDraft(d=>({...d,unit:e.target.value}))} style={{ ...sel, fontSize:13, padding:"6px 8px" }}>
                                    <optgroup label="Imperial">
                                      <option value="oz">oz (liquid)</option>
                                      <option value="dry oz">dry oz</option>
                                      <option value="lb">lb</option>
                                      <option value="gal">gal</option>
                                      <option value="pt">pt</option>
                                      <option value="qt">qt</option>
                                    </optgroup>
                                    <optgroup label="Metric">
                                      <option value="mL">mL</option>
                                      <option value="L">L</option>
                                      <option value="g">g</option>
                                      <option value="kg">kg</option>
                                    </optgroup>
                                  </select>
                                </div>
                                <div>
                                  <label style={{ ...labelT, fontSize:10 }}>Form. Type</label>
                                  <select value={editChemDraft.formType||"L"} onChange={e=>setEditChemDraft(d=>({...d,formType:e.target.value}))} style={{ ...sel, fontSize:13, padding:"6px 8px" }}>
                                    <option value="L">L</option>
                                    <option value="SC">SC</option>
                                    <option value="CS">CS</option>
                                    <option value="E">E</option>
                                    <option value="EC">EC</option>
                                    <option value="S">S</option>
                                    <option value="WDG">WDG</option>
                                    <option value="WP">WP</option>
                                    <option value="D">D</option>
                                    <option value="A">A</option>
                                  </select>
                                </div>
                                <div>
                                  <label style={{ ...labelT, fontSize:10 }}>Container ({draftIsDryOrLb ? "lb" : "gal"})</label>
                                  <input type="number" min="0" step="0.01" value={editChemDraft.containerSize||""} onChange={e=>setEditChemDraft(d=>({...d,containerSize:e.target.value}))} style={{ ...inp, fontSize:13, padding:"6px 8px" }} placeholder="blank=tote" />
                                </div>
                                <div>
                                  <label style={{ ...labelT, fontSize:10 }}>Price ({priceIsPerLb(editChemDraft) ? "$/lb" : "$/gal"})</label>
                                  <input type="number" min="0" step="0.01" value={editChemDraft.price ?? ""} onChange={e=>setEditChemDraft(d=>({...d,price:e.target.value}))} style={{ ...inp, fontSize:13, padding:"6px 8px" }} placeholder="optional" />
                                </div>
                                <div style={{ display:"flex", gap:4, alignItems:"flex-end", paddingBottom:1 }}>
                                  <button onClick={saveChemEdit} style={{ ...addBtnT(), minHeight:34, padding:"0 12px", fontSize:12.5 }}>Save</button>
                                  <button onClick={() => setEditingChemId(null)} style={{ ...softBtnT, minHeight:34, padding:"0 10px", fontSize:12.5 }}>Cancel</button>
                                </div>
                              </div>
                            </td>
                          </tr>
                        );
                      }
                      const unitNorm = (c.unit||"oz").toLowerCase().replace(/\s+/g,"");
                      const isDryOz  = unitNorm === "dryoz";
                      const isLb     = unitNorm === "lb" || unitNorm === "lbs";
                      const unitBadge = isDryOz
                        ? <span style={{ background: theme.tintAmber, color: theme.amber, borderRadius:5, padding:"1px 5px", fontSize:10, fontWeight:700, marginLeft:4 }}>→ lb+oz</span>
                        : null;
                      const csVal = parseFloat(c.containerSize);
                      const containerCell = csVal > 0
                        ? <span style={{ background: theme.tintPurple, color: theme.purple, borderRadius:6, padding:"2px 7px", fontSize:11, fontWeight:700, fontFamily:"'Space Grotesk',monospace" }}>
                            {csVal} {chemContainerIsLb(c) ? "lb" : "gal"}
                          </span>
                        : <span style={{ color: theme.mut, fontSize:11.5 }}>tote/bulk</span>;
                      return (
                        <tr key={c.id}>
                          <td style={{ ...td, fontWeight:700, fontSize:13.5 }}>{c.name}</td>
                          <td style={{ ...td, fontSize:12.5, color: theme.ink2 }}>
                            {c.activeIngredient || <span style={{ color: theme.amber, fontWeight:600 }} title="Required on TDA records">— missing</span>}
                          </td>
                          <td style={td}><span style={{ display:"inline-block", minWidth:22, textAlign:"center", background: theme.tintBlue, color: theme.blue, borderRadius:6, padding:"2px 6px", fontSize:10.5, fontWeight:800 }}>{c.formType||"—"}</span></td>
                          <td style={{ ...td, fontFamily:"'Space Grotesk',monospace", fontSize:12.5, color: theme.ink2, whiteSpace:"nowrap" }}>{c.epa}</td>
                          <td style={{ ...td, color: theme.ink2, whiteSpace:"nowrap" }}>{c.rei}</td>
                          <td style={{ ...td, color: theme.ink2, whiteSpace:"nowrap" }}>{c.unit}{unitBadge}</td>
                          <td style={td}>{containerCell}</td>
                          <td style={{ ...td, fontFamily:"'Space Grotesk',monospace", fontSize:12.5, color: theme.ink2, whiteSpace:"nowrap" }}>
                            {parsePrice(c.price) != null ? `$${parsePrice(c.price).toFixed(2)}/${priceIsPerLb(c) ? "lb" : "gal"}` : <span style={{ color: theme.mut }}>—</span>}
                          </td>
                          <td style={{ ...td, whiteSpace:"nowrap", textAlign:"right" }}>
                            {isOwner && <div style={{ display:"inline-flex", gap:6 }}>
                              <button onClick={() => { setEditingChemId(c.id); setEditChemDraft({...c, containerSize: c.containerSize ?? ""}); }} aria-label={`Edit ${c.name}`} title="Edit"
                                style={{ width:30, height:30, borderRadius:8, background: theme.fill, border:"none", cursor:"pointer", color: theme.ink2, display:"flex", alignItems:"center", justifyContent:"center" }}>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="M14 6l4 4" /></svg>
                              </button>
                              <button onClick={() => deleteChem(c.id)} aria-label={`Delete ${c.name}`} title="Delete" style={{ ...delBtnT, width:30, height:30, borderRadius:8 }}>×</button>
                            </div>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              )}
              {(() => {
                const total = chemicals.filter(libChemMatch).length;
                if (total <= libChemLimit) return null;
                return (
                  <button onClick={() => setLibChemLimit(l => l + LIB_PAGE * 2)} style={{
                    ...softBtnT, width:"100%", marginTop:10, padding:"13px 0", fontSize:14 }}>
                    Show more chemicals ({total - libChemLimit} not shown)
                  </button>
                );
              })()}
            </div>

            {/* Pest Library */}
            <div style={{...cardT, padding: isMobile ? "10px 10px" : "18px 20px"}}>
              <div style={sectionTitleT}>Pest / Weed / Disease Library ({pestLibrary.length})</div>
              {isOwner && (
                <div style={{ display:"flex", gap:8, alignItems:"center", marginBottom:12 }}>
                  <input
                    value={newPestName}
                    onChange={e => setNewPestName(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") { addPest(newPestName); setNewPestName(""); } }}
                    placeholder="e.g. Grass Weeds, Aphids…"
                    style={{ ...inp, flex:1 }}
                  />
                  <button onClick={() => { addPest(newPestName); setNewPestName(""); }}
                    style={isMobile ? addBtnT() : { ...addBtnT(), minHeight:40 }}>
                    + Add
                  </button>
                </div>
              )}
              {pestLibrary.length === 0
                ? <p style={{ color: theme.mut, fontSize:13 }}>No pests in library yet.</p>
                : (
                  <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
                    {pestLibrary.map(p => (
                      <span key={p.id} style={{ display:"inline-flex", alignItems:"center", gap:2, background: theme.fill, borderRadius:9, padding: isOwner ? "2px 2px 2px 11px" : "7px 11px", fontSize:13, fontWeight:700, color: theme.ink2 }}>
                        {p.name}
                        {isOwner && (
                          <button onClick={() => deletePest(p.id)} aria-label={`Delete ${p.name}`}
                            style={{ background:"none", border:"none", cursor:"pointer", color: theme.red, fontSize:17, width:28, height:28, lineHeight:1, display:"flex", alignItems:"center", justifyContent:"center" }}>×</button>
                        )}
                      </span>
                    ))}
                  </div>
                )
              }
            </div>
          </div>
        )}

        {/* ══ TEAM MANAGER ══════════════════════════════════════════════════════ */}
        {view === "team" && (
          <div>
            {/* Profile — the farm, who is signed in, and the sign-in actions, all on
                the first screen so Sign out never needs hunting for. */}
            <div style={{ ...acctCardT, padding:0, overflow:"hidden" }}>
              <div style={{ display:"flex", alignItems:"center", gap: isMobile ? 13 : 16, padding: isMobile ? "16px" : "20px 22px" }}>
                <div style={{ width: isMobile ? 48 : 58, height: isMobile ? 48 : 58, borderRadius: isMobile ? 14 : 16, background: theme.green, color:"#fff",
                  display:"flex", alignItems:"center", justifyContent:"center", fontSize: isMobile ? 17 : 20, fontWeight:800, flexShrink:0 }}>{userInitials}</div>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", marginBottom:3 }}>
                    <span style={{ fontSize: isMobile ? 17 : 19, fontWeight:800, color: theme.ink, letterSpacing:"-0.01em" }}>{currentOrg?.name}</span>
                    <span style={{ borderRadius:7, padding:"2px 8px", fontSize:11, fontWeight:800,
                      background: isPro ? theme.tintGreen : theme.fill, color: isPro ? theme.onGreen : theme.mut }}>
                      {isPaidPro ? "Pro" : trialLeft > 0 ? `Pro trial · ${trialLeft}d left` : "Free"}
                    </span>
                  </div>
                  <div style={{ fontSize:13, color: theme.mut, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
                    {session?.user?.email} · {roleLabel}
                  </div>
                </div>
                {!isMobile && !editingOrgName && (
                  <div style={{ display:"flex", gap:8, flexShrink:0 }}>
                    {isOwner && (
                      <button onClick={() => { setOrgNameDraft(currentOrg?.name || ""); setEditingOrgName(true); }} style={softBtnT}>Rename</button>
                    )}
                    <button onClick={() => { setPwChangeOpen(o => !o); setAuthError(""); }} style={softBtnT}>Change password</button>
                    <button onClick={() => supabase.auth.signOut()} style={{ ...softBtnT, color: theme.red }}>Sign out</button>
                  </div>
                )}
              </div>

              {isOwner && editingOrgName && (
                <div style={{ display:"flex", gap:8, alignItems:"center", padding: isMobile ? "0 16px 16px" : "0 22px 18px" }}>
                  <input value={orgNameDraft} onChange={e => setOrgNameDraft(e.target.value)} aria-label="Farm name" autoFocus
                    style={{ ...inp, flex:1, minWidth:0, fontSize: isMobile ? 16 : 13, padding:"8px 10px" }} />
                  <button onClick={async () => {
                    if (!orgNameDraft.trim()) return;
                    const { error } = await supabase.from("organizations").update({ name: orgNameDraft.trim() }).eq("id", currentOrg.id);
                    if (error) showToast(error.message);
                    else { setCurrentOrg(o => ({ ...o, name: orgNameDraft.trim() })); setEditingOrgName(false); }
                  }} style={addBtnT(!!orgNameDraft.trim())}>Save</button>
                  <button onClick={() => setEditingOrgName(false)} style={{ ...softBtnT, minHeight:42 }}>Cancel</button>
                </div>
              )}

              {isMobile && (
                <div>
                  {isOwner && !editingOrgName && acctRow("Rename farm", () => { setOrgNameDraft(currentOrg?.name || ""); setEditingOrgName(true); })}
                  {acctRow("Change password", () => { setPwChangeOpen(o => !o); setAuthError(""); }, { open: pwChangeOpen })}
                  {acctRow("Sign out", () => supabase.auth.signOut(), { danger: true })}
                </div>
              )}

              {pwChangeOpen && (
                <div style={{ borderTop:`1px solid ${theme.line}`, padding: isMobile ? "14px 16px 16px" : "16px 22px 18px" }}>
                  {!isMobile && <div style={{ ...sectionTitleT, marginBottom:8 }}>Change password</div>}
                <div style={{ display:"flex", flexDirection: isMobile ? "column" : "row", gap:8 }}>
                  <input type="password" placeholder="New password" autoComplete="new-password" value={newPassword}
                    onChange={e => { setNewPassword(e.target.value); setAuthError(""); }} style={{ ...inp, flex:1, minWidth:0 }} />
                  <input type="password" placeholder="Confirm new password" autoComplete="new-password" value={newPassword2}
                    onChange={e => { setNewPassword2(e.target.value); setAuthError(""); }}
                    onKeyDown={e => e.key==="Enter" && !authWorking && newPassword && newPassword2 && handleSetNewPassword()}
                    style={{ ...inp, flex:1, minWidth:0 }} />
                </div>
                {authError && <div style={{ fontSize:12.5, color: theme.red, marginTop:8 }}>{authError}</div>}
                <div style={{ display:"flex", gap:8, marginTop:10 }}>
                  <button onClick={handleSetNewPassword} disabled={authWorking || !newPassword || !newPassword2}
                    style={addBtnT(!authWorking && !!newPassword && !!newPassword2)}>{authWorking ? "…" : "Save password"}</button>
                  <button onClick={() => { setPwChangeOpen(false); setNewPassword(""); setNewPassword2(""); setAuthError(""); }}
                    style={softBtnT}>Cancel</button>
                </div>
                </div>
              )}
            </div>

            {acctHead("farm", "Farm", "Plan, location, units, crops, features")}
            {(!isMobile || acctOpen.farm) && (<div style={acctColsT}>
            {/* Org plan */}
            {isOwner && (
              <div style={{ ...acctCardT, display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", gap:8 }}>
                <div>
                  <div style={{ ...sectionTitleT, marginBottom:2 }}>Organization Plan</div>
                  <div style={{ fontSize: isMobile ? 12 : 11, color: theme.mut }}>
                    {isPaidPro ? "⭐ Pro — all members have Pro access"
                      : trialLeft > 0 ? `⭐ Pro trial — ${trialLeft} day${trialLeft === 1 ? "" : "s"} left. AI tools are capped at 25 requests a day during the trial. After it ends, Pro features lock and every record stays.`
                      : "Free — upgrade to give all members Pro access"}
                  </div>
                </div>
                {/* Plan changes are server-side only (Stripe webhook). Until Stripe is
                    wired, upgrades go through email. */}
                {!isPaidPro && (
                  <a href="mailto:bryce@boomlog.app?subject=Upgrade%20to%20BoomLog%20Pro"
                    style={{ ...softBtnT, background: theme.green, color:"#fff", textDecoration:"none" }}>
                    Contact us to upgrade
                  </a>
                )}
              </div>
            )}

            {/* Farm Location */}
            {isOwner && (
              <div style={acctCardT}>
                <div style={{ ...sectionTitleT, marginBottom:6 }}>Farm Location</div>
                <div style={{ ...noteT, marginBottom:10 }}>
                  Used for weather auto-fill on tickets. Enter a city, town, or postal code — works worldwide.
                </div>
                {currentOrg?.farm_zip && (
                  <div style={{ fontSize: isMobile ? 13 : 12, color: theme.onGreen, fontWeight:600, marginBottom:8 }}>
                    Current: {currentOrg.farm_zip}
                    <span style={{ fontWeight:400, color: theme.mut, marginLeft:8, fontFamily: isMobile ? "'Space Grotesk',monospace" : "inherit" }}>
                      ({parseFloat(currentOrg.farm_lat).toFixed(4)}, {parseFloat(currentOrg.farm_lng).toFixed(4)})
                    </span>
                  </div>
                )}
                <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                  <input
                    value={farmZipDraft}
                    onChange={e => setFarmZipDraft(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && saveFarmZip()}
                    placeholder="e.g. Lyford, TX or 78560"
                    style={{ ...inp, flex:1, fontSize: isMobile ? 16 : 13 }}
                  />
                  <button onClick={saveFarmZip} disabled={farmZipSaving || !farmZipDraft.trim()}
                    style={addBtnT(!!farmZipDraft.trim())}>
                    {farmZipSaving ? "Looking up…" : "Find Location"}
                  </button>
                </div>
              </div>
            )}

            {/* Unit System */}
            {isOwner && (
              <div style={acctCardT}>
                <div style={{ ...sectionTitleT, marginBottom:6 }}>Unit System</div>
                <div style={{ ...noteT, marginBottom:10 }}>
                  Sets the measurement system for all members of this org. Data is stored in imperial — metric is a display conversion.
                </div>
                <div style={{ display:"flex", gap: isMobile ? 8 : 6 }}>
                  {[["imperial","Imperial (US)  —  ac, gal, °F, mph"],["metric","Metric (SI)  —  ha, L, °C, km/h"]].map(([val, label]) => (
                    <button key={val}
                      onClick={async () => {
                        const { error } = await supabase.from("organizations").update({ unit_system: val }).eq("id", currentOrg.id);
                        if (error) showToast("Failed to update: " + error.message);
                        else setCurrentOrg(prev => ({ ...prev, unit_system: val }));
                      }}
                      style={{
                        flex:1, padding:"11px 8px", cursor:"pointer", fontSize:13, fontWeight:700, fontFamily:"inherit", lineHeight:1.35,
                        ...pillBtn(currentOrg?.unit_system === val), borderRadius:12,
                      }}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Crops */}
            {isOwner && (
              <div style={acctCardT}>
                <div style={{ ...sectionTitleT, marginBottom:6 }}>Crops</div>
                <div style={{ ...noteT, marginBottom:10 }}>
                  Check every crop your operation grows — these appear as quick-select buttons on new tickets.
                </div>

                {orgCrops.length > 0 && (
                  <div style={{ display:"flex", flexWrap:"wrap", gap: isMobile ? 6 : 5, marginBottom:10 }}>
                    {orgCrops.map(crop => (
                      <span key={crop} style={{ display:"flex", alignItems:"center", gap:2, background: theme.tintGreen, borderRadius:9, padding:"2px 2px 2px 11px", fontSize:13, fontWeight:700, color: theme.onGreen }}>
                        {crop}
                        <button onClick={() => removeOrgCrop(crop)} aria-label={`Remove ${crop}`} style={{ background:"none", border:"none", cursor:"pointer", color: theme.onGreen, opacity:0.7, fontSize:17, width:28, height:28, lineHeight:1, display:"flex", alignItems:"center", justifyContent:"center" }}>×</button>
                      </span>
                    ))}
                  </div>
                )}

                <div style={{ border:`1.5px solid ${theme.inputLine}`, borderRadius:10, overflow:"hidden", marginBottom:8 }}>
                  <button
                    onClick={() => isMobile && setCropListOpen(o => !o)}
                    style={{ width:"100%", padding: isMobile ? "11px 12px" : "8px 12px", background: theme.fill, border:"none", borderBottom: isMobile && !cropListOpen ? "none" : `1px solid ${theme.inputLine}`, display:"flex", justifyContent:"space-between", alignItems:"center", cursor: isMobile ? "pointer" : "default", textAlign:"left", fontFamily:"inherit" }}
                  >
                    <span style={{ fontSize:12, fontWeight:700, color: theme.ink2 }}>Select from list</span>
                    <span style={{ display:"flex", alignItems:"center", gap:6 }}>
                      <span style={{ fontWeight:400, color: theme.mut, fontSize:11 }}>{CROPS_LIST.filter(c => orgCrops.includes(c)).length} / {CROPS_LIST.length}</span>
                      {isMobile && <span style={{ color: theme.mut, fontSize:12 }}>{cropListOpen ? "▲" : "▼"}</span>}
                    </span>
                  </button>
                  {(!isMobile || cropListOpen) && (
                    <div style={isMobile ? {} : { maxHeight:220, overflowY:"auto" }}>
                      {CROPS_LIST.map(crop => {
                        const active = orgCrops.includes(crop);
                        return (
                          <label key={crop} style={{ display:"flex", alignItems:"center", gap: isMobile ? 10 : 8, padding: isMobile ? "10px 12px" : "5px 12px", cursor:"pointer",
                            background: active ? theme.tintGreen : "transparent", borderBottom:`1px solid ${theme.line}` }}>
                            <input type="checkbox" checked={active}
                              onChange={() => active ? removeOrgCrop(crop) : saveOrgCrops([...orgCrops, crop])}
                              style={{ accentColor: theme.green, flexShrink:0, ...(isMobile ? { width:18, height:18, margin:0 } : {}) }} />
                            <span style={{ fontSize: isMobile ? 14 : 13, color: active ? (isMobile ? theme.onGreen : theme.green) : theme.ink, fontWeight: active ? 600 : 400 }}>{crop}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div style={{ display:"flex", gap:8 }}>
                  <input value={cropInput} onChange={e => setCropInput(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && addOrgCrop()}
                    placeholder="Add a crop not in the list above…"
                    style={{ ...inp, flex:1, fontSize: isMobile ? 16 : 13 }} />
                  <button onClick={addOrgCrop} disabled={!cropInput.trim()}
                    style={addBtnT(!!cropInput.trim())}>
                    + Add
                  </button>
                </div>
              </div>
            )}

            {/* Operation Features — opt-in specialty tools */}
            {isOwner && (
              <div style={acctCardT}>
                <div style={{ ...sectionTitleT, marginBottom:6 }}>Operation Features</div>
                <div style={{ ...noteT, marginBottom:10 }}>
                  Turn on specialty tools for your operation. They apply to everyone in this org; turned-off tools stay hidden.
                </div>
                {[
                  ["targetZone", "Target Zone / Spot Spray",
                   "Adds a Target Zone option to Tank Setup. Loads and tank mix are calculated on a reduced rate while the ticket still shows the broadcast gal/acre."],
                ].map(([key, label, desc]) => {
                  const on = !!orgFeatures[key];
                  return (
                    <label key={key} style={toggleCardT(on, theme.purple, theme.tintPurple, { alignItems:"flex-start", marginBottom:6 })}>
                      <input type="checkbox" checked={on}
                        onChange={async e => {
                          const next = { ...orgFeatures, [key]: e.target.checked };
                          const { error } = await supabase.from("organizations").update({ features: next }).eq("id", currentOrg.id);
                          if (error) showToast("Failed to update: " + error.message);
                          else setCurrentOrg(prev => ({ ...prev, features: next }));
                        }}
                        style={{ width:20, height:20, accentColor: theme.purple, flexShrink:0, marginTop:1 }}/>
                      <div>
                        <div style={{ fontWeight:700, fontSize:14, color: on ? theme.purple : theme.ink }}>{label}</div>
                        <div style={{ fontSize: isMobile ? 12 : 11, color: theme.mut, marginTop:2, lineHeight: isMobile ? 1.4 : undefined }}>{desc}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
            </div>)}

            {acctHead("team", "Team", "Members and invites")}
            {(!isMobile || acctOpen.team) && (<div style={acctColsT}>
            {/* Members list */}
            <div style={acctCardT}>
              <div style={sectionTitleT}>Members</div>
              {/* Mobile: one row per member instead of a table, so the role picker
                  can be full size (16px — iOS zooms on smaller inputs). */}
              {isMobile ? (
                <div style={{ display:"flex", flexDirection:"column" }}>
                  {orgMembers.map((m, i) => {
                    const isMe = m.user_id === session.user.id;
                    return (
                      <div key={m.id} style={{ padding:"11px 2px", borderTop: i ? `1px solid ${theme.divider}` : "none" }}>
                        <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom: isOwner && !isMe ? 8 : 2 }}>
                          <div style={{ flex:1, minWidth:0, fontSize:14, fontWeight:600, color: m.status === "pending" ? theme.mut : theme.ink, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
                            {m.invited_email || "—"}
                          </div>
                          <span style={{ flexShrink:0, borderRadius:6, padding:"2px 7px", fontSize:10.5, fontWeight:700,
                            background: m.status === "active" ? theme.tintGreen : theme.tintAmber,
                            color: m.status === "active" ? theme.onGreen : theme.amber }}>{m.status}</span>
                        </div>
                        {isOwner && !isMe ? (
                          <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                            <select value={m.role} onChange={e => changeMemberRole(m, e.target.value)} aria-label="Role" style={{ ...sel, flex:1, padding:"8px 10px" }}>
                              <option value="owner">Owner</option>
                              <option value="member">Member</option>
                              <option value="applicator">Applicator</option>
                              <option value="viewer">Viewer</option>
                            </select>
                            <button onClick={() => removeMember(m)} aria-label={`Remove ${m.invited_email || "member"}`}
                              style={{ flexShrink:0, background: theme.fill, border:"none", borderRadius:10, padding:"0 13px", minHeight:42, cursor:"pointer", color: theme.red, fontSize:13, fontWeight:700, fontFamily:"inherit" }}>Remove</button>
                          </div>
                        ) : (
                          <div style={{ fontSize:12, color: theme.mut, textTransform:"capitalize" }}>{m.role}{isMe ? " · you" : ""}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
              <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
                <thead>
                  <tr>
                    {["Email","Role","Status", isOwner ? "Remove" : ""].filter(Boolean).map(h => (
                      <th key={h} style={{ ...th, padding:"8px" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {orgMembers.map(m => (
                    <tr key={m.id} style={{ borderBottom:`1px solid ${theme.divider}` }}>
                      <td style={{ padding:"6px 8px", color: m.status === "pending" ? theme.mut : theme.ink }}>
                        {m.invited_email || "—"}
                      </td>
                      <td style={{ padding:"6px 8px" }}>
                        {isOwner && m.user_id !== session.user.id ? (
                          <select value={m.role} onChange={e => changeMemberRole(m, e.target.value)} style={{ border:`1px solid ${theme.inputLine}`, borderRadius:7, fontSize:12, padding:"4px 6px", fontFamily:"inherit", background: theme.input, color: theme.ink }}>
                            <option value="owner">Owner</option>
                            <option value="member">Member</option>
                            <option value="applicator">Applicator</option>
                            <option value="viewer">Viewer</option>
                          </select>
                        ) : (
                          <span style={{ fontWeight: m.user_id === session.user.id ? 700 : 400 }}>{m.role}</span>
                        )}
                      </td>
                      <td style={{ padding:"6px 8px" }}>
                        <span style={{
                          background: m.status === "active" ? theme.tintGreen : theme.tintAmber,
                          color: m.status === "active" ? theme.onGreen : theme.amber,
                          borderRadius:4, padding:"2px 6px", fontSize:10, fontWeight:700
                        }}>{m.status}</span>
                      </td>
                      {isOwner && (
                        <td style={{ padding:"6px 8px" }}>
                          {m.user_id !== session.user.id ? (
                            <button onClick={() => removeMember(m)} style={{ background:"none", border:"none", cursor:"pointer", color: theme.red, fontSize:16 }}>×</button>
                          ) : <span style={{ color: theme.mut, fontSize:12 }}>you</span>}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              )}
            </div>

            {/* Invite form — owner only, Pro */}
            {isOwner && proLock(
              <div style={acctCardT}>
                <div style={sectionTitleT}>Invite Someone</div>
                <div style={{ ...noteT, marginBottom:12 }}>
                  Enter their email below, then send them the app link. When they sign up, they will automatically join <strong>{currentOrg?.name}</strong> and see all shared data.
                </div>
                <div style={isMobile
                  ? { display:"flex", flexDirection:"column", gap:10, alignItems:"stretch" }
                  : { display:"flex", gap:8, flexWrap:"wrap", alignItems:"flex-end" }}>
                  <div>
                    <div style={labelT}>Email</div>
                    <input
                      type="email"
                      placeholder="coworker@email.com"
                      value={inviteEmail}
                      onChange={e => setInviteEmail(e.target.value)}
                      style={{ ...inp, width: isMobile ? "100%" : 200 }}
                    />
                  </div>
                  <div>
                    <div style={labelT}>Role</div>
                    <select value={inviteRole} onChange={e => setInviteRole(e.target.value)}
                      style={isMobile ? sel : { ...sel, width:"auto" }}>
                      <option value="member">Member — can create tickets, read settings</option>
                      <option value="applicator">Applicator — applicator view only</option>
                      <option value="viewer">Viewer — read-only</option>
                      <option value="owner">Owner — full access</option>
                    </select>
                  </div>
                  <button
                    onClick={async () => {
                      const email = inviteEmail.trim().toLowerCase();
                      if (!email) return;
                      const { error } = await supabase.from("org_memberships").insert({
                        org_id: currentOrg.id,
                        invited_email: email,
                        role: inviteRole,
                        status: "pending",
                        user_id: null,
                      });
                      if (error) showToast(error.message);
                      else {
                        showToast(`Invite saved for ${email}`, "success");
                        setInviteEmail("");
                        setOrgMembers(prev => [...prev, { id: Date.now(), org_id: currentOrg.id, invited_email: email, role: inviteRole, status: "pending", user_id: null }]);
                      }
                    }}
                    disabled={!inviteEmail.trim()}
                    style={addBtnT(!!inviteEmail.trim())}>
                    Send Invite
                  </button>
                </div>
                <div style={{ marginTop:12, background: theme.fill, borderRadius: isMobile ? 10 : 6, padding:"10px 12px", fontSize: isMobile ? 12 : 11, color: theme.ink2 }}>
                  <strong>App link to share:</strong>{" "}
                  <a href="https://boomlog.app" target="_blank" rel="noopener noreferrer" style={{ color: theme.onGreen }}>
                    boomlog.app
                  </a>
                </div>
              </div>
            )}
            </div>)}

            {acctHead("records", "Records & sharing", "Reports, Sheets export, re-entry posting")}
            {(!isMobile || acctOpen.records) && (<div style={acctColsT}>
            {/* Reporting — the TDA report of every record is free; date ranges and CSV are Pro */}
            <div style={acctCardT}>
              <div style={sectionTitleT}>Reports</div>
              {!isPro && (
                <div style={{ ...noteT, marginBottom:8 }}>
                  The TDA report of all your records is free. Date ranges and CSV export are Pro.
                </div>
              )}
              {proLock(
              <div style={{ display:"flex", alignItems:"center", gap:4, marginBottom:8 }}>
                <input type="date" value={tdaFrom} onChange={e=>setTdaFrom(e.target.value)}
                  style={isMobile ? { ...inp, padding:"8px 8px", flex:1, minWidth:0 } : { border:`1.5px solid ${theme.line}`, borderRadius:5, padding:"6px 6px", fontSize:13, fontFamily:"inherit", flex:1, minWidth:0 }}
                  title="Report from date"/>
                <span style={{ fontSize:12, color: theme.mut, flexShrink:0 }}>–</span>
                <input type="date" value={tdaTo} onChange={e=>setTdaTo(e.target.value)}
                  style={isMobile ? { ...inp, padding:"8px 8px", flex:1, minWidth:0 } : { border:`1.5px solid ${theme.line}`, borderRadius:5, padding:"6px 6px", fontSize:13, fontFamily:"inherit", flex:1, minWidth:0 }}
                  title="Report to date"/>
              </div>
              )}
              <div style={{ display:"flex", gap:8 }}>
                <button onClick={() => isPro && downloadCSV(tickets, currentOrg?.name, isMetric, chemicals)} disabled={!tickets.length || !isPro}
                  title={isPro ? undefined : "CSV export — Pro feature"} style={{
                  ...softBtnT, flex:1, padding:"13px 0", fontSize:14, color: theme.ink, opacity: tickets.length && isPro ? 1 : 0.45,
                  cursor: tickets.length && isPro ? "pointer" : "not-allowed",
                }}>{isPro ? "CSV" : "🔒 CSV"}</button>
                <button onClick={() => {
                  // Free: every record. Pro: the chosen date range.
                  const filtered = !isPro ? tickets : tickets.filter(t => {
                    const fs = t.fieldSchedule || [];
                    const appDate = fs.find(s => s.actualDateEnd)?.actualDateEnd
                                 || fs.find(s => s.actualDateStart)?.actualDateStart;
                    if (tdaFrom && appDate < tdaFrom) return false;
                    if (tdaTo   && appDate > tdaTo)   return false;
                    return true;
                  });
                  if (!filtered.length) return alert("No tickets in selected date range.");
                  downloadTDAReport(filtered, currentOrg?.name, chemicals);
                }} disabled={!tickets.length} style={{
                  ...softBtnT, flex:1, padding:"13px 0", fontSize:14, background: tickets.length ? theme.header : theme.fill,
                  color: tickets.length ? "#fff" : theme.mut, cursor: tickets.length ? "pointer" : "default",
                }}>TDA Report</button>
              </div>
            </div>

            {/* Sheets export token — Pro */}
            {isOwner && proLock(
              <div style={acctCardT}>
                <div style={{ ...sectionTitleT, marginBottom:6 }}>Sheets export</div>
                <div style={{ ...noteT, marginBottom:12 }}>
                  A token for the Google Sheet that pulls your TDA records. It replaces the
                  email and password the Apps Script used to send — delete those from the script
                  once you have switched, and change that password, since it has been sitting in
                  the script.
                </div>

                {exportTokens.filter(t => !t.revoked_at).length === 0 && (
                  <button onClick={createExportToken} disabled={exportWorking} style={addBtnT(!exportWorking)}>
                    {exportWorking ? "…" : "Create export token"}
                  </button>
                )}

                {exportTokens.filter(t => !t.revoked_at).map(t => {
                  const shown = revealedToken === t.id;
                  return (
                    <div key={t.id} style={{ border:`1.5px solid ${theme.inputLine}`, borderRadius:11, padding:"12px 13px" }}>
                      <div style={{ fontSize:11.5, fontWeight:800, color: theme.mut, textTransform:"uppercase", letterSpacing:0.5, marginBottom:5 }}>
                        {t.last_used_at
                          ? `Last used ${new Date(t.last_used_at).toLocaleString()}`
                          : "Never used yet"}
                      </div>
                      <div style={{ fontSize:12, color: theme.ink2, wordBreak:"break-all", fontFamily:"ui-monospace, Consolas, monospace",
                                    background: theme.fill, borderRadius:8, padding:"8px 10px" }}>
                        {shown ? t.token : `${t.token.slice(0, 6)}${"•".repeat(24)}`}
                      </div>
                      <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginTop:10 }}>
                        <button onClick={() => {
                          navigator.clipboard?.writeText(appsScriptSnippet(t.token))
                            .then(() => showToast("Apps Script snippet copied.", "success"))
                            .catch(() => showToast("Could not copy — reveal the token and copy it by hand."));
                        }} style={addBtnT(true)}>Copy Apps Script snippet</button>
                        <button onClick={() => setRevealedToken(shown ? null : t.id)} style={softBtnT}>
                          {shown ? "Hide" : "Reveal"}
                        </button>
                        <button onClick={() => revokeExportToken(t.id)} style={{ ...softBtnT, color: theme.red }}>Revoke</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Field re-entry posting (public QR) — Pro */}
            {isOwner && proLock(
              <div style={acctCardT}>
                <div style={{ ...sectionTitleT, marginBottom:6 }}>Field re-entry posting</div>
                <div style={{ ...noteT, marginBottom:12 }}>
                  A QR code for the field gate. Anyone who scans it sees which fields are still
                  restricted and when each becomes safe — recalculated live, no login. The link
                  reaches that posting and nothing else in BoomLog.
                </div>

                {/* Emergency and regulator contacts — required on the display next to
                    the application information, so a worker who needs them has them. */}
                {(() => {
                  const saved = currentOrg?.posting_contacts || {};
                  const pc    = contactDraft ?? { medical: saved.medical || {}, agency: saved.agency || {} };
                  const set   = (group, key, value) =>
                    setContactDraft({ ...pc, [group]: { ...pc[group], [key]: value } });
                  const filled = g => ["name","address","phone"].every(k => (pc[g]?.[k] || "").trim());
                  const field = (group, key, label, placeholder) => (
                    <div style={{ marginBottom:6 }}>
                      <label style={{ ...labelT, fontSize:10, marginBottom:3 }}>{label}</label>
                      <input value={pc[group]?.[key] || ""} onChange={e => set(group, key, e.target.value)}
                        placeholder={placeholder} style={{ ...inp, padding:"8px 10px", fontSize: isMobile ? 16 : 13 }} />
                    </div>
                  );
                  return (
                    <div style={{ background: (filled("medical") && filled("agency")) ? theme.fill : theme.tintAmber,
                                  border:`1.5px solid ${(filled("medical") && filled("agency")) ? theme.inputLine : theme.amber}`,
                                  borderRadius:10, padding:"10px 12px", marginBottom:12 }}>
                      <div style={{ fontSize:12.5, fontWeight:800, color:(filled("medical") && filled("agency")) ? theme.ink2 : theme.amber, marginBottom:6 }}>
                        {(filled("medical") && filled("agency")) ? "Posting contacts" : "Add the posting contacts"}
                      </div>
                      <div style={{ ...noteT, marginBottom:9 }}>
                        The display has to show a nearby operating medical facility and your state
                        pesticide regulator. BoomLog leaves both blank until you fill them in — a
                        guessed number on an emergency display is worse than none.
                      </div>
                      <div style={{ fontSize:11, fontWeight:800, color: theme.ink2, textTransform:"uppercase", letterSpacing:"0.06em", marginBottom:5 }}>
                        Emergency medical
                      </div>
                      {field("medical", "name",    "Facility",  "e.g. Valley Regional Medical Center")}
                      {field("medical", "address", "Address",   "Street, city, state")}
                      {field("medical", "phone",   "Phone",     "Including area code")}
                      <div style={{ fontSize:11, fontWeight:800, color: theme.ink2, textTransform:"uppercase", letterSpacing:"0.06em", margin:"10px 0 5px" }}>
                        State pesticide regulator
                      </div>
                      {field("agency", "name",    "Agency",  "e.g. Texas Department of Agriculture")}
                      {field("agency", "address", "Address", "Street, city, state")}
                      {field("agency", "phone",   "Phone",   "Including area code")}
                      {contactDraft && (
                        <div style={{ display:"flex", gap:8, marginTop:9 }}>
                          <button onClick={() => setContactDraft(null)} style={{ ...softBtnT, flex:1, padding:"10px 0", fontSize:13, color: theme.ink2 }}>Cancel</button>
                          <button onClick={() => saveOrgContacts(pc)} disabled={contactSaving} style={{
                            ...softBtnT, flex:1, padding:"10px 0", fontSize:13, background: theme.header, color:"#fff",
                          }}>{contactSaving ? "…" : "Save contacts"}</button>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Time zone — required, because re-entry is wall-clock on the farm */}
                <div style={{ background: currentOrg?.timezone ? theme.fill : theme.tintAmber,
                              border: `1.5px solid ${currentOrg?.timezone ? theme.inputLine : theme.amber}`,
                              borderRadius:10, padding:"10px 12px", marginBottom:12 }}>
                  <div style={{ fontSize:12.5, fontWeight:800, color: currentOrg?.timezone ? theme.ink2 : theme.amber, marginBottom:6 }}>
                    {currentOrg?.timezone ? `Farm time zone · ${currentOrg.timezone}` : "Set your farm time zone"}
                  </div>
                  {!currentOrg?.timezone && (
                    <div style={{ ...noteT, marginBottom:8 }}>
                      Re-entry intervals are clock time on the farm. Without this, every time on
                      the posting would be computed in UTC and read hours off.
                    </div>
                  )}
                  <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                    <select
                      value={tzDraft || currentOrg?.timezone || BROWSER_TZ}
                      onChange={e => setTzDraft(e.target.value)}
                      style={{ ...inp, flex:"1 1 180px", minWidth:0, fontSize: isMobile ? 16 : 13, padding:"8px 10px" }}
                    >
                      {TIMEZONES.map(tz => <option key={tz} value={tz}>{tz}</option>)}
                    </select>
                    <button
                      onClick={() => saveOrgTimezone(tzDraft || BROWSER_TZ)}
                      disabled={tzSaving || (!tzDraft && !!currentOrg?.timezone)}
                      style={addBtnT(!tzSaving && (!!tzDraft || !currentOrg?.timezone))}
                    >
                      {tzSaving ? "…" : currentOrg?.timezone ? "Change" : "Save"}
                    </button>
                  </div>
                </div>

                <div style={{ display:"flex", gap:6, alignItems:"flex-end", flexWrap:"wrap", marginBottom:4 }}>
                  <div style={{ flex:"1 1 130px", minWidth:0 }}>
                    <label style={{ ...labelT, marginBottom:5 }}>Show the last</label>
                    <select value={reiWindowDays} onChange={e => setReiWindowDays(Number(e.target.value))}
                      style={{ ...inp, fontSize: isMobile ? 16 : 13, padding:"8px 10px" }}>
                      {[7, 14, 30, 60, 90].map(d => <option key={d} value={d}>{d} days</option>)}
                    </select>
                  </div>
                  <button onClick={createReiLink} disabled={reiWorking || !currentOrg?.timezone}
                    style={addBtnT(!reiWorking && !!currentOrg?.timezone)}>
                    {reiWorking ? "…" : "Create posting link"}
                  </button>
                </div>

                {reiLinks.filter(l => !l.revoked_at).map(l => {
                  const url = reiPostingUrl(l.token);
                  return (
                    <div key={l.id} style={{ border:`1.5px solid ${theme.inputLine}`, borderRadius:11, padding:"12px 13px", marginTop:10 }}>
                      <div style={{ display:"flex", gap:13, alignItems:"center", flexWrap:"wrap" }}>
                        <div id={`rei-qr-${l.id}`} style={{ lineHeight:0, background:"#fff", padding:7, borderRadius:8, border:`1px solid ${theme.line}`, flexShrink:0 }}>
                          <QRCodeSVG value={url} size={96} level="M" marginSize={2} />
                        </div>
                        <div style={{ flex:"1 1 180px", minWidth:0 }}>
                          <div style={{ fontSize:11.5, fontWeight:800, color: theme.mut, textTransform:"uppercase", letterSpacing:0.5 }}>
                            Last {l.window_days} days
                          </div>
                          <div style={{ fontSize:12, color: theme.ink2, wordBreak:"break-all", fontFamily:"ui-monospace, Consolas, monospace", marginTop:3 }}>
                            {url}
                          </div>
                        </div>
                      </div>
                      <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginTop:10 }}>
                        <button onClick={() => {
                          const svg = document.getElementById(`rei-qr-${l.id}`)?.innerHTML || "";
                          printReiPoster(currentOrg?.name, url, svg);
                        }} style={addBtnT(true)}>Print poster</button>
                        <button onClick={() => {
                          navigator.clipboard?.writeText(url)
                            .then(() => showToast("Link copied.", "success"))
                            .catch(() => showToast("Could not copy — select the link above."));
                        }} style={softBtnT}>Copy link</button>
                        <button onClick={() => window.open(url, "_blank")} style={softBtnT}>Preview</button>
                        <button onClick={() => revokeReiLink(l.id)} style={{ ...softBtnT, color: theme.red }}>Revoke</button>
                      </div>
                    </div>
                  );
                })}

                {reiLinks.some(l => l.revoked_at) && (
                  <div style={{ ...noteT, color: theme.mut, marginTop:10 }}>
                    {reiLinks.filter(l => l.revoked_at).length} revoked link
                    {reiLinks.filter(l => l.revoked_at).length > 1 ? "s" : ""} — any poster printed from
                    those shows nothing when scanned.
                  </div>
                )}
              </div>
            )}
            </div>)}

            {acctHead("app", "App", "Appearance and setup guide")}
            {(!isMobile || acctOpen.app) && (<div style={acctColsT}>
            {/* Appearance */}
            <div style={acctCardT}>
              <div style={{ ...sectionTitleT, marginBottom:10 }}>Appearance</div>
              <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:12 }}>
                <span style={{ fontSize:13, fontWeight:600, color: theme.ink }}>Dark mode</span>
                <button onClick={() => setDarkMode(d => !d)} style={{
                  width:46, height:26, borderRadius:13, border:"none", cursor:"pointer", position:"relative",
                  background: darkMode ? theme.green : (theme.dash), transition:"background 0.15s",
                }}>
                  <span style={{
                    position:"absolute", top:2, left: darkMode ? 22 : 2, width:22, height:22, borderRadius:"50%",
                    background: theme.card, boxShadow:"0 1px 3px rgba(0,0,0,0.3)", transition:"left 0.15s",
                  }} />
                </button>
              </div>
              <div style={{ fontSize:13, fontWeight:600, color: theme.ink, marginBottom:8 }}>Accent color</div>
              <div style={{ display:"flex", gap: isMobile ? 12 : 8, padding: isMobile ? "0 4px" : 0 }}>
                {ACCENTS.map(c => (
                  // Mobile: selection is a ring in the ink color (a #333 border vanishes in dark mode).
                  <button key={c} onClick={() => setAccent(c)} title={c} aria-label={`Accent ${c}`} style={{
                    width:34, height:34, borderRadius:"50%", background:c, cursor:"pointer", border:"none",
                    boxShadow: accent === c ? `0 0 0 3px ${theme.card}, 0 0 0 5px ${theme.ink}` : "none",
                  }} />
                ))}
              </div>
            </div>

            {/* Setup guide — the way back in once the wizard is finished or the
                checklist dismissed, so neither is a one-way door. */}
            {isOwner && (
              <div style={acctCardT}>
                <div style={{ ...sectionTitleT, marginBottom:6 }}>Setup Guide</div>
                <div style={{ ...noteT, marginBottom:10 }}>
                  Run through the farm basics again, or bring back the Get Started checklist on your Tickets screen.
                </div>
                <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
                  <button onClick={() => setWizardOpen(true)} style={softBtnT}>Run setup guide</button>
                  {orgFeatures.setupHidden && !setupComplete && (
                    <button onClick={() => markSetupDone({ setupHidden: false })} style={softBtnT}>
                      Show the checklist
                    </button>
                  )}
                </div>
                {!setupComplete && (
                  <div style={{ ...noteT, marginTop:9 }}>
                    {setupSteps.filter(s => !s.done).length} of {setupSteps.length} steps still to do.
                  </div>
                )}
              </div>
            )}
            </div>)}

            <div style={{ height: isMobile ? 14 : 18 }} />
            {/* Danger Zone */}
            {isOwner && (
              <div style={{ ...acctCardT, border:`1px solid ${theme.red}` }}>
                <div style={{ ...sectionTitleT, color: theme.red, marginBottom:4 }}>⚠ Danger Zone</div>
                <div style={{ fontSize:12, color: theme.red, marginBottom:14, fontWeight:600 }}>
                  These actions permanently delete data and cannot be undone.
                </div>

                {[
                  { key:"fields",    label:"Reset Field Library",    desc:"Deletes all fields and their boundaries for this org." },
                  { key:"chemicals", label:"Reset Chemical Library",  desc:"Deletes all chemicals for this org." },
                  { key:"account",   label:"Reset Entire Account",    desc:"Deletes all fields, chemicals, tickets, equipment, applicators, and pests for this org." },
                ].map(({ key, label, desc }, i, all) => (
                  <div key={key} style={i === all.length - 1 ? undefined : { marginBottom:12, paddingBottom:12, borderBottom: `1px solid ${theme.divider}` }}>
                    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:12, flexWrap: isMobile ? "nowrap" : "wrap" }}>
                      <div style={{ minWidth:0 }}>
                        <div style={{ fontWeight:700, fontSize: isMobile ? 14 : 13, color: theme.ink }}>{label}</div>
                        <div style={{ fontSize:12, color: theme.mut, marginTop:2, lineHeight: isMobile ? 1.4 : undefined }}>{desc}</div>
                      </div>
                      <button
                        onClick={() => { setResetAction(resetAction === key ? null : key); setResetConfirm(""); }}
                        style={{ ...softBtnT, background: theme.tintRed, color: theme.red, flexShrink:0 }}>
                        {resetAction === key ? "Cancel" : "Reset…"}
                      </button>
                    </div>

                    {resetAction === key && (
                      <div style={{ marginTop:10, background: theme.tintRed, borderRadius:12, padding:"11px 12px" }}>
                        <div style={{ fontSize:12, fontWeight:700, color: theme.red, marginBottom:8 }}>
                          Type <strong>DELETE</strong> to confirm — this cannot be undone.
                        </div>
                        <div style={{ display:"flex", gap:8 }}>
                          <input
                            value={resetConfirm}
                            onChange={e => setResetConfirm(e.target.value)}
                            placeholder="Type DELETE"
                            style={{ ...inp, flex:1, minWidth:0, borderColor: resetConfirm === "DELETE" ? theme.red : theme.inputLine }}
                          />
                          <button
                            onClick={executeReset}
                            disabled={resetConfirm !== "DELETE" || resetWorking}
                            style={{
                              ...softBtnT, minHeight:42,
                              background: resetConfirm === "DELETE" ? theme.red : theme.fill,
                              color: resetConfirm === "DELETE" ? (darkMode ? "#1a0d0a" : "#fff") : theme.mut,
                              cursor: resetConfirm === "DELETE" ? "pointer" : "default",
                            }}>
                            {resetWorking ? "Deleting…" : "Confirm Delete"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

      </div>

      {/* ── Partial Load Calculator ───────────────────────────────────── */}
      {/* Mounted once, outside filtered.map — an inline panel would unmount as
          soon as the log search box filtered this ticket out of the list. */}
      {view === "log" && calcTicketId && (() => {
        // tickets.find can miss: realtime DELETE, or setTickets([]) on org switch
        const ct = tickets.find(x => x.id === calcTicketId);
        return ct ? (
          <PartialLoadCalc
            key={ct.id}              /* reset state when switching tickets */
            ticket={ct}
            isMetric={isMetric}
            isMobile={isMobile}
            theme={theme}
            onClose={() => setCalcTicketId(null)}
          />
        ) : null;
      })()}

      {/* ── Floating Sector Chat (Pro only) ──────────────────────────── */}

      {isPro && !isViewer && chatOpen && isMobile && (
        <div onClick={() => setChatOpen(false)} style={{ position:"fixed", inset:0, zIndex:999, background:"rgba(10,20,14,0.45)" }} />
      )}
      {isPro && !isViewer && chatOpen && (
        <div style={isMobile ? {
          // Pinned edges, not 100vw — see the partial-load sheet for why.
          position: "fixed", bottom: 0, left: 0, right: 0, height: "90vh", zIndex: 1000,
          background: theme.canvas, borderRadius: "26px 26px 0 0", boxShadow: "0 -12px 40px rgba(0,0,0,0.28)",
          display: "flex", flexDirection: "column", overflow: "hidden",
          fontFamily: "'Hanken Grotesk',system-ui,sans-serif",
        } : {
          // Desktop: a panel docked to the right, under the topbar.
          position: "fixed", top: 84, right: 24, bottom: 24, width: 400, zIndex: 1000,
          background: theme.canvas, border: `1px solid ${theme.line}`, borderRadius: 18,
          boxShadow: "0 18px 50px -12px rgba(10,30,18,0.35)",
          display: "flex", flexDirection: "column", overflow: "hidden",
          fontFamily: "'Hanken Grotesk',system-ui,sans-serif",
        }}>
          {/* Header */}
          <div style={{ padding: isMobile ? "10px 16px 12px" : "14px 16px", flexShrink:0, borderBottom:`1px solid ${theme.line}`, background: isMobile ? "transparent" : theme.card }}>
            {isMobile && <div style={{ width:40, height:4, borderRadius:999, background: theme.dash, margin:"0 auto 12px" }} />}
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:10 }}>
              <div>
                <div style={{ fontSize:9.5, fontWeight:700, letterSpacing:"0.06em", color: theme.mut, textTransform:"uppercase" }}>AI advisor</div>
                <div style={{ fontSize: isMobile ? 18 : 16, fontWeight:800, color: theme.ink }}>Application Sector Advisor</div>
              </div>
              <button onClick={() => setChatOpen(false)} aria-label="Close"
                style={{ background: theme.fill, border:"none", width:32, height:32, borderRadius:10, color: theme.ink2, fontSize:19, lineHeight:1, cursor:"pointer", flexShrink:0 }}>×</button>
            </div>
          </div>

          {/* Messages */}
          <div style={{
            flex: 1, overflowY: "auto", padding: "14px 12px",
            display: "flex", flexDirection: "column", gap: 10,
          }}>
            {chatMessages.length === 0 && (
              <div style={{ color: theme.mut, fontSize: 13, textAlign: "center", marginTop: 32, lineHeight: 1.8, padding: "0 16px" }}>
                Ask about your records — fields sprayed, chemicals used, dates, rates, and more.
              </div>
            )}
            {chatMessages.map((msg, i) => (
              <div key={i} style={{ alignSelf: msg.role === "user" ? "flex-end" : "flex-start", maxWidth: "90%" }}>
                {msg.role === "user" ? (
                  <div style={{
                    background: theme.green, color: "#fff",
                    borderRadius: "18px 18px 4px 18px",
                    padding: "9px 14px", fontSize: isMobile ? 15 : 14, lineHeight: 1.5,
                  }}>{msg.content}</div>
                ) : (
                  <div style={{
                    background: theme.card, border: `1px solid ${theme.line}`,
                    borderRadius: "4px 18px 18px 18px", padding: "11px 13px",
                  }}>{renderReportMarkdown(msg.content)}</div>
                )}
              </div>
            ))}
            {chatLoading && (
              <div style={{ alignSelf: "flex-start", color: theme.mut, fontSize: 13, fontStyle: "italic", padding: "4px 8px" }}>
                Thinking…
              </div>
            )}
            <div ref={chatBottomRef} />
          </div>

          {/* Input row — send button inside the pill */}
          <div style={{
            borderTop: `1px solid ${theme.line}`,
            padding: isMobile ? "10px 12px calc(14px + env(safe-area-inset-bottom))" : "10px 12px",
            flexShrink: 0,
            background: theme.card,
          }}>
            <div style={{
              display: "flex", alignItems: "center",
              background: theme.input, border: `1.5px solid ${theme.inputLine}`,
              borderRadius: 14, overflow: "hidden",
            }}>
              <input
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
                onKeyDown={e => e.key === "Enter" && !e.shiftKey && submitSectorChat()}
                placeholder="Ask anything about your farm…"
                disabled={chatLoading}
                style={{
                  flex: 1, border: "none", outline: "none",
                  fontSize: isMobile ? 16 : 14, padding: "12px 14px",
                  background: "transparent", fontFamily: "inherit",
                  color: theme.ink,
                }}
              />
              <button
                onClick={submitSectorChat}
                disabled={!chatInput.trim() || chatLoading}
                style={{
                  background: !chatInput.trim() || chatLoading ? (theme.fill) : (theme.green),
                  color: !chatInput.trim() || chatLoading ? theme.mut : "#fff", border: "none",
                  borderRadius: 10, margin: 5,
                  width: 44, height: 44, flexShrink: 0,
                  cursor: !chatInput.trim() || chatLoading ? "default" : "pointer",
                  fontSize: 18, display: "flex", alignItems: "center", justifyContent: "center",
                  transition: "background 0.15s",
                }}
              >➤</button>
            </div>
            <div style={{ fontSize: 10, color: theme.mut, textAlign: "center", marginTop: 5 }}>
              AI can make mistakes. Verify important information.
            </div>
          </div>
        </div>
      )}

      {/* Bottom nav — mobile only, replaces the top tab bar */}
      {isMobile && !isViewer && (
        <div style={{
          position:"fixed", left:0, right:0, bottom:0, zIndex:900,
          background: theme.card, borderTop:`1px solid ${theme.inputLine}`,
          padding:"8px 10px max(22px, env(safe-area-inset-bottom))", display:"flex", alignItems:"flex-start",
          boxShadow:"0 -2px 14px rgba(20,40,26,0.12)",
        }}>
          {[
            ["log", "Tickets", <path key="p" d="M8 8h8M8 12h8M8 16h5" />, <rect key="r" x="4" y="3" width="16" height="18" rx="2" />],
            ["applicator", "Cab", <path key="p" d="M3 16V6h11v10M14 9h4l3 3v4h-7" />, <><circle key="c1" cx="7" cy="18" r="2" /><circle key="c2" cx="17.5" cy="18" r="2" /></>],
          ].map(([v,label,inner,outer]) => (
            <button key={v} onClick={() => setView(v)} style={{
              flex:1, background:"none", border:"none", cursor:"pointer",
              display:"flex", flexDirection:"column", alignItems:"center", gap:3, padding:"6px 0",
              color: (view===v || (v==="log" && view==="scouting")) ? theme.green : theme.navOff, fontSize:10, fontWeight:700,
            }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{outer}{inner}</svg>
              <span>{label}</span>
            </button>
          ))}
          <div style={{ flex:1, display:"flex", justifyContent:"center" }}>
            <button
              onClick={() => { setForm(blank()); setEditingId(null); setView("form"); }}
              title="New ticket or scouting"
              style={{
                marginTop:-22, width:58, height:58, borderRadius:20,
                background: theme.header, border:`4px solid ${theme.card}`, color:"#fff",
                display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer",
                boxShadow:"0 10px 22px -6px rgba(14,92,50,0.6)",
              }}
            >
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round"><path d="M12 5v14M5 12h14"/></svg>
            </button>
          </div>
          {[
            ["fieldMgr", "Library", "fieldMgr"],
            ["fieldMap", "Map", "fieldMap"],
          ].map(([v,label,activeKey]) => {
            const active = activeKey === "fieldMgr"
              ? ["fieldMgr","equipMgr","chemMgr"].includes(view)
              : view === activeKey;
            return (
              <button key={v} onClick={() => setView(v)} style={{
                flex:1, background:"none", border:"none", cursor:"pointer",
                display:"flex", flexDirection:"column", alignItems:"center", gap:3, padding:"6px 0",
                color: active ? theme.green : theme.navOff, fontSize:10, fontWeight:700,
              }}>
                {v === "fieldMgr" ? (
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>
                  </svg>
                ) : (
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 4L3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4z"/><path d="M9 4v13.5M15 6.5V20"/>
                  </svg>
                )}
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      )}

      {helpOpen && (
        <HelpDrawer theme={theme} isMobile={isMobile} view={view} onClose={() => setHelpOpen(false)} />
      )}

    </div>
  );
}
