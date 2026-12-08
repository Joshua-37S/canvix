#!/bin/sh
set -eu

export HOSTNAME=0.0.0.0

# Establish an absolute SQLite path before Next changes directory.
if [ -z "${DATABASE_URL:-}" ] && [ -z "${TURSO_DATABASE_URL:-}" ] && [ -z "${LIBSQL_SYNC_URL:-}" ]; then
  export DATABASE_URL=file:/app/data/canvix.db
fi

if [ "${CANVIX_RUN_MIGRATIONS:-1}" != "0" ]; then
  case "${DATABASE_URL:-}" in
    file:/*)
      if [ -n "${LIBSQL_SYNC_URL:-}" ]; then
        echo >&2 'Migrate the Turso primary first and set CANVIX_RUN_MIGRATIONS=0 for replicas.'
        exit 1
      fi
      mkdir -p "$(dirname "${DATABASE_URL#file:}")"
      /opt/migrate/node_modules/.bin/prisma migrate deploy --schema /app/prisma/schema.prisma
      ;;
    *)
      echo >&2 'Migrate the Turso primary first and set CANVIX_RUN_MIGRATIONS=0, or use an absolute file: path.'
      exit 1
      ;;
  esac
fi

exec node /app/server.js
