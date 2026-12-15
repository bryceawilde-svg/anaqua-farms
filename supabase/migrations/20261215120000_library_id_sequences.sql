-- Give the library tables a database-assigned id, like fields and pests already have (#18).
-- Until now the client sent Date.now() as the id. Each sequence starts above the
-- current max id, so existing rows (and their Date.now() ids) are left alone.
-- tickets is deliberately NOT included: its save retry relies on a client-chosen id.

CREATE SEQUENCE IF NOT EXISTS public.equipment_id_seq;
SELECT setval('public.equipment_id_seq', COALESCE((SELECT MAX(id) FROM public.equipment), 0) + 1, false);
ALTER TABLE public.equipment ALTER COLUMN id SET DEFAULT nextval('public.equipment_id_seq');
ALTER SEQUENCE public.equipment_id_seq OWNED BY public.equipment.id;

CREATE SEQUENCE IF NOT EXISTS public.licensed_applicators_id_seq;
SELECT setval('public.licensed_applicators_id_seq', COALESCE((SELECT MAX(id) FROM public.licensed_applicators), 0) + 1, false);
ALTER TABLE public.licensed_applicators ALTER COLUMN id SET DEFAULT nextval('public.licensed_applicators_id_seq');
ALTER SEQUENCE public.licensed_applicators_id_seq OWNED BY public.licensed_applicators.id;

CREATE SEQUENCE IF NOT EXISTS public.non_licensed_applicators_id_seq;
SELECT setval('public.non_licensed_applicators_id_seq', COALESCE((SELECT MAX(id) FROM public.non_licensed_applicators), 0) + 1, false);
ALTER TABLE public.non_licensed_applicators ALTER COLUMN id SET DEFAULT nextval('public.non_licensed_applicators_id_seq');
ALTER SEQUENCE public.non_licensed_applicators_id_seq OWNED BY public.non_licensed_applicators.id;

CREATE SEQUENCE IF NOT EXISTS public.chemicals_id_seq;
SELECT setval('public.chemicals_id_seq', COALESCE((SELECT MAX(id) FROM public.chemicals), 0) + 1, false);
ALTER TABLE public.chemicals ALTER COLUMN id SET DEFAULT nextval('public.chemicals_id_seq');
ALTER SEQUENCE public.chemicals_id_seq OWNED BY public.chemicals.id;
