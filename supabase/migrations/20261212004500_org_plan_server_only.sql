-- organizations.plan may only be changed server-side (the Stripe webhook, running as
-- service_role) — never by the browser. Owners keep editing every other org column
-- (name, timezone, features, unit_system, farm location, crops, posting_contacts).
--
-- A trigger rather than column privileges, so new org columns don't need new GRANTs.
-- current_user is 'anon' / 'authenticated' for PostgREST requests from the client;
-- SECURITY DEFINER functions (e.g. org creation) and service_role are unaffected.

CREATE OR REPLACE FUNCTION public.organizations_block_client_plan_change()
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

DROP TRIGGER IF EXISTS organizations_block_client_plan_change ON public.organizations;
CREATE TRIGGER organizations_block_client_plan_change
  BEFORE INSERT OR UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.organizations_block_client_plan_change();
