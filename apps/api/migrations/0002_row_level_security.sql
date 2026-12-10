-- Row level security on every table, with no policies.
--
-- Why: on Supabase the "public" schema is also exposed through its Data API (PostgREST) to the
-- anon/authenticated roles. With RLS on and no policy, those roles see and change nothing.
-- The Event Pass API connects as the table owner, which bypasses RLS, so nothing changes for it.
-- On a plain PostgreSQL server this is harmless.
-- New tables in later migrations must enable RLS themselves (the migration test checks this).
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT c.relname FROM pg_class c
           WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'r'
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.relname);
  END LOOP;
END $$;
