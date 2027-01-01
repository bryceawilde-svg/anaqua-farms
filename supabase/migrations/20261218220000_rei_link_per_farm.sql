-- Every farm gets its field re-entry posting link when it is created, so nobody
-- has to ask for one. The link is permanent: the page behind it recomputes live,
-- and the only way to a new code is "Replace link" in the app.
--
-- The link is made by the database, not the browser, so it does not go through
-- require_pro_org (which only checks anon / authenticated). New farms start on
-- the Pro trial anyway; when a trial or plan lapses the posting keeps working —
-- only the card in the app locks. A QR at a field gate going dead is worse.
--
-- SECURITY DEFINER because the owner's membership row does not exist yet when an
-- AFTER INSERT on organizations fires, so the rei_links insert policy would refuse.

-- 18 random bytes -> 24 base64url chars, the same shape newReiToken() makes and
-- the rei_links CHECK / the /r/<token> route accept.
CREATE OR REPLACE FUNCTION public.new_rei_token()
RETURNS text LANGUAGE sql VOLATILE SET search_path = public, extensions AS $$
  SELECT translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_');
$$;

CREATE OR REPLACE FUNCTION public.organizations_create_rei_link()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  INSERT INTO rei_links (org_id, token, window_days, created_by)
  VALUES (NEW.id, public.new_rei_token(), 30, NEW.created_by);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.organizations_create_rei_link() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.new_rei_token() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS organizations_create_rei_link ON public.organizations;
CREATE TRIGGER organizations_create_rei_link
  AFTER INSERT ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.organizations_create_rei_link();

-- Farms that already exist and have no active link get one now. Farms that have
-- one or more keep exactly what they have: a link may be on a printed poster.
INSERT INTO rei_links (org_id, token, window_days, created_by)
SELECT o.id, public.new_rei_token(), 30, o.created_by
FROM organizations o
WHERE NOT EXISTS (
  SELECT 1 FROM rei_links l
  WHERE l.org_id = o.id
    AND l.revoked_at IS NULL
    AND (l.expires_at IS NULL OR l.expires_at > now())
);

-- Not yet: a unique index on rei_links(org_id) WHERE revoked_at IS NULL. A farm
-- that already has two active links would make it fail; add it once those are
-- down to one.
