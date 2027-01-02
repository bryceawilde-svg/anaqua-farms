// Local date in YYYY-MM-DD. toISOString() is UTC, which rolls the date forward
// in the evening west of UTC (after 6 PM Central in winter).
export function localDateYMD(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
