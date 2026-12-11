# Decisions and assumptions

Assumptions are built against the briefing defaults and listed here so they can be confirmed or changed.

## Stack (briefing 4.9, followed as recommended)

| Area | Choice | Note |
|---|---|---|
| App | Expo SDK 58, React Native 0.88, Expo Router (routes in `apps/app/src/app`) | One codebase for web, iOS, Android |
| Web | Expo Router static export (`web.output = "static"`) served by Caddy | Dynamic routes exported as `i/[token].html`, `t/[token].html`; Caddy rewrites |
| API | Node 22, Fastify 5, `pg` with plain parameterised SQL | No ORM: the schema is small and race-safety needs explicit `FOR UPDATE` |
| Validation | zod 4 in `packages/schema` | App imports only `@event-pass/schema/constants` so zod stays off the guest bundle |
| Contract | OpenAPI 3.1 in `packages/schema/openapi/openapi.yaml`, Redocly lint in CI | Types via `npm run openapi:types` (openapi-typescript) |
| PIN hashing | argon2id via `@node-rs/argon2` (m=19 MiB, t=2, p=1) | Prebuilt binaries, no compiler needed |
| Ids | UUID v7 generated in the API | Time-ordered; DB default `gen_random_uuid()` as fallback |
| Migrations | Plain SQL files + small runner with advisory lock | Forward-only |
| Monorepo | npm workspaces, one TypeScript version (6.0, matching Expo) | |

## Deviations from the briefing's schema text (4.2)

1. `staff_access` and `staff_sessions` are created **before** `checkins`, because `checkins.staff_access_id`
   references `staff_access`. In the briefing's order the script fails.
2. `registrations.updated_at` added. `GET /v1/admin/events/{id}/registrations?updated_since=` needs it.
3. Extra indexes for the door counts, overview and changes feed. Check constraints on `outbox.type`,
   `audit_log.actor_type`, `import_batches.source` and `api_keys.scopes`.
4. `updated_at` is maintained by trigger.

## Open points found while reading the briefing (to raise with Johannes)

| # | Topic | Built against |
|---|---|---|
| Q1 | `guests` has `deleted_at`, but `UNIQUE (event_id, email)` and `UNIQUE (event_id, invite_code)` ignore it. A soft-deleted guest blocks re-import with the same email. | Single-guest deletion (8.6) hard-deletes the guest's rows instead of soft-deleting. |
| Q2 | `max_days_per_guest` is configurable, but the guest API has one `registration` (singular PUT/DELETE, `registration` object). | Supports `max_days_per_guest = 1` only. More than 1 needs an API change; we flag it before anyone enables it. |
| Q3 | "200 guests per day" vs. capacity counted in **headcount**. With companions enabled, fewer than 200 invitees fit. | Headcount, as specified (OPEN-11). |
| Q4 | The staff login needs to know the event. The briefing's login body has only the PIN. | `POST /v1/staff/login` takes `event_slug` + `pin`; the app sends its configured slug. |
| Q5 | PIN lockout returns which status? | `423 pin_locked` (with `Retry-After`). 423 is not in the briefing's list of HTTP codes; alternative is `429`. |
| Q6 | Invite code uniqueness is per event, but `/code/resolve` needs the event. | Body carries `event_slug` (as in the briefing example). |

## Decisions taken in M1

