-- Follow-ups from the RLS audit (issue #17, PR #21), as Bryce approved them.

-- 1. Signed-out users get no table access at all. Nothing in the app reads tables
--    before sign-in; the gate page and the Sheets export go through edge functions
--    that use the service role. RLS stays on as the second layer.
REVOKE ALL ON TABLE
  public.fields, public.chemicals, public.equipment, public.licensed_applicators,
  public.non_licensed_applicators, public.tickets, public.crop_seasons, public.pests,
  public.profiles, public.organizations, public.org_memberships, public.rei_links,
  public.export_tokens
FROM anon;

-- Tables created later don't get anon access by default either.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon;

-- 2. Drop the legacy "row has no org yet, so the creating user can reach it" fallback.
--    The audit on 2026-12-14 showed 0 rows with org_id NULL in every table, and the
--    app doesn't let a user in until they belong to an organization.

-- Fields, chemicals, equipment, applicators, crop seasons, pests: members read, owners write
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT * FROM (VALUES
    ('fields', 'fields'),
    ('chemicals', 'chemicals'),
    ('equipment', 'equipment'),
    ('licensed_applicators', 'lic_app'),
    ('non_licensed_applicators', 'nonlic_app'),
    ('crop_seasons', 'crop_seasons'),
    ('pests', 'pests')
  ) AS v(tbl, prefix)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t.prefix || '_select', t.tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t.prefix || '_insert', t.tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t.prefix || '_update', t.tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t.prefix || '_delete', t.tbl);

    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (org_id = ANY(public.user_org_ids()))',
                   t.prefix || '_select', t.tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT WITH CHECK (org_id = ANY(public.user_owner_org_ids()))',
                   t.prefix || '_insert', t.tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE USING (org_id = ANY(public.user_owner_org_ids()))',
                   t.prefix || '_update', t.tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE USING (org_id = ANY(public.user_owner_org_ids()))',
                   t.prefix || '_delete', t.tbl);
  END LOOP;
END $$;

-- Tickets: same rules as 20260602211052_applicator_view_team_queue.sql, minus the fallback
DROP POLICY IF EXISTS tickets_select ON public.tickets;
CREATE POLICY tickets_select ON public.tickets FOR SELECT TO authenticated
USING (
  org_id = ANY(user_org_ids())
  AND (
    team_view = true
    OR NOT EXISTS (
      SELECT 1 FROM public.org_memberships m
      WHERE m.user_id = auth.uid() AND m.org_id = tickets.org_id AND m.role = 'viewer'
    )
  )
);

DROP POLICY IF EXISTS tickets_insert ON public.tickets;
CREATE POLICY tickets_insert ON public.tickets FOR INSERT TO authenticated
WITH CHECK (
  org_id = ANY(user_org_ids())
  AND NOT EXISTS (
    SELECT 1 FROM public.org_memberships m
    WHERE m.user_id = auth.uid() AND m.org_id = tickets.org_id AND m.role = 'viewer'
  )
);

DROP POLICY IF EXISTS tickets_update ON public.tickets;
CREATE POLICY tickets_update ON public.tickets FOR UPDATE TO authenticated
USING (
  org_id = ANY(user_org_ids())
  AND NOT EXISTS (
    SELECT 1 FROM public.org_memberships m
    WHERE m.user_id = auth.uid() AND m.org_id = tickets.org_id AND m.role = 'viewer'
  )
);

DROP POLICY IF EXISTS tickets_delete ON public.tickets;
CREATE POLICY tickets_delete ON public.tickets FOR DELETE TO authenticated
USING (
  org_id = ANY(user_org_ids())
  AND NOT EXISTS (
    SELECT 1 FROM public.org_memberships m
    WHERE m.user_id = auth.uid() AND m.org_id = tickets.org_id AND m.role = 'viewer'
  )
);

-- 3. People join an organization only by accepting an invite. From the browser an
--    owner can add a pending invite (by email, no user attached) and change a
--    member's role, but can't attach a user account or activate a membership
--    directly. claim_pending_invites() (SECURITY DEFINER) still activates invites.
DROP POLICY IF EXISTS memberships_insert ON public.org_memberships;
CREATE POLICY memberships_insert ON public.org_memberships FOR INSERT WITH CHECK (
  org_id = ANY(public.user_owner_org_ids())
  AND status = 'pending'
  AND user_id IS NULL
);

CREATE OR REPLACE FUNCTION public.org_memberships_block_client_identity_change()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND (
       NEW.org_id        IS DISTINCT FROM OLD.org_id
    OR NEW.user_id       IS DISTINCT FROM OLD.user_id
    OR NEW.invited_email IS DISTINCT FROM OLD.invited_email
    OR NEW.status        IS DISTINCT FROM OLD.status
  ) THEN
    RAISE EXCEPTION 'Only the role of a membership can be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS org_memberships_block_client_identity_change ON public.org_memberships;
CREATE TRIGGER org_memberships_block_client_identity_change
  BEFORE UPDATE ON public.org_memberships
  FOR EACH ROW EXECUTE FUNCTION public.org_memberships_block_client_identity_change();
