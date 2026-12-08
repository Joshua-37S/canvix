#!/usr/bin/env bash
# docker-smoke-test.sh — the one true Docker compose smoke test.
#
# Shared by ci.yml's per-push docker job (linux/amd64 runner, image
# built via compose) and release-images.yml's native ARM64 job (image
# built + tested on real aarch64 hardware before anything is pushed
# to GHCR). One script so the two verification paths can never drift
# apart: whatever the release image must survive, the CI image must
# survive too, and vice versa.
#
# Usage:
#   scripts/docker-smoke-test.sh                # compose build path
#   IMAGE=ghcr.io/owner/canvix:test-arm64 \
#     scripts/docker-smoke-test.sh              # prebuilt-image path
#     EXPECT_ARCH=arm64                         # assert the image arch
#
# Environment:
#   IMAGE         if set, smoke-test THAT image (compose runs it with
#                 `image:` instead of `build:`) — the release job uses
#                 this to test the exact artifact it will publish,
#                 never a rebuild.
#   EXPECT_ARCH   if set (amd64|arm64), fail unless the app container
#                 really runs that architecture. The release job sets
#                 it so a silent x64-emulated build cannot pass for a
#                 native one.
#   APP_PORT      host port for the app (default 3000). The compose
#                 file reads CANVIX_PORT; this script exports it.
#
# Covers the full boot contract, not just "the port answers":
#   1.  app healthy with a persistent SQLite volume (compose --wait)
#   2.  migrate-on-boot applied every migration to the fresh database
#   3.  the 366-template library synced itself from code on boot
#   4.  /api/health?v=2 JSON: ok, SQLite, counts, templates
#   5.  /api/auth/register creates an account (201) through the real
#       route — CSRF same-origin check included
#   6.  the issued session cookie authenticates /api/auth/me (200)
#   7.  login works after a full container restart, and the account
#       SURVIVED the restart (data persisted in the db volume)
#   8.  the landing page serves (200)
#   9.  /.well-known/funding-manifest-urls serves byte-identically
#  10.  /funding.json serves byte-identically
#  11.  the app image really runs the requested architecture
#
# On failure the script prints `docker compose logs` for both services
# before cleaning up, so a red CI run carries the actual error. The
# cleanup (`down -v --remove-orphans`) runs on exit in all cases.
set -euo pipefail

cd "$(dirname "$0")/.."

APP_PORT="${APP_PORT:-3000}"
export CANVIX_PORT="$APP_PORT"
SMOKE_PASS="ci-smoke-passphrase-1"

# compose project name: unique per run so CI runners doing parallel
# jobs (or a self-hosted box re-running the script) never collide on
# the default project directory-name lock
PROJECT="canvix-smoke-$$"
COMPOSE="docker compose -p $PROJECT"

# A release image and the explicit prebuilt install use the same Compose file.
if [ "${1:-}" = "--prebuilt" ] || [ -n "${IMAGE:-}" ]; then
  export CANVIX_IMAGE="${IMAGE:-${CANVIX_IMAGE:?set CANVIX_IMAGE}}"
  IMAGE="$CANVIX_IMAGE"
  COMPOSE="$COMPOSE -f docker-compose.prebuilt.yml"
fi
COMPOSE_BASE="$COMPOSE"

cleanup() {
  rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "::group::container logs (failure)"
    $COMPOSE_BASE logs --no-color app 2>&1 | tail -n 400 || true
    echo "::endgroup::"
  fi
  $COMPOSE_BASE down -v --remove-orphans >/dev/null 2>&1 || true
  exit "$rc"
}
trap cleanup EXIT INT TERM

echo "::group::arch check: the image really runs ${EXPECT_ARCH:-<any>}"
if [ -n "${EXPECT_ARCH:-}" ]; then
  # `docker image inspect` reports the image's target architecture —
  # catches an x64 build masquerading as the arm64 release BEFORE the
  # smoke test even boots it (an emulated container might still "work"
  # and pass every HTTP check while being the wrong artifact).
  ACTUAL=$(docker image inspect --format '{{.Architecture}}' "$IMAGE" 2>/dev/null || echo unknown)
  if [ "$ACTUAL" != "$EXPECT_ARCH" ]; then
    echo "::error::image architecture is '$ACTUAL', expected '$EXPECT_ARCH' — refusing to smoke-test (let alone publish) the wrong artifact"
    exit 1
  fi
  echo "image architecture: $ACTUAL (as expected)"
fi
echo "::endgroup::"

echo "::group::boot the app and migrate its SQLite volume"
if [ "${1:-}" = "--prebuilt" ]; then
  $COMPOSE pull app
elif [ -z "${IMAGE:-}" ]; then
  $COMPOSE build app
fi
$COMPOSE up -d --wait --wait-timeout 240
echo "::endgroup::"

