-- Server-assigned ticket ids, keeping the save retry duplicate-safe (#24).
-- Until now the browser sent Date.now() as tickets.id, so a save that timed out could be
-- retried with an upsert on id. Now the browser sends a client_key (a uuid made once per
-- save) instead, the timed-out retry upserts on client_key, and the database assigns id.
-- The sequence starts above the current max id, so existing rows keep their ids and new
-- ids still sort after old ones.

ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS client_key uuid;
-- A plain unique constraint (not a partial index) so PostgREST can use it as an upsert
-- target. Existing rows have NULL client_key, and NULLs never conflict with each other.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tickets_client_key_key') THEN
    ALTER TABLE public.tickets ADD CONSTRAINT tickets_client_key_key UNIQUE (client_key);
  END IF;
END $$;

CREATE SEQUENCE IF NOT EXISTS public.tickets_id_seq;
SELECT setval('public.tickets_id_seq', COALESCE((SELECT MAX(id) FROM public.tickets), 0) + 1, false);
ALTER TABLE public.tickets ALTER COLUMN id SET DEFAULT nextval('public.tickets_id_seq');
ALTER SEQUENCE public.tickets_id_seq OWNED BY public.tickets.id;
