#!/usr/bin/env sh
# Daily encrypted database backup (briefing 4.9, 8.4). Run from cron on the host, e.g.
#   15 3 * * * /opt/event-pass/infra/backup/backup.sh >> /var/log/event-pass-backup.log 2>&1
# Requires: docker compose stack running, `age` installed, AGE_RECIPIENT (public key) set.
# The private key is NOT on the server; it lives in the password manager (restore: docs/operations.md).
# Upload to EU object storage is provider-specific (OPEN-6) and added once the provider is chosen.
set -eu

COMPOSE="docker compose -f $(dirname "$0")/../docker-compose.yml --env-file $(dirname "$0")/../.env"
OUT_DIR="${BACKUP_DIR:-$(dirname "$0")/out}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
: "${AGE_RECIPIENT:?set AGE_RECIPIENT to the age public key}"

mkdir -p "$OUT_DIR"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
FILE="$OUT_DIR/eventpass-$STAMP.dump.age"

$COMPOSE exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' \
  | age -r "$AGE_RECIPIENT" -o "$FILE"

# Retention: local copies expire after KEEP_DAYS (documented for the purge routine, 8.5)
find "$OUT_DIR" -name 'eventpass-*.dump.age' -mtime +"$KEEP_DAYS" -delete
echo "backup written: $FILE"
