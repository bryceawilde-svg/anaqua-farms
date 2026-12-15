-- Scouting list: scouts log what they find in a field; the office works a running list
-- of open problems; an observation is crossed off automatically once a ticket that
-- targets that pest has that field marked finished.
--
-- Pests are matched by name, the way tickets already store them: tickets.target_pest
-- holds a list of pest names (picked from the pest library or typed), not pest ids.
-- Matching is case-insensitive and ignores surrounding spaces.

-- 1. Table ---------------------------------------------------------------------------

CREATE SEQUENCE IF NOT EXISTS public.scouting_observations_id_seq;

CREATE TABLE IF NOT EXISTS public.scouting_observations (
  id             bigint PRIMARY KEY DEFAULT nextval('public.scouting_observations_id_seq'),
  org_id         uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id        uuid REFERENCES auth.users(id) ON DELETE SET NULL,  -- who logged it
  logged_by      text,                                               -- their email, for the list
  field_id       bigint NOT NULL REFERENCES public.fields(id) ON DELETE CASCADE,
  pest           text NOT NULL CHECK (btrim(pest) <> ''),
  pressure       text NOT NULL CHECK (pressure IN ('light', 'moderate', 'heavy', 'at_threshold')),
  notes          text,
  observed_at    timestamptz NOT NULL DEFAULT now(),
  status         text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'sprayed', 'dismissed')),
  ticket_id      bigint REFERENCES public.tickets(id) ON DELETE SET NULL,  -- set when sprayed
  closed_at      timestamptz,
  dismiss_reason text
);

ALTER SEQUENCE public.scouting_observations_id_seq OWNED BY public.scouting_observations.id;

CREATE INDEX IF NOT EXISTS idx_scouting_org_status ON public.scouting_observations(org_id, status);
CREATE INDEX IF NOT EXISTS idx_scouting_field_open ON public.scouting_observations(field_id) WHERE status = 'open';

-- 2. Access --------------------------------------------------------------------------
-- Any active member of the org can log and see observations (viewers and applicators
-- included: scouts may be any of them). Dismissing and deleting follow the tickets
-- rule: any member except a viewer.

ALTER TABLE public.scouting_observations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.scouting_observations FROM anon;
REVOKE ALL ON SEQUENCE public.scouting_observations_id_seq FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.scouting_observations TO authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE public.scouting_observations_id_seq TO authenticated, service_role;

DROP POLICY IF EXISTS scouting_select ON public.scouting_observations;
CREATE POLICY scouting_select ON public.scouting_observations FOR SELECT TO authenticated
USING (org_id = ANY(public.user_org_ids()));

DROP POLICY IF EXISTS scouting_insert ON public.scouting_observations;
CREATE POLICY scouting_insert ON public.scouting_observations FOR INSERT TO authenticated
WITH CHECK (org_id = ANY(public.user_org_ids()));

DROP POLICY IF EXISTS scouting_update ON public.scouting_observations;
CREATE POLICY scouting_update ON public.scouting_observations FOR UPDATE TO authenticated
USING (
  org_id = ANY(public.user_org_ids())
  AND NOT EXISTS (
    SELECT 1 FROM public.org_memberships m
    WHERE m.user_id = auth.uid() AND m.org_id = scouting_observations.org_id AND m.role = 'viewer'
  )
);

DROP POLICY IF EXISTS scouting_delete ON public.scouting_observations;
CREATE POLICY scouting_delete ON public.scouting_observations FOR DELETE TO authenticated
USING (
  org_id = ANY(public.user_org_ids())
  AND NOT EXISTS (
    SELECT 1 FROM public.org_memberships m
    WHERE m.user_id = auth.uid() AND m.org_id = scouting_observations.org_id AND m.role = 'viewer'
  )
);

-- A new observation from the browser always starts open, stamped now, by the signed-in
-- user. The client can't backdate one or log it in someone else's name.
CREATE OR REPLACE FUNCTION public.scouting_observations_stamp_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    NEW.user_id        := auth.uid();
    NEW.logged_by      := auth.jwt() ->> 'email';
    NEW.observed_at    := now();
    NEW.status         := 'open';
    NEW.ticket_id      := NULL;
    NEW.closed_at      := NULL;
    NEW.dismiss_reason := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS scouting_observations_stamp_insert ON public.scouting_observations;
