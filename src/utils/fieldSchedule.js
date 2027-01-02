// Field schedule helpers.

// Put the weather fetched when a field started onto that field, by id, in the
// latest copy of the schedule. Everything else in the schedule (stop times, other
// fields' starts) is kept as it is now, not as it was when Start was tapped (#97).
// Returns the schedule unchanged if the field is no longer on it.
export function mergeFieldWeather(schedule, fieldId, weather) {
  const list = schedule || [];
  if (!weather || !list.some(fs => fs.id === fieldId)) return list;
  return list.map(fs => fs.id === fieldId ? { ...fs, fieldWeather: weather } : fs);
}
