-- Every new organization gets Pro free for 30 days. The marketing page promises
-- it ("every Pro feature free for your first 30 days"), so the length lives here
-- and src/utils/trial.js only repeats it for wording.
--
-- Like plan, trial_ends_at is server-only: the browser can't set it on insert or
-- move it later, so the ai-assistant function can trust it the same way it trusts
-- plan. Organizations that already exist get no trial (NULL).

ALTER TABLE public.organizations ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz;

CREATE OR REPLACE FUNCTION public.organizations_set_trial()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Whatever the caller sent, a new org's trial starts now. service_role (billing,
    -- support) may set its own value.
    IF current_user <> 'service_role' OR NEW.trial_ends_at IS NULL THEN
      NEW.trial_ends_at := now() + interval '30 days';
    END IF;
  ELSIF current_user IN ('anon', 'authenticated')
        AND NEW.trial_ends_at IS DISTINCT FROM OLD.trial_ends_at THEN
    RAISE EXCEPTION 'Trial can only be changed by BoomLog billing' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS organizations_set_trial ON public.organizations;
CREATE TRIGGER organizations_set_trial
  BEFORE INSERT OR UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.organizations_set_trial();
