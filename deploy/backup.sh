#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
ENV_FILE=${ENV_FILE:-.env.production}
umask 077
mkdir -p storage/backups
NAME="music-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump"
TEMP=$(mktemp storage/backups/.backup-XXXXXX)
trap 'rm -f "$TEMP"' EXIT HUP INT TERM
docker compose --env-file "$ENV_FILE" exec -T db pg_dump -U music -d music -Fc > "$TEMP"
docker compose --env-file "$ENV_FILE" exec -T db pg_restore --list < "$TEMP" > /dev/null
mv "$TEMP" "storage/backups/$NAME"
docker compose --env-file "$ENV_FILE" run --rm --no-deps -T backup node --import tsx server/backup.ts "/srv/backups/$NAME" --masters
echo "Verified and uploaded $NAME"
