# Operations (staging / production)

One Docker Compose stack per environment on a German host (OPEN-6): `db` (PostgreSQL), `api`,
`caddy` (automatic TLS, serves the web build, proxies `/v1` and `/.well-known`). Staging and production
are separate hosts with separate data.

## Deploy

On the server, in the checked-out repo, with `infra/.env` (from the password manager):

```sh
# 1. web build (CI artifact or locally): copy apps/app/dist/* to infra/web/
# 2. API image + migrations + start
docker compose -f infra/docker-compose.yml --env-file infra/.env build
docker compose -f infra/docker-compose.yml --env-file infra/.env --profile tools run --rm migrate
docker compose -f infra/docker-compose.yml --env-file infra/.env up -d
curl -fsS https://$APP_DOMAIN/v1/health
```

`infra/.env` keys: `APP_DOMAIN`, `ACME_EMAIL`, `POSTGRES_PASSWORD`, `APP_VERSION`, `IOS_TEAM_ID`,
`IOS_BUNDLE_ID`, `ANDROID_PACKAGE`, `ANDROID_SHA256_FINGERPRINTS`.

## M0 acceptance checks

```sh
curl -fsS https://$APP_DOMAIN/v1/health                      # {"status":"ok","db":"ok",...}
curl -sI https://$APP_DOMAIN/.well-known/apple-app-site-association   # 200, application/json, no Location header
curl -sI https://$APP_DOMAIN/.well-known/assetlinks.json              # 200, application/json, no Location header
```

## Event operations (CLI)

Run inside the API container: `docker compose -f infra/docker-compose.yml exec api node dist/cli/index.js <command>`.
Locally: `npm run cli -- <command>`. All actions are written to `audit_log`.

| Task | Command |
|---|---|
| Create event | `event:create --slug ... --name ...` |
| Days and capacity | `day:set --event SLUG --day YYYY-MM-DD --capacity 200` |
| Theme | `theme:set --event SLUG --file theme.json` |
| Door PIN (create/rotate) | `staff:pin --event SLUG [--label "door team"]` (PIN shown once) |
| API key | `apikey:create --name ... --scopes a,b [--event SLUG]` (key shown once) |
| Release QR codes | `qr:release --event SLUG` |
| Close / open registration | `registration:close --event SLUG` / `registration:open` |
| Status (no personal data) | `event:show --event SLUG` |

## Backups

`infra/backup/backup.sh` writes a daily `pg_dump`, encrypted with `age` to a public key. The private key
is only in the password manager. Local copies expire after 14 days (`BACKUP_KEEP_DAYS`). Off-site copy to
EU storage is added once the provider is chosen. The restore drill (T-55) is documented in M4.

Restore (outline):

```sh
age -d -i key.txt eventpass-<stamp>.dump.age > restore.dump
docker compose ... exec -T db pg_restore -U eventpass -d eventpass_restore --no-owner < restore.dump
```
