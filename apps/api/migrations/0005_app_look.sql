-- One look (colours, logo) for the whole app: guest, door team and admin screens (decision D16).
-- Key/value so later app-wide settings need no new table. Holds no personal data.
CREATE TABLE app_settings (
  key        text PRIMARY KEY CHECK (key <> ''),
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Supabase exposes the public schema through its Data API: RLS on, no policies (see 0002).
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
