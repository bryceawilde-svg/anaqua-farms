-- One active posting link per farm. The app already shows only one; this makes
-- the database refuse a second. "Replace link" in the app revokes the old link
-- before inserting the new one (and restores it if the insert fails), so it
-- works within this rule.
CREATE UNIQUE INDEX IF NOT EXISTS rei_links_one_active_per_org
  ON public.rei_links (org_id)
  WHERE revoked_at IS NULL;