| # | Topic | Decision |
|---|---|---|
| D1 | **UI language** | Device region decides: a European country (EU, EEA, UK, CH, Balkans, UA, ...) gives German, any other region English. When the device reports no region, a `Europe/...` timezone counts as Europe. The guest can override it in Settings (Automatic / Deutsch / English); the choice is stored on the device. No GPS, no location permission. **This replaces the briefing default "`locale` per guest, default `de`"** for the UI; the language in use is sent with the registration and stored as `guests.locale`. To confirm with Johannes. |
| D2 | Import key | **Changed 2026-12-10 (client):** the key is the **email** (case insensitive); re-imports work at any time up to the event and never create duplicates. `external_id` is stored as data; a row whose `external_id` already belongs to a guest with another email is rejected as `external_id_conflict` (never merged silently). Before: key `external_id`, else email; `email_conflict`. |
| D3 | Import row with empty columns | Empty columns keep the stored value; only filled columns overwrite. Unchanged rows are counted as `unchanged`. |
| D4 | Day change by the guest | Old registration is cancelled (`registration.cancelled`), a new one is created with a **new ticket token**. Changing only the party size keeps the ticket. |
| D5 | Change or cancel after check-in | Refused with `409 conflict`. |
| D6 | Privacy version | If the event has a `privacy_version`, the consent must name exactly that version; otherwise `422 consent_required` and the app reloads the text. |
| D7 | `registrations.csv` | One row per guest; guests without a registration appear with status `not_registered` (they are lead data). |
| D8 | Purge | Outbox rows stay (sequence numbers must not jump for adapters) but their payload is emptied. Import reports and file names are emptied. Audit details of the affected objects are removed; counts are logged. |
| D9 | `max_days_per_guest > 1` | Rejected by the API until Q2 is decided. |
| D11 | App hint on the web | A non-blocking "Prefer the app?" card at the end of the invitation page on mobile browsers only; nothing on desktop. Details: [web-fallback.md](web-fallback.md). |
| D12 | Search engines | All web pages carry `noindex, nofollow` and `no-referrer`. |
| D10 | Rate limiter | In memory (one API instance). If the API is ever scaled out, the counters move to the database. |
| D13 | **Admin portal (web only)** | The briefing (4.7) asks for a CLI and no admin UI. A small web-only portal at `/admin` was added to reduce operator mistakes; it uses the same admin API (API key, scopes, audit log) and adds only read endpoints. The CLI stays complete. Needs Johannes's OK before it is used in production. Details: [admin-portal.md](admin-portal.md). |
| D14 | **Companions per guest** (client 2026-12-10) | `events.companions_max` (0–3, per event; 3 for the current event) is the limit. The import may set `companions` per guest (0–3, stored in `guests.companions_max`); the guest may bring `min(guest value or event value, event value)`. An empty cell keeps the stored value. |
| D15 | **CSV column mapping** (client 2026-12-10) | The CRM export decides its own column names. The portal reads the header (`guests:preview`), suggests a column per field (German and English names) and the admin confirms; the import then gets `columns` (field → column position). Without `columns` the header names must be the field names (CLI, sample file; the CLI also takes `--map`). |
| D16 | **One look for the whole app** (2026-12-11) | Colours and logo are app-wide, not per event: guest, door team and admin screens all load `GET /v1/public/theme` (stored in `app_settings`, set with `theme:set --file`, no `--event`). An event's own theme keeps only its texts. Branding stays in the database, never in this public repo. |
| D17 | **Delete an event in the portal** (2026-12-11) | Overview tab → "Delete event…" opens a window with a summary (dates, guests, bookings, check-ins, door team PINs) and a text box; the delete button works only after typing `confirm delete <event name>` (spaces and letter case ignored). The API checks the same text. Allowed for signed-in admins and API keys with `purge:write`, never for plain integration keys. Deletes the event with guests, bookings, check-ins, days, door team access, event-bound API keys, import history and its change-feed entries; personal data in the audit log is scrubbed and one `event.delete` entry with counts stays. Cannot be undone. |

## Known limitations at M0

- Only `/v1/health` and the two well-known files are live. All other endpoints are specified in OpenAPI
  and land in M1/M2.
- `purge` CLI command is a stub (M1, drilled in M4).
- `npm audit` reports 3 moderate findings in Expo's build tooling (`minimatch` via `@expo/fingerprint`).
  The only offered fix downgrades Expo to SDK 52, so it is not applied. CI fails on `high` and above.
- `openapi-typescript` declares a peer dependency on TypeScript 5; it works with 6.0 but npm reports it.
- Content-Security-Policy for the web app is added in M4 hardening, once the final asset hosts are known.
- The web build includes Expo Router's `/_sitemap` page (route list, no data). It will be disabled before production.