CREATE TRIGGER scouting_observations_stamp_insert
  BEFORE INSERT ON public.scouting_observations
  FOR EACH ROW EXECUTE FUNCTION public.scouting_observations_stamp_insert();

-- 3. Automatic cross-off -------------------------------------------------------------
-- Runs on every write to tickets, so it covers a field finished from the cab
-- (ApplicatorView -> saveFieldSchedule) and from the office (the saved-ticket table ->
-- saveActualTime), plus a ticket saved from the form.
--
-- A field counts as finished when its field_schedule entry has actualDateEnd or
-- actualTimeEnd (the same test the app uses). The spray moment is actualDateEnd (or the
-- ticket date) at actualTimeEnd in the farm's timezone; with no end time, the end of
-- that day. Only observations logged on or before that moment are closed.

-- tickets.target_pest and field_schedule have arrived both as JSON and as JSON text
-- (and target_pest as plain "a, b" text in old rows). Turn any of those into a JSON array.
CREATE OR REPLACE FUNCTION public.scouting_json_array(v jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  i int := 0;
BEGIN
  WHILE v IS NOT NULL AND jsonb_typeof(v) = 'string' AND i < 3 LOOP
    BEGIN
      v := (v #>> '{}')::jsonb;
    EXCEPTION WHEN others THEN
      RETURN to_jsonb(string_to_array(v #>> '{}', ', '));
    END;
    i := i + 1;
  END LOOP;
  IF v IS NULL OR jsonb_typeof(v) <> 'array' THEN
    RETURN '[]'::jsonb;
  END IF;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.scouting_close_on_spray()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_pests    text[];
  v_tz       text;
  v_entry    jsonb;
  v_date_txt text;
  v_time_txt text;
  v_end      timestamptz;
BEGIN
  IF NEW.org_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT array_agg(DISTINCT lower(btrim(p)))
    INTO v_pests
    FROM jsonb_array_elements_text(public.scouting_json_array(to_jsonb(NEW.target_pest))) AS p
   WHERE btrim(p) <> '';
  IF v_pests IS NULL THEN
    RETURN NEW;
  END IF;

  -- Farm wall-clock. Every org so far is in South Texas; an org that hasn't set its
  -- zone is treated as Central time.
  SELECT COALESCE(NULLIF(timezone, ''), 'America/Chicago') INTO v_tz
    FROM organizations WHERE id = NEW.org_id;

  FOR v_entry IN
    SELECT e FROM jsonb_array_elements(public.scouting_json_array(to_jsonb(NEW.field_schedule))) AS e
  LOOP
    CONTINUE WHEN jsonb_typeof(v_entry) <> 'object';
    CONTINUE WHEN COALESCE(v_entry ->> 'id', '') !~ '^\d+$';
    CONTINUE WHEN COALESCE(v_entry ->> 'actualDateEnd', '') = ''
              AND COALESCE(v_entry ->> 'actualTimeEnd', '') = '';

    v_date_txt := COALESCE(NULLIF(v_entry ->> 'actualDateEnd', ''), NEW.date::text);
    CONTINUE WHEN COALESCE(v_date_txt, '') !~ '^\d{4}-\d{2}-\d{2}';
    v_time_txt := COALESCE(v_entry ->> 'actualTimeEnd', '');

    IF v_time_txt ~ '^\d{1,2}:\d{2}' THEN
      v_end := (left(v_date_txt, 10)::date + substring(v_time_txt FROM '^\d{1,2}:\d{2}')::time) AT TIME ZONE v_tz;
    ELSE
      v_end := ((left(v_date_txt, 10)::date + 1)::timestamp AT TIME ZONE v_tz) - interval '1 microsecond';
    END IF;

    UPDATE scouting_observations
       SET status = 'sprayed', ticket_id = NEW.id, closed_at = v_end
     WHERE org_id = NEW.org_id
       AND field_id = (v_entry ->> 'id')::bigint
       AND status = 'open'
       AND lower(btrim(pest)) = ANY(v_pests)
       AND observed_at <= v_end;
  END LOOP;

  RETURN NEW;
EXCEPTION WHEN others THEN
  -- Crossing off scouting must never stop a ticket from saving.
  RAISE WARNING 'scouting_close_on_spray skipped for ticket %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.scouting_close_on_spray() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS scouting_close_on_spray ON public.tickets;
CREATE TRIGGER scouting_close_on_spray
  AFTER INSERT OR UPDATE OF field_schedule, target_pest ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION public.scouting_close_on_spray();
