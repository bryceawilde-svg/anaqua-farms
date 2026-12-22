-- A drift risk can be pinned at its real spot on the map, not just noted as a side of
-- the field. A house beside three fields is three rows (one per field) with the same
-- lat/lng. Risks noted by side only keep these columns empty and work as before.
--   distance_ft  feet from the pin to the nearest edge of that field's boundary
--   avoid_winds  winds that would carry spray from that field to the pin
-- Both are worked out from the boundary when the pin is saved.

ALTER TABLE public.drift_hazards
  ADD COLUMN IF NOT EXISTS lat         double precision,
  ADD COLUMN IF NOT EXISTS lng         double precision,
  ADD COLUMN IF NOT EXISTS distance_ft integer,
  ADD COLUMN IF NOT EXISTS avoid_winds text[] NOT NULL DEFAULT '{}';

ALTER TABLE public.drift_hazards DROP CONSTRAINT IF EXISTS drift_hazards_pin_check;
ALTER TABLE public.drift_hazards ADD CONSTRAINT drift_hazards_pin_check CHECK (
  (lat IS NULL) = (lng IS NULL)
  AND (lat IS NULL OR (lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180))
  AND (distance_ft IS NULL OR distance_ft >= 0)
  AND avoid_winds <@ ARRAY['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
);
