-- Hand-edited field acres.
-- fields.acres stays the one number tickets use. When someone types a new value
-- on the Fields screen, the app records when and what it was before, so the
-- library can show the field as edited (for example, boundary 124 set to 125
-- for spraying). An import that changes the acres clears the mark.
ALTER TABLE public.fields
  ADD COLUMN IF NOT EXISTS acres_edited_at   timestamptz,
  ADD COLUMN IF NOT EXISTS acres_before_edit numeric;

-- PostgREST computed column: the area of the mapped boundary, in acres.
-- Lets the client do: supabase.from("fields").select("*, boundary_geojson, boundary_acres")
-- Read-only; it never changes fields.acres.
CREATE OR REPLACE FUNCTION public.boundary_acres(fields)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT CASE WHEN $1.boundary IS NULL THEN NULL
    ELSE ROUND((ST_Area($1.boundary::geography) / 4046.86)::numeric, 2) END;
$$;

REVOKE EXECUTE ON FUNCTION public.boundary_acres(fields) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.boundary_acres(fields) TO authenticated;
