-- Crew (inviting members), REI gate postings and the Sheets export are Pro
-- features. The app hides them on the free plan; this makes the database refuse
-- them too, so the browser can't get around it.
--
-- Only requests from the browser (anon / authenticated) are checked. SECURITY
-- DEFINER functions such as create_organization (which adds the owner) and
-- claim_pending_invites, and service_role, are unaffected. Rows that already
-- exist keep working; only new ones are refused.
--
-- Not SECURITY DEFINER: current_user has to stay the caller's role for the check,
-- and the caller can already read their own organization row.

CREATE OR REPLACE FUNCTION public.require_pro_org()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated')
     AND NOT EXISTS (SELECT 1 FROM organizations WHERE id = NEW.org_id AND plan = 'pro') THEN
    RAISE EXCEPTION '% is a BoomLog Pro feature', TG_ARGV[0] USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS org_memberships_require_pro ON public.org_memberships;
CREATE TRIGGER org_memberships_require_pro
  BEFORE INSERT ON public.org_memberships
  FOR EACH ROW EXECUTE FUNCTION public.require_pro_org('Inviting crew');

DROP TRIGGER IF EXISTS rei_links_require_pro ON public.rei_links;
CREATE TRIGGER rei_links_require_pro
  BEFORE INSERT ON public.rei_links
  FOR EACH ROW EXECUTE FUNCTION public.require_pro_org('Field re-entry posting');

DROP TRIGGER IF EXISTS export_tokens_require_pro ON public.export_tokens;
CREATE TRIGGER export_tokens_require_pro
  BEFORE INSERT ON public.export_tokens
  FOR EACH ROW EXECUTE FUNCTION public.require_pro_org('Sheets export');
