-- Drift risks next to a field: houses, a susceptible crop, water, bees, livestock.
-- A scout notes which side of the field it's on; the app works out which winds would
-- carry spray toward it and warns on the ticket and in the cab when the wind matches.
--
-- Its own table rather than a column on fields: fields can only be edited by owners,
-- and anyone scouting (members, applicators, viewers) should be able to note a risk.

CREATE SEQUENCE IF NOT EXISTS public.drift_hazards_id_seq;

CREATE TABLE IF NOT EXISTS public.drift_hazards (
  id          bigint PRIMARY KEY DEFAULT nextval('public.drift_hazards_id_seq'),
  org_id      uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  field_id    bigint NOT NULL REFERENCES public.fields(id) ON DELETE CASCADE,
  direction   text NOT NULL CHECK (direction IN ('N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW')),  -- side of the field it's on
  kind        text NOT NULL CHECK (kind IN ('houses', 'crop', 'water', 'bees', 'livestock', 'other')),
  traits      text[] NOT NULL DEFAULT '{}',  -- a sensitive crop's herbicide traits (enlist, xtendflex, liberty, rr, conventional, unknown)
  note        text,
  user_id     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  logged_by   text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER SEQUENCE public.drift_hazards_id_seq OWNED BY public.drift_hazards.id;
CREATE INDEX IF NOT EXISTS idx_drift_hazards_field ON public.drift_hazards(org_id, field_id);

ALTER TABLE public.drift_hazards ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.drift_hazards FROM anon;
REVOKE ALL ON SEQUENCE public.drift_hazards_id_seq FROM anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.drift_hazards TO authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE public.drift_hazards_id_seq TO authenticated, service_role;

-- Any active member can see and add; removing one follows the tickets rule: any
-- member except a viewer.
DROP POLICY IF EXISTS drift_hazards_select ON public.drift_hazards;
CREATE POLICY drift_hazards_select ON public.drift_hazards FOR SELECT TO authenticated
USING (org_id = ANY(public.user_org_ids()));

DROP POLICY IF EXISTS drift_hazards_insert ON public.drift_hazards;
CREATE POLICY drift_hazards_insert ON public.drift_hazards FOR INSERT TO authenticated
WITH CHECK (
  org_id = ANY(public.user_org_ids())
  AND EXISTS (SELECT 1 FROM public.fields f WHERE f.id = field_id AND f.org_id = drift_hazards.org_id)
);

DROP POLICY IF EXISTS drift_hazards_delete ON public.drift_hazards;
CREATE POLICY drift_hazards_delete ON public.drift_hazards FOR DELETE TO authenticated
USING (
  org_id = ANY(public.user_org_ids())
  AND NOT EXISTS (
    SELECT 1 FROM public.org_memberships m
    WHERE m.user_id = auth.uid() AND m.org_id = drift_hazards.org_id AND m.role = 'viewer'
  )
);

-- Stamp who added it and when; the browser can't set those itself.
CREATE OR REPLACE FUNCTION public.drift_hazards_stamp_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    NEW.user_id    := auth.uid();
    NEW.logged_by  := auth.jwt() ->> 'email';
    NEW.created_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS drift_hazards_stamp_insert ON public.drift_hazards;
CREATE TRIGGER drift_hazards_stamp_insert
  BEFORE INSERT ON public.drift_hazards
  FOR EACH ROW EXECUTE FUNCTION public.drift_hazards_stamp_insert();

-- A ticket split off for drift waits for one of these winds (shown on the tickets page
-- and in the cab). Empty for ordinary tickets.
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS wait_winds text[] NOT NULL DEFAULT '{}';
