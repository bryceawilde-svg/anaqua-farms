// Tank and load math for the mix sheet. Pure functions, so they can be tested.
const OZ_PER_GAL = 128;

// Spot sprayers only cover part of each acre. The broadcast gal/acre stays on the
// ticket for the operator; every tank and load calculation uses the reduced rate.
export function calcGpa({ galPerAcre, targetZone, targetZonePct }) {
  const gpa = parseFloat(galPerAcre)    || 0;
  const pct = parseFloat(targetZonePct) || 0;
  return targetZone && pct > 0 && pct < 100 ? gpa * (1 - pct / 100) : gpa;
}

export function calcTotals({ tankSize, galPerAcre, targetZone, targetZonePct, totalAcres, ratePerAcre }) {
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

// Back-calc rate/acre from amount per tank.
// For liquid oz chemicals: amount is in gallons → multiply by OZ_PER_GAL.
// For dry/lb chemicals: amount is already in the rate unit (oz or lb) → no conversion.
export function rateFromGalPerTank(galPerTank, acreLoads, isDryUnit) {
  if (!galPerTank || !acreLoads || acreLoads <= 0) return "";
  const factor = isDryUnit ? 1 : OZ_PER_GAL;
  return ((parseFloat(galPerTank) * factor) / acreLoads).toFixed(2);
}

// Product for the short last load (or the only load, when the job is under one
// tank), in the rate unit. Always the rate × the acres that load covers, the same
// whether the product was entered per acre or per tank: a fixed per-tank dose in a
// tank filled only for those acres would put on more than the saved rate (#71).
export function lastLoadAmountRaw(calc, lessThanOneTank) {
  if (calc.partialPerTankRaw > 0) return calc.partialPerTankRaw;
  // Load count snapped to a whole tank and partialAcres to 0: the one load is a full tank.
  return lessThanOneTank ? calc.totalPerTankRaw : 0;
}
