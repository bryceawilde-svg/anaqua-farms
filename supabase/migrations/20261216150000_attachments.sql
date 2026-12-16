-- Photos and files on scouting observations and tickets: a phone photo of a weed, a
-- drone map or prescription PDF for the applicator. Files live in a private storage
-- bucket under the org's id; each row keeps a list of what's attached to it.

-- 1. Bucket --------------------------------------------------------------------------
-- Private: files are only reachable through signed URLs handed to signed-in members.
-- 50 MB covers a drone orthomosaic export; phone photos are shrunk before upload.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'attachments', 'attachments', false, 52428800,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/tiff', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Access --------------------------------------------------------------------------
-- Object names start with the org id: <org_id>/<kind>/<uuid>-<file name>.
-- Any active member can view and add files (scouts may be viewers or applicators);
-- deleting follows the tickets rule: any member except a viewer.

CREATE OR REPLACE FUNCTION public.attachment_org_id(object_name text)
RETURNS uuid LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  RETURN split_part(object_name, '/', 1)::uuid;
EXCEPTION WHEN others THEN
  RETURN NULL;
END;
$$;

DROP POLICY IF EXISTS attachments_select ON storage.objects;
CREATE POLICY attachments_select ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'attachments' AND public.attachment_org_id(name) = ANY(public.user_org_ids()));

DROP POLICY IF EXISTS attachments_insert ON storage.objects;
CREATE POLICY attachments_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'attachments' AND public.attachment_org_id(name) = ANY(public.user_org_ids()));

DROP POLICY IF EXISTS attachments_delete ON storage.objects;
CREATE POLICY attachments_delete ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'attachments'
  AND public.attachment_org_id(name) = ANY(public.user_org_ids())
  AND NOT EXISTS (
    SELECT 1 FROM public.org_memberships m
    WHERE m.user_id = auth.uid() AND m.org_id = public.attachment_org_id(name) AND m.role = 'viewer'
  )
);

-- 3. Lists on the rows ---------------------------------------------------------------
-- Each entry: { path, name, type, size, width, height, lat, lng, takenAt, addedAt }.
-- lat/lng/takenAt come from the photo's own GPS tags when it has them (drone photos do).

ALTER TABLE public.scouting_observations ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.tickets               ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
