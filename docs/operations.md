# Operations (staging / production)

One Docker Compose stack per environment on a German host (OPEN-6): `db` (PostgreSQL), `api`,
`caddy` (automatic TLS, serves the web build, proxies `/v1` and `/.well-known`). Staging and production
are separate hosts with separate data.

## Deploy

On the server, in the checked-out repo, with `infra/.env` (from the password manager):

```sh
# 1. web build: the API is on the same origin as the website (CSP connect-src 'self')
EXPO_PUBLIC_API_URL=https://$APP_DOMAIN npm run export:web
node infra/check-csp.mjs apps/app/dist          # must print OK (CSP hash, no external resources, no secrets)
rm -rf infra/web && cp -r apps/app/dist infra/web
# 2. API image + migrations + start
docker compose -f infra/docker-compose.yml --env-file infra/.env build
docker compose -f infra/docker-compose.yml --env-file infra/.env --profile tools run --rm migrate
docker compose -f infra/docker-compose.yml --env-file infra/.env up -d
curl -fsS https://$APP_DOMAIN/v1/health
```

`infra/.env` keys: `APP_DOMAIN`, `POSTGRES_PASSWORD`, `APP_VERSION`, `IOS_TEAM_ID`, `IOS_BUNDLE_ID`,
`ANDROID_PACKAGE`, `ANDROID_SHA256_FINGERPRINTS`. Let's Encrypt needs no email; Caddy obtains the
certificate on first start (ports 80 and 443 must be reachable).

If `check-csp.mjs` reports a new inline script hash after an Expo upgrade, put the printed hash into the
`Content-Security-Policy` line of `infra/caddy/Caddyfile` (and nothing broader such as `'unsafe-inline'`).

## Deployment rehearsal on a laptop (Docker)

The same stack runs locally with `APP_DOMAIN=localhost` (Caddy then uses its own local certificate):

```sh
EXPO_PUBLIC_API_URL=https://localhost npx expo export --platform web --output-dir ../../infra/web   # in apps/app
# infra/.env: APP_DOMAIN=localhost, POSTGRES_PASSWORD=<random>, APP_VERSION=local-rehearsal
docker compose -f infra/docker-compose.yml --env-file infra/.env build
docker compose -f infra/docker-compose.yml --env-file infra/.env up -d db
docker compose -f infra/docker-compose.yml --env-file infra/.env --profile tools run --rm migrate
docker compose -f infra/docker-compose.yml --env-file infra/.env up -d
curl -k https://localhost/v1/health
docker compose -f infra/docker-compose.yml --env-file infra/.env down        # stop (data volume is kept)
```

## Acceptance checks after a deploy

```sh
curl -fsS https://$APP_DOMAIN/v1/health                                 # {"status":"ok","db":"ok",...}
curl -sI https://$APP_DOMAIN/.well-known/apple-app-site-association     # 200, application/json, no Location header
curl -sI https://$APP_DOMAIN/.well-known/assetlinks.json                # 200, application/json, no Location header
curl -sI https://$APP_DOMAIN/i/test | grep -i content-security-policy   # CSP present on web pages
curl -s -o /dev/null -w '%{http_code}\n' http://$APP_DOMAIN/            # 308 (redirect to HTTPS)
```

## Event operations (CLI)

Run inside the API container: `docker compose -f infra/docker-compose.yml --env-file infra/.env exec api node dist/cli/index.js <command>`.
Locally: `npm run cli -- <command>`. All actions are written to `audit_log`.

| Task | Command |
|---|---|
| Create event | `event:create --slug ... --name ...` |
| Days and capacity | `day:set --event SLUG --day YYYY-MM-DD --capacity 200` |
| Look (colours, logo, every screen) | `theme:set --file theme.json` |
| Event texts | `theme:set --event SLUG --file theme.json` |
| Import guests | `guests:import --event SLUG --file landingpage.csv [--dry-run]` |
| Links for the mail merge | `export:links --event SLUG --out links.csv` (confidential: contains the personal links) |
| Registrations export | `export:registrations --event SLUG --out registrations.csv` |
| Door PIN (create/rotate) | `staff:pin --event SLUG [--label "door team"]` (PIN shown once) |
| API key | `apikey:create --name ... --scopes a,b [--event SLUG]` (key shown once) |
| Release QR codes | `qr:release --event SLUG` |
| Close / open registration | `registration:close --event SLUG` / `registration:open` |
| Status (no personal data) | `event:show --event SLUG` |
| Delete personal data | `purge --event SLUG --confirm SLUG [--email ... \| --external-id ...]` |

`seed:demo` (fake guests) refuses to run when `NODE_ENV=production`.

## Backups

`infra/backup/backup.sh` (cron, daily) pipes `pg_dump` straight into `age`, encrypted to a public key; no
unencrypted file is ever written. The private key is only in the password manager. Local copies expire after
14 days (`BACKUP_KEEP_DAYS`). Off-site copy to EU storage is added once the provider is chosen (OPEN-6).

## Restore drill (T-55)

```sh
infra/backup/restore-drill.sh /path/eventpass-<stamp>.dump.age /path/identity.txt [invite-token]
```

Restores into a separate database next to the live one, starts a second API on the copy (localhost:3999),
checks `/v1/health` and, with a token, one invitation (T-03), then removes the copy. The live database is never
touched. Delete the identity file afterwards. Record date, backup file and result here:

| Date | Where | Backup | Result |
|---|---|---|---|
| 2026-12-01 | Local rehearsal stack (Docker) | pg_dump of the rehearsal DB, age-encrypted (34 KB) | PASS: row counts identical, restored copy `/v1/health` ok, T-03 invitation correct |

## Dress rehearsal script (T-56 to T-60)

```sh
cd apps/api
API_URL=https://$APP_DOMAIN ADMIN_KEY=ek_live_... npx tsx scripts/rehearsal.ts
```

Creates a throwaway event, imports 400 fake guests, registers 200 per day, runs the door drill on two devices
(60 tickets, 5 duplicates, 5 wrong day, 3 cancellations), undoes and re-scans, compares the CSV exports with
the live overview, and purges the event at the end. Key scopes: `events:write, guests:write, guests:read,
links:read, exports:read, purge:write`. Staging only, never production. The real M6 rehearsal adds the
manual parts: real door phones, real network, printed day list.
