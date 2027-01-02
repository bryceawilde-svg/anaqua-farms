// Rate units. A product is stocked in one unit (gal) but its label gives the rate in
// another (32 fl oz/ac). A ticket row can carry its own `rateUnit`; the row's math, its
// printed amounts and its record then all use that unit, and nothing is converted on the
// record. "oz" means fluid ounces for a liquid, as everywhere else in the app.
import { rateFromGalPerTank } from "./mixMath.js";
import { GAL_TO_L, LB_TO_KG } from "./units.js";

const OZ_PER_GAL = 128;

// Rate units → gal (liquid basis) or lb (dry basis).
export const TO_GAL = { oz: 1 / OZ_PER_GAL, gal: 1, pt: 1 / 8, qt: 1 / 4, l: 1 / GAL_TO_L, ml: 1 / (GAL_TO_L * 1000) };
export const TO_LB  = { oz: 1 / 16, dryoz: 1 / 16, lb: 1, g: 1 / (LB_TO_KG * 1000), kg: 1 / LB_TO_KG };

// Unit spellings seen in libraries and tickets: "dry oz", "oz (dry)", "fl oz"…
export function unitKey(unit) {
  const u = (unit || "oz").toLowerCase().replace(/[\s()._-]+/g, "");
  if (u === "dryoz" || u === "ozdry") return "dryoz";
  if (u === "floz" || u === "ozfl" || u === "ozliquid" || u === "liquidoz") return "oz";
  if (u === "lbs") return "lb";
  return u;
}

const table = (dry) => (dry ? TO_LB : TO_GAL);

// The library product as this row uses it: same product, in the row's own rate unit.
export const withRateUnit = (chem, row) =>
  chem && row?.rateUnit && row.rateUnit !== chem.unit ? { ...chem, unit: row.rateUnit } : chem;

// Units offered for a product: the label units, with the library's own unit always there.
export function rateUnitOptions(libUnit, dry) {
  const own = libUnit || "oz", f = table(dry);
  if (!f[unitKey(own)]) return [own];
  const label = dry ? ["dry oz", "lb"] : ["oz", "pt", "qt", "gal"];
  const rest = label.filter(u => f[unitKey(u)] !== f[unitKey(own)]);
  return [...rest, own].sort((a, b) => f[unitKey(a)] - f[unitKey(b)]);
}

export const rateUnitLabel = (unit, dry) => (!dry && unitKey(unit) === "oz" ? "fl oz" : unit);

// Same dose in another unit: 0.25 gal → "32" oz. Blank or unknown units come back as they were.
export function convertRate(value, from, to, dry) {
  const n = parseFloat(value), f = table(dry), a = f[unitKey(from)], b = f[unitKey(to)];
  if (!Number.isFinite(n) || !a || !b) return value;
  return String(+((n * a) / b).toFixed(4));
}

// Rate per acre from an amount per tank, in the product's rate unit. Liquids are entered
// in gallons per tank whatever the rate unit is; dry products in the rate unit itself.
export function rateFromTankAmount(amount, acreLoads, unit, dry) {
  const f = TO_GAL[unitKey(unit)];
  if (dry || !f || unitKey(unit) === "oz") return rateFromGalPerTank(amount, acreLoads, dry);
  if (!parseFloat(amount) || !(acreLoads > 0)) return "";
  return (parseFloat(amount) / f / acreLoads).toFixed(4);
}
