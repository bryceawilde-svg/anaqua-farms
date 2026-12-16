-- 30-day Pro trial for new farms, with a daily cap on AI requests during it.
--
-- trial_ends_at is set by the database when an organization is created and the
-- browser can't set or move it, same as plan. Existing organizations get no trial
-- (NULL). A farm counts as Pro while plan = 'pro' or its trial is still running.

ALTER TABLE public.organizations ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz;

CREATE OR REPLACE FUNCTION public.organizations_set_trial()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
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

-- Crew invites, REI postings and Sheets export tokens: Pro or a running trial.
CREATE OR REPLACE FUNCTION public.require_pro_org()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated')
     AND NOT EXISTS (SELECT 1 FROM organizations WHERE id = NEW.org_id
                     AND (plan = 'pro' OR trial_ends_at > now())) THEN
    RAISE EXCEPTION '% is a BoomLog Pro feature', TG_ARGV[0] USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- One row per AI request made on a trial, so the ai-assistant function can cap
-- them per day. Only the function (service role) reads or writes it: RLS is on
-- with no policies, so the browser can neither see nor clear the count.
CREATE TABLE IF NOT EXISTS public.ai_usage (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id     uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id    uuid,
  action     text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_usage_org_created ON public.ai_usage (org_id, created_at);
ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_usage FROM anon, authenticated;