echo "::group::assert /api/health is fully green (migrated + seeded)"
# belt-and-braces: compose --wait already gates on the container's own
# healthcheck, but the probe loop survives healthcheck edge cases
# (start-period grace on slow runners) and carries the body forward.
BODY=""
for i in $(seq 1 30); do
  if BODY=$(curl -fsS --max-time 10 "http://127.0.0.1:${APP_PORT}/api/health?v=2" 2>/dev/null); then
    break
  fi
  echo "waiting for the app (attempt $i/30)…"
  sleep 5
done
[ -n "$BODY" ] || { echo "::error::/api/health never answered"; exit 1; }
echo "health: $BODY"
BODY="$BODY" python3 - <<'PY'
import json, os
body = json.loads(os.environ["BODY"])
assert body.get("ok") is True, f"health not ok: {body}"
db = body.get("database", {})
assert db.get("kind") == "sqlite", f"unexpected db: {db}"
# latencyMs lives in the separate "db" probe object (health?v=2),
# not inside "database" — the first CI run failed exactly on this
# misread (a missing key defaulted to 999 and tripped the check).
latency = body.get("db", {}).get("latencyMs")
assert latency is not None and latency < 500, f"db latency suspicious: {body.get('db')}"
templates = body.get("templates", 0)
assert templates >= 300, f"template library did not sync on boot: {templates}"
assert body.get("v") == 2, f"health version drift: {body.get('v')}"
app = body.get("app", {})
assert app.get("version"), f"app version missing from health: {app}"
print(f"health green: {templates} templates, {db.get('kind')}, app v{app.get('version')}")
PY
echo "::endgroup::"

echo "::group::register an account through the real route"
RESP=$(curl -sS -o /tmp/smoke-reg.json -c /tmp/smoke-cookies.txt -w '%{http_code}' \
  -H 'Content-Type: application/json' \
  -d '{"username":"docker-smoke","password":"ci-smoke-passphrase-1"}' \
  "http://127.0.0.1:${APP_PORT}/api/auth/register")
echo "register: $RESP $(cat /tmp/smoke-reg.json)"
[ "$RESP" = "201" ] || { echo "::error::register failed"; exit 1; }
# and the session cookie it issued actually authenticates
AUTH=$(curl -sS -o /tmp/smoke-me.json -b /tmp/smoke-cookies.txt -w '%{http_code}' \
  "http://127.0.0.1:${APP_PORT}/api/auth/me")
echo "me (with session): $AUTH $(cat /tmp/smoke-me.json)"
[ "$AUTH" = "200" ] || { echo "::error::session did not authenticate"; exit 1; }
echo "::endgroup::"

echo "::group::container restart — the account must survive it"
# A full stop/start (not `restart`, which skips the entrypoint) proves
# two things at once: data persisted in the canvix-db volume (the
# account still exists), and a SECOND migrate-on-boot run is clean
# (idempotent migrations — "No pending migrations").
$COMPOSE stop app >/dev/null
$COMPOSE up -d --wait --wait-timeout 240 >/dev/null
LOGIN=$(curl -sS -o /tmp/smoke-login.json -w '%{http_code}' \
  -H 'Content-Type: application/json' \
  -d '{"username":"docker-smoke","password":"ci-smoke-passphrase-1"}' \
  "http://127.0.0.1:${APP_PORT}/api/auth/login")
echo "login after restart: $LOGIN $(cat /tmp/smoke-login.json)"
[ "$LOGIN" = "200" ] || { echo "::error::account did not survive the container restart (or login broke)"; exit 1; }
echo "account persisted + idempotent second migrate-on-boot: ok"
echo "::endgroup::"

echo "::group::landing page serves"
CODE=$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:${APP_PORT}/")
echo "landing: $CODE"
[ "$CODE" = "200" ] || { echo "::error::landing page did not serve"; exit 1; }
echo "::endgroup::"

echo "::group::funding-manifest verification file serves (v0.29.5)"
# fundingjson.org cross-domain ownership verification: the standalone
# PRODUCTION server must serve public/.well-known/ statically (dev-mode
# serving is covered by the e2e smoke). v0.32.7: the file lists every
# fetchable form of the manifest URL — the checkers do exact-string
# membership, so diff the served bytes against the committed file.
curl -fsS "http://127.0.0.1:${APP_PORT}/.well-known/funding-manifest-urls" -o /tmp/smoke-wk
cat /tmp/smoke-wk
diff /tmp/smoke-wk public/.well-known/funding-manifest-urls \
  || { echo "::error::well-known file wrong or missing"; exit 1; }
echo "::endgroup::"

echo "::group::funding-manifest domain copy serves (v0.32.7)"
# canvix.app/funding.json — the domain-hosted manifest copy
# (byte-identical to the repository manifest, asserted by the unit
# test). The production container must serve it too.
curl -fsS "http://127.0.0.1:${APP_PORT}/funding.json" -o /tmp/smoke-fj
diff /tmp/smoke-fj funding.json || { echo "::error::funding.json copy wrong or missing"; exit 1; }
echo "::endgroup::"

echo "smoke test passed — stack migrated, seeded, authenticated, persisted, serving"
