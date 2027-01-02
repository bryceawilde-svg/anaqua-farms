// Per-tank amounts as the crew measures them: "X gal Y oz", "X lb Y oz", or
// snapped to ¼ gal. Used on the ticket's mix table and the printed mix sheet.

const OZ_PER_GAL = 128;
const OZ_PER_LB = 16;

// Under one oz, show a tenth so a small amount never reads as zero.
function underOne(v, unit) {
  const tenth = Math.round(v * 10) / 10;
  return tenth > 0 ? `${tenth} ${unit}` : `<0.1 ${unit}`;
}

// Round to whole oz first, then split, so a remainder can't round up to a full unit
// ("1 gal 128 oz").
function split(total, per, bigUnit, smallUnit) {
  if (total < 0.5) return underOne(total, smallUnit);
  const r = Math.round(total);
  const big = Math.floor(r / per);
  const small = r % per;
  if (big === 0) return `${small} ${smallUnit}`;
  if (small === 0) return `${big} ${bigUnit}`;
  return `${big} ${bigUnit} ${small} oz`;
}

// Format oz total as "X gal Y oz" breakdown
export function fmtOzAsTankMeasure(totalOz) {
  if (!totalOz || isNaN(totalOz) || totalOz <= 0) return null;
  return split(totalOz, OZ_PER_GAL, "gal", "oz");
}

// Format dry-oz value as "X lb Y oz" (16 dry oz = 1 lb)
export function fmtDryOzAsLbOz(totalDryOz) {
  if (!totalDryOz || isNaN(totalDryOz) || totalDryOz <= 0) return null;
  return split(totalDryOz, OZ_PER_LB, "lb", "dry oz");
}

// Snap oz to the nearest ¼ gal ("1½ gal"). Under ⅛ gal it would snap to nothing,
// so show the oz instead.
export function fmtOzAsDecimalGal(totalOz) {
  if (!totalOz || isNaN(totalOz) || totalOz <= 0) return null;
  const gals = totalOz / OZ_PER_GAL;
  const rounded = Math.round(gals * 4) / 4;
  if (rounded === 0) return fmtOzAsTankMeasure(totalOz);
  const whole = Math.floor(rounded);
  const frac  = Math.round((rounded - whole) * 4); // 0,1,2,3 → 0,¼,½,¾
  const fracStr = ["", "¼", "½", "¾"][frac] || "";
  if (whole === 0) return `${fracStr} gal`;
  return fracStr ? `${whole}${fracStr} gal` : `${whole} gal`;
}
