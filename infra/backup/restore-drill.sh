#!/usr/bin/env sh
# Restore drill (briefing M4, T-55): decrypt a backup, restore it into a NEW database next to the
# live one, start a second API on the copy, check /v1/health and one invitation (T-03), clean up.
# The live database is never touched.
#
#   infra/backup/restore-drill.sh <backup.dump.age> <age-identity-file> [invite-token-for-T-03]
#
# The identity (private key) file comes from the password manager and should be deleted after the drill.
# Needs: docker compose stack running, `age` installed on the host.
set -eu

BACKUP="${1:?backup file (.dump.age)}"
IDENTITY="${2:?age identity file (private key)}"
TOKEN="${3:-}"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
COMPOSE="docker compose -f $DIR/docker-compose.yml --env-file $DIR/.env"
RESTORE_DB="eventpass_restore_drill"
PORT="${DRILL_PORT:-3999}"

cleanup() {
  docker stop ep-restore-drill >/dev/null 2>&1 || true
  $COMPOSE exec -T db sh -c "dropdb -U \"\$POSTGRES_USER\" --if-exists $RESTORE_DB" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "1/4 create empty database $RESTORE_DB"
$COMPOSE exec -T db sh -c "dropdb -U \"\$POSTGRES_USER\" --if-exists $RESTORE_DB && createdb -U \"\$POSTGRES_USER\" $RESTORE_DB"

echo "2/4 decrypt and restore (no plaintext file is written)"
age -d -i "$IDENTITY" "$BACKUP" | $COMPOSE exec -T db sh -c "pg_restore -U \"\$POSTGRES_USER\" -d $RESTORE_DB --no-owner --exit-on-error"

echo "3/4 compare row counts (live vs restored; live may have moved on since the backup)"
for db in "\$POSTGRES_DB" "$RESTORE_DB"; do
  $COMPOSE exec -T db sh -c "psql -U \"\$POSTGRES_USER\" -d $db -Atc \"select '$db: '||(select count(*) from events)||' events, '||(select count(*) from guests)||' guests, '||(select count(*) from registrations)||' registrations, '||(select count(*) from checkins)||' check-ins'\""
done

echo "4/4 API on the restored copy"
PW=$(sed -n 's/^POSTGRES_PASSWORD=//p' "$DIR/.env")
$COMPOSE run -d --rm --name ep-restore-drill -p "127.0.0.1:$PORT:3000" \
  -e DATABASE_URL="postgres://eventpass:$PW@db:5432/$RESTORE_DB" -e APP_VERSION=restore-drill api >/dev/null
i=0
until curl -fsS "http://127.0.0.1:$PORT/v1/health" >/dev/null 2>&1; do
  i=$((i + 1)); [ "$i" -gt 30 ] && { echo "FAIL: API on restored copy did not become healthy"; exit 1; }; sleep 1
done
echo "health: $(curl -fsS "http://127.0.0.1:$PORT/v1/health")"
if [ -n "$TOKEN" ]; then
  code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/v1/public/invites/$TOKEN")
  [ "$code" = "200" ] && echo "T-03 invitation on restored copy: 200 OK" || { echo "FAIL: invitation returned $code"; exit 1; }
fi
echo "PASS: backup restores and the restored copy serves requests (record date, backup file and result in the drill log)"
