-- A price on each library chemical, so a ticket can show a rough cost per acre,
-- per load and in total. It is an estimate for the farm's own planning: it never
-- goes onto a ticket, a printout or any TDA record, and tickets resolve it by
-- product name at view time rather than snapshotting it.
--
-- Same basis as container_size: dollars per gallon for liquids, dollars per lb
-- for dry formulations (the app decides which with chemContainerIsLb).
ALTER TABLE chemicals ADD COLUMN IF NOT EXISTS price numeric;

COMMENT ON COLUMN public.chemicals.price IS
  'Estimated cost: $ per gal (liquid) or $ per lb (dry), same basis as container_size. Planning only; not part of any regulatory record.';
