#!/bin/bash
set -euo pipefail
umask 077
export PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin

action=${1:?Pass serve or backup}
project=${2:?Pass the project directory}
volume=${3:?Pass the primary mount point}
volume_uuid=${4:?Pass the primary volume UUID}
state=${5:?Pass the internal service directory}
database="$project/data/canvix.db"
internal=/System/Volumes/Data

fail() {
  echo "Canvix: $*" >&2
  exit 1
}

device() {
  /usr/bin/stat -f '%d' "$1"
}

guard_primary() {
  local info
  info=$(/usr/sbin/diskutil info -plist "$volume") || fail 'Primary disk unavailable.'
  [[ $(/usr/bin/plutil -extract MountPoint raw -o - - <<<"$info") == "$volume" &&
     $(/usr/bin/plutil -extract VolumeUUID raw -o - - <<<"$info") == "$volume_uuid" ]] ||
    fail 'Primary mount point or volume UUID is wrong.'
  [[ -f "$database" && ! -L "$database" && -s "$database" &&
     $(device "$database") == "$(device "$volume")" ]] ||
    fail 'Expected an existing SQLite file on the primary disk.'
  /usr/bin/sqlite3 -bail -readonly -cmd '.timeout 5000' "$database" \
    'SELECT 1 FROM _prisma_migrations LIMIT 1;' >/dev/null ||
    fail 'Could not open the Canvix database read-only.'
}

guard_primary
case "$action" in
  verify)
    ;;
  serve)
    [[ -r "$project/.next/standalone/server.js" &&
       -x "$project/.next/standalone/canvix-canva-bridge" ]] ||
      fail 'The standalone build is incomplete.'
    export CANVIX_REQUIRE_EXISTING_DB=1 CANVIX_BIND_HOST=127.0.0.1
    export PORT=3000 DATABASE_URL="file:$database"
    cd "$project"
    exec /opt/homebrew/bin/bun scripts/start.ts
    ;;
  backup)
    backups="$state/backups"
    [[ -d "$backups" && ! -L "$backups" && -O "$backups" &&
       $(device "$backups") == "$(device "$internal")" &&
       $(device "$backups") != "$(device "$volume")" ]] ||
      fail 'Expected the private backup folder on the internal disk.'
    staging=$(/usr/bin/mktemp -d "$backups/.canvix-incomplete.XXXXXXXX")
    partial="$staging/snapshot.db"
    trap '/bin/rm -f "$partial"; /bin/rmdir "$staging"' EXIT
    quoted=${partial//\'/\'\'}
    /usr/bin/sqlite3 -bail -readonly -cmd '.timeout 5000' "$database" \
      "PRAGMA synchronous = FULL; VACUUM INTO '$quoted';"
    [[ $(/usr/bin/sqlite3 -bail -readonly "$partial" 'PRAGMA integrity_check;') == ok ]] ||
      fail 'Backup integrity check failed.'
    # Link within the same filesystem so publication is atomic and a collision
    # cannot overwrite the existing successful snapshot.
    snapshot="$backups/canvix-$(/bin/date -u +%Y%m%dT%H%M%SZ).db"
    /bin/ln "$partial" "$snapshot"
    echo "Canvix backup verified: $snapshot"
    ;;
  *)
    fail 'Expected serve, backup or verify.'
    ;;
esac
