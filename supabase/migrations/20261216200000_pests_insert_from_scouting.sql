-- Let anyone who can scout add a pest to the library from the scouting form.
-- Before: only owners could insert pests (20261214150000_rls_audit_followups.sql).
-- Now: any active member of the org except viewers can insert. Renaming and
-- deleting pests stays owner-only.
DROP POLICY IF EXISTS pests_insert ON public.pests;
CREATE POLICY pests_insert ON public.pests FOR INSERT TO authenticated
WITH CHECK (
  org_id = ANY(public.user_org_ids())
  AND NOT EXISTS (
    SELECT 1 FROM public.org_memberships m
    WHERE m.user_id = auth.uid() AND m.org_id = pests.org_id AND m.role = 'viewer'
  )
);
