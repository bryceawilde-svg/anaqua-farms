-- Fixes from the RLS audit (issue #17). Only the clear-cut gaps; everything that
-- needs a judgment call is a question on the PR.

-- 1. profiles.plan is server-only, same as organizations.plan
--    (see 20261212004500_org_plan_server_only.sql). The client still reads it to
--    decide Pro, so it must not be writable from the browser. Users keep updating
--    every other profiles column.
CREATE OR REPLACE FUNCTION public.profiles_block_client_plan_change()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' AND NEW.plan IS DISTINCT FROM 'basic' THEN
      RAISE EXCEPTION 'Plan can only be changed by BoomLog billing' USING ERRCODE = '42501';
    ELSIF TG_OP = 'UPDATE' AND NEW.plan IS DISTINCT FROM OLD.plan THEN
      RAISE EXCEPTION 'Plan can only be changed by BoomLog billing' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_block_client_plan_change ON public.profiles;
CREATE TRIGGER profiles_block_client_plan_change
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_block_client_plan_change();

-- 2. SECURITY DEFINER RPCs are for signed-in users only. Postgres grants EXECUTE
--    to PUBLIC by default, which includes anon.
REVOKE EXECUTE ON FUNCTION public.create_organization(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.claim_pending_invites() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.create_field_with_boundary(text, text, text, uuid, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_organization(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_pending_invites() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_field_with_boundary(text, text, text, uuid, uuid) TO authenticated, service_role;

-- 3. match_farmmobile_pucs (created in the dashboard, not in a migration) runs as the
--    caller, so RLS on farmmobile_pucs and fields applies, and signed-out users can't call it.
ALTER FUNCTION public.match_farmmobile_pucs(uuid, bigint, date, integer) SECURITY INVOKER;
REVOKE EXECUTE ON FUNCTION public.match_farmmobile_pucs(uuid, bigint, date, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_farmmobile_pucs(uuid, bigint, date, integer) TO authenticated, service_role;
