# Local development

## Requirements

- Node.js 22+, npm 10+
- PostgreSQL 15+: a Supabase project in Frankfurt (current setup, see below) or the Docker database in `infra/docker-compose.dev.yml`
- For native builds later (M3): EAS account access (company organisation), Xcode/Android Studio optional

## First run

```powershell
npm install
copy .env.example .env
copy apps\app\.env.example apps\app\.env
# fill DATABASE_URL in .env (Supabase, see below), or: docker compose -f infra/docker-compose.dev.yml up -d
npm run build
npm run db:migrate
```

`npm run build` compiles `packages/schema` (needed before the API and app typecheck).

## Daily commands

| Command | What |
|---|---|
| `npm run dev:api` | API on http://localhost:3000 with reload |
| `npm run dev:api:staging-db` | Same API, but on the staging Supabase (`.env.staging` overrides `.env`); no Docker needed. Data you create is real staging data. Tests (`npm test`) always use `TEST_DATABASE_URL` (Docker), never staging. |
| `npm run dev:web` | App in the browser on http://localhost:8081 |
| `npm run dev:app` | Expo dev server (iOS simulator / Android emulator / device) |
| `npm run cli -- help` | Operations CLI (event, days, theme, PIN, API keys, QR release) |
| `npm run lint` / `npm run typecheck` / `npm test` | Same checks as CI |
| `npm run openapi:lint` | Lint `packages/schema/openapi/openapi.yaml` |
| `npm run export:web` | Static web build into `apps/app/dist` |

**Start Expo with `npm start` in the repo root** (options pass through, e.g. `npm start -- --clear`), or
`cd apps/app` then `npx expo start`. `npx expo start` directly in the repo root is blocked on purpose: the root
`app.config.js` stops it with a message, because Expo would otherwise treat the whole monorepo as the app.

Integration tests need `TEST_DATABASE_URL` (the dev compose file creates `eventpass_test`).
That database is **wiped** by the tests (schema `public` is dropped). Without it, DB tests are skipped.
The tests refuse to start when `TEST_DATABASE_URL` equals `DATABASE_URL`.

## Database on Supabase

1. Create a Supabase project in region **Frankfurt (eu-central-1)** (GDPR, briefing 8). Sign the
   Supabase DPA before real guest data is stored. Use a second project for the tests: they wipe it.
2. In the project: **Connect → Session pooler** and copy the URI (IPv4, port 5432). Do not use the
   transaction pooler (port 6543): the migration lock and transactions need a session.
   The direct connection (`db.<ref>.supabase.co`) only works over IPv6.
3. **Project Settings → Database → SSL**: download the CA certificate and store it outside the repo.
4. In `.env`:
   ```
   DATABASE_URL=postgresql://postgres.<ref>:<password>@aws-0-eu-central-1.pooler.supabase.com:5432/postgres
   TEST_DATABASE_URL=postgresql://postgres.<test-ref>:<password>@aws-0-eu-central-1.pooler.supabase.com:5432/postgres
   DATABASE_SSL_CA=C:\secure\supabase-prod-ca.crt
   ```
   With `DATABASE_SSL_CA` set, the server certificate is verified and any `sslmode` in the URL is ignored.
5. `npm run db:migrate`, then seed with the CLI as usual (`event:create`, `seed:demo`, ...).
6. **Data API**: Event Pass does not use it. Turn it off (Project Settings → Data API). If it stays
   on, migration `0002` still protects the data: it enables row level security on every table with no policies, so the
   public `anon` key can read nothing. The API connects as the table owner and is not affected.
7. Only the API holds the database password. Never put it, or any Supabase key, in `apps/app/.env`.

## Seed a local event

```powershell
npm run cli -- event:create --slug open-house-2027 --name "Open House 2027" --location Hamburg --privacy-version 2026-12-01
```
```powershell
npm run cli -- day:set --event open-house-2027 --day 2027-02-24 --label "Day 1" --capacity 200
```
```powershell
npm run cli -- day:set --event open-house-2027 --day 2027-02-25 --label "Day 2" --capacity 200
```
```powershell
npm run cli -- staff:pin --event open-house-2027
```

```powershell
npm run cli -- seed:demo --event open-house-2027 --count 20
```

`seed:demo` creates fake guests on `example.com` and prints the first codes and links, e.g. to try code entry.
It refuses to run with `NODE_ENV=production`. The second event date is a placeholder (OPEN-1).

Other CLI commands for M1: `guests:import --event SLUG --file x.csv [--dry-run]`,
`export:links --event SLUG --out links.csv`, `export:registrations --event SLUG --out registrations.csv`,
`purge --event SLUG --confirm SLUG [--email ...|--external-id ...]`.

On a phone (Expo Go / dev build), `localhost` would be the phone itself. In development the app therefore
replaces a `localhost` API host with the PC address it was loaded from (Metro), keeping the port: with
`EXPO_PUBLIC_API_URL=http://localhost:3000` the phone calls `http://<PC-IP>:3000`. Phone and PC must be on the same
Wi-Fi, and Windows Firewall must allow Node. Release builds always use `EXPO_PUBLIC_API_URL` unchanged.
After changing `apps/app/.env`, restart Expo with `npx expo start --clear` (`EXPO_PUBLIC_*` values are built into the bundle).

## Environment variables

API (`.env` at repo root, see `.env.example`):

| Name | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection |
| `TEST_DATABASE_URL` | Throwaway DB for integration tests |
| `DATABASE_SSL_CA` | Path to the database CA certificate (Supabase); enables verified TLS |
| `PORT`, `HOST`, `LOG_LEVEL` | Server |
| `APP_ORIGIN` | Public app origin, used for invite links and QR text |
| `CORS_ORIGINS` | Comma-separated browser origins allowed to call the API |
| `APP_VERSION` | Shown in `/v1/health` |
| `TRUST_PROXY` | `true` behind Caddy |
| `CLIENT_IP_HEADER` | Only where the host passes on made-up `X-Forwarded-For` values: a header it always sets itself (Render: `cf-connecting-ip`). Leave empty behind Caddy |
| `IOS_TEAM_ID`, `IOS_BUNDLE_ID` | AASA file (OPEN-2) |
| `ANDROID_PACKAGE`, `ANDROID_SHA256_FINGERPRINTS` | assetlinks.json (OPEN-2, comma-separated fingerprints) |

App (`apps/app/.env`, see `apps/app/.env.example`). `EXPO_PUBLIC_*` values are compiled into
the bundle, so they must never contain secrets.

| Name | Purpose |
|---|---|
| `EXPO_PUBLIC_API_URL` | API base URL |
| `EXPO_PUBLIC_EVENT_SLUG` | Event used for code entry and staff login |
| `EXPO_PUBLIC_IOS_STORE_URL`, `EXPO_PUBLIC_ANDROID_STORE_URL` | Store hint on the web (M3) |
| `APP_NAME`, `APP_DOMAIN`, `APP_SCHEME`, `IOS_BUNDLE_ID`, `ANDROID_PACKAGE` | Native identity in `app.config.ts` |

## Conventions

- Branches `feat/<short-name>`, one PR per logical piece, no direct pushes to `main`.
- Commit messages in English, imperative.
- API changes start in `packages/schema/openapi/openapi.yaml`; the zod schemas follow it.
- No colours or texts hard-coded in components: theme tokens and `src/i18n/strings.ts`.
- Logs never contain emails, names, tokens or PINs. Tokens are logged as their first 4 chars at most.
