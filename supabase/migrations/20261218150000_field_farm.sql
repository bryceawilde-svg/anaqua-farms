-- Fields keep the farm (grouping) they came in under from Deere, FieldView,
-- Case IH, Ag Leader and the like, so fields can be filtered and picked by farm.
ALTER TABLE public.fields ADD COLUMN IF NOT EXISTS farm text;
