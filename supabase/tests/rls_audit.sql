-- ============================================================
-- RLS audit — read-only. Paste into the Supabase SQL editor and run.
--
-- Returns one result set, worst findings first. Changes nothing.
--
--   section   what the row describes (table, view, policy, function, unclaimed rows)
--   object    table / view / function name
--   item      policy name, privilege list, etc.
--   detail    the facts (RLS on/off, policy expression, row count, ...)
--   flag      empty = nothing to look at; otherwise what to look at
--
-- "Org-scoped" below means the policy expression goes through org membership
-- (user_org_ids(), user_owner_org_ids(), org_memberships) or the caller's own
-- auth.uid(). Anything else is flagged for a human to read.
-- ============================================================

WITH
tbl AS (
  SELECT c.oid, c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity, c.reloptions
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p', 'v', 'm')
    AND NOT EXISTS (            -- skip objects owned by extensions (PostGIS spatial_ref_sys etc.)
      SELECT 1 FROM pg_depend d
      WHERE d.objid = c.oid AND d.deptype = 'e'
    )
),
privs AS (
  SELECT t.oid,
    concat_ws(',',
      CASE WHEN has_table_privilege('anon', t.oid, 'SELECT') THEN 'SELECT' END,
      CASE WHEN has_table_privilege('anon', t.oid, 'INSERT') THEN 'INSERT' END,
      CASE WHEN has_table_privilege('anon', t.oid, 'UPDATE') THEN 'UPDATE' END,
      CASE WHEN has_table_privilege('anon', t.oid, 'DELETE') THEN 'DELETE' END
    ) AS anon_privs,
    concat_ws(',',
      CASE WHEN has_table_privilege('authenticated', t.oid, 'SELECT') THEN 'SELECT' END,
      CASE WHEN has_table_privilege('authenticated', t.oid, 'INSERT') THEN 'INSERT' END,
      CASE WHEN has_table_privilege('authenticated', t.oid, 'UPDATE') THEN 'UPDATE' END,
      CASE WHEN has_table_privilege('authenticated', t.oid, 'DELETE') THEN 'DELETE' END
    ) AS auth_privs
  FROM tbl t
),
pol AS (
  SELECT p.tablename, p.policyname, p.cmd, p.roles::text AS roles,
         coalesce(p.qual, '') AS qual, coalesce(p.with_check, '') AS with_check
  FROM pg_policies p
  WHERE p.schemaname = 'public'
),
findings AS (

  -- 1. Tables: RLS state, policy count, what anon / authenticated may do
  SELECT
    'table' AS section,
    t.relname::text AS object,
    'rls / grants' AS item,
    format('rls=%s force=%s policies=%s | anon: %s | authenticated: %s',
      CASE WHEN t.relrowsecurity THEN 'on' ELSE 'OFF' END,
      CASE WHEN t.relforcerowsecurity THEN 'on' ELSE 'off' END,
      (SELECT count(*) FROM pol WHERE pol.tablename = t.relname),
      nullif(pr.anon_privs, ''), nullif(pr.auth_privs, '')) AS detail,
    concat_ws('; ',
      CASE WHEN NOT t.relrowsecurity THEN 'NO RLS' END,
      CASE WHEN t.relrowsecurity
            AND NOT EXISTS (SELECT 1 FROM pol WHERE pol.tablename = t.relname)
           THEN 'rls on but no policies (client locked out — ok if server-only)' END,
      CASE WHEN pr.anon_privs <> '' THEN 'anon has table grants' END
    ) AS flag,
    CASE WHEN NOT t.relrowsecurity THEN 0 ELSE 3 END AS sev
  FROM tbl t JOIN privs pr ON pr.oid = t.oid
  WHERE t.relkind IN ('r', 'p')

  UNION ALL

  -- 2. Views: a view runs as its owner and skips the caller's RLS unless
  --    security_invoker is set.
  SELECT
    'view', t.relname::text, 'security_invoker',
    format('security_invoker=%s | anon: %s | authenticated: %s',
      coalesce((SELECT 'on' FROM unnest(t.reloptions) o WHERE o IN ('security_invoker=true', 'security_invoker=on')), 'off'),
      nullif(pr.anon_privs, ''), nullif(pr.auth_privs, '')),
    CASE WHEN NOT EXISTS (SELECT 1 FROM unnest(t.reloptions) o WHERE o IN ('security_invoker=true', 'security_invoker=on'))
          AND (pr.anon_privs <> '' OR pr.auth_privs <> '')
         THEN 'VIEW BYPASSES RLS (no security_invoker) and clients can read it' END,
    1
  FROM tbl t JOIN privs pr ON pr.oid = t.oid
  WHERE t.relkind IN ('v', 'm')

  UNION ALL

  -- 3. Policies: every policy, with its expressions
  SELECT
    'policy', p.tablename::text, p.policyname::text,
    format('%s to %s | using: %s | check: %s', p.cmd, p.roles,
      nullif(p.qual, ''), nullif(p.with_check, '')),
    concat_ws('; ',
      CASE WHEN (p.qual || ' ' || p.with_check) !~* '(user_org_ids|user_owner_org_ids|org_memberships|auth\.uid)'
           THEN 'NOT ORG-SCOPED' END,
      CASE WHEN trim(p.qual) IN ('true', '(true)') OR trim(p.with_check) IN ('true', '(true)')
           THEN 'ALWAYS TRUE' END,
      CASE WHEN (p.qual || ' ' || p.with_check) ~* 'org_id IS NULL'
           THEN 'legacy user_id fallback for rows with no org' END
    ),
    2
  FROM pol p

  UNION ALL

  -- 4. SECURITY DEFINER functions in public: they skip RLS, so check who can call them
  SELECT
    'function',
    p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
    'security definer',
    format('anon execute=%s | authenticated execute=%s',
      has_function_privilege('anon', p.oid, 'EXECUTE'),
      has_function_privilege('authenticated', p.oid, 'EXECUTE')),
    CASE WHEN has_function_privilege('anon', p.oid, 'EXECUTE')
              AND p.prorettype <> 'trigger'::regtype
         THEN 'anon can execute' END,
    2
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')

  UNION ALL

  -- 5. Rows not yet claimed by an organization (only reachable through the legacy
  --    user_id fallback). If every count is 0 the fallback can be dropped.
  SELECT
    'unclaimed rows', t.relname::text, 'org_id is null',
    (xpath('/row/c/text()',
      query_to_xml(format('SELECT count(*) AS c FROM public.%I WHERE org_id IS NULL', t.relname),
                   false, true, '')))[1]::text || ' rows',
    '',
    4
  FROM tbl t
  WHERE t.relkind IN ('r', 'p')
    AND EXISTS (SELECT 1 FROM pg_attribute a
                WHERE a.attrelid = t.oid AND a.attname = 'org_id' AND NOT a.attisdropped)
)
SELECT section, object, item, detail, coalesce(flag, '') AS flag
FROM findings
ORDER BY (coalesce(flag, '') = ''), sev, section, object, item;
