-- 0001_init: data model from briefing section 4.2.
-- Deviations from the briefing text (documented in docs/decisions.md):
--   * staff_access / staff_sessions are created before checkins (checkins references staff_access).
--   * registrations gets updated_at (needed for GET .../registrations?updated_since=).
--   * uuid columns default to gen_random_uuid(); the API normally supplies uuid v7 itself.
--   * extra indexes for the door, overview and changes-feed queries.
--   * updated_at maintained by trigger.

CREATE EXTENSION IF NOT EXISTS citext;

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE events (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                   text NOT NULL UNIQUE,
  name                   text NOT NULL,
  location_text          text,
  timezone               text NOT NULL DEFAULT 'Europe/Berlin',
  theme                  jsonb NOT NULL DEFAULT '{}',
  privacy_url            text,
  privacy_version        text,
  companions_max         smallint NOT NULL DEFAULT 0 CHECK (companions_max BETWEEN 0 AND 3),
  max_days_per_guest     smallint NOT NULL DEFAULT 1 CHECK (max_days_per_guest >= 1),
  registration_open      boolean NOT NULL DEFAULT true,
  qr_released_at         timestamptz,
  retention_delete_after date,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER events_updated_at BEFORE UPDATE ON events FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE event_days (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id            uuid NOT NULL REFERENCES events(id),
  day                 date NOT NULL,
  label               text,
  capacity            integer NOT NULL DEFAULT 200 CHECK (capacity >= 0),
  registration_closed boolean NOT NULL DEFAULT false,
  doors_open          time,
  doors_close         time,
  UNIQUE (event_id, day)
);

CREATE TABLE guests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id      uuid NOT NULL REFERENCES events(id),
  external_id   text,
  email         citext NOT NULL,
  first_name    text,
  last_name     text,
  company       text,
  job_title     text,
  locale        text NOT NULL DEFAULT 'de' CHECK (locale IN ('de','en')),
  segment       text,
  preferred_day date,
  invite_token  text NOT NULL UNIQUE,
  invite_code   text NOT NULL,
  source        text NOT NULL CHECK (source IN ('csv','api','manual')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz,
  UNIQUE (event_id, email),
  UNIQUE (event_id, invite_code)
);
CREATE UNIQUE INDEX guests_event_external ON guests(event_id, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX guests_event_updated ON guests(event_id, updated_at);
CREATE TRIGGER guests_updated_at BEFORE UPDATE ON guests FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE registrations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_id        uuid NOT NULL REFERENCES guests(id),
  event_day_id    uuid NOT NULL REFERENCES event_days(id),
  party_size      smallint NOT NULL DEFAULT 1 CHECK (party_size BETWEEN 1 AND 4),
  status          text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled')),
  ticket_token    text NOT NULL UNIQUE,
  consent_at      timestamptz NOT NULL,
  privacy_version text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  cancelled_at    timestamptz
);
CREATE UNIQUE INDEX registrations_one_active ON registrations(guest_id, event_day_id) WHERE status = 'confirmed';
CREATE INDEX registrations_day_confirmed ON registrations(event_day_id) WHERE status = 'confirmed';
CREATE INDEX registrations_updated ON registrations(updated_at);
CREATE TRIGGER registrations_updated_at BEFORE UPDATE ON registrations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE staff_access (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id        uuid NOT NULL REFERENCES events(id),
  label           text NOT NULL,
  pin_hash        text NOT NULL,
  active          boolean NOT NULL DEFAULT true,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE staff_sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_access_id uuid NOT NULL REFERENCES staff_access(id),
  token_hash      text NOT NULL UNIQUE,
  device_label    text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL
);

CREATE TABLE checkins (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id uuid NOT NULL REFERENCES registrations(id),
  event_day_id    uuid NOT NULL REFERENCES event_days(id),
  party_size      smallint NOT NULL,
  method          text NOT NULL CHECK (method IN ('qr','manual')),
  staff_access_id uuid REFERENCES staff_access(id),
  scanned_at      timestamptz NOT NULL DEFAULT now(),
  undone_at       timestamptz,
  undone_reason   text
);
CREATE UNIQUE INDEX checkins_one_active ON checkins(registration_id) WHERE undone_at IS NULL;
CREATE INDEX checkins_day_active ON checkins(event_day_id) WHERE undone_at IS NULL;
CREATE INDEX checkins_scanned ON checkins(scanned_at);

CREATE TABLE api_keys (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL,
  key_hash     text NOT NULL UNIQUE,
  scopes       text[] NOT NULL CHECK (scopes <@ ARRAY['events:write','guests:read','guests:write','checkins:read','exports:read','links:read','purge:write']::text[]),
  event_id     uuid REFERENCES events(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);

CREATE TABLE import_batches (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id      uuid NOT NULL REFERENCES events(id),
  source        text NOT NULL CHECK (source IN ('csv','api')),
  filename      text,
  rows_total    integer NOT NULL,
  rows_created  integer NOT NULL,
  rows_updated  integer NOT NULL,
  rows_rejected integer NOT NULL,
  report        jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE outbox (
  seq        bigserial PRIMARY KEY,
  event_id   uuid NOT NULL REFERENCES events(id),
  type       text NOT NULL CHECK (type IN ('guest.created','guest.updated','registration.confirmed','registration.cancelled','checkin.created','checkin.undone')),
  object_id  uuid NOT NULL,
  payload    jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outbox_event_seq ON outbox(event_id, seq);

CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  actor_type  text NOT NULL CHECK (actor_type IN ('guest','staff','api_key','system')),
  actor_id    text,
  action      text NOT NULL,
  object_type text,
  object_id   text,
  detail      jsonb
);
CREATE INDEX audit_log_at ON audit_log(at);
