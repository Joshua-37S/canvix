# syntax=docker/dockerfile:1
# Build the standalone Next server for the container architecture and
# package the SQLite migration runner alongside it.

FROM node:22-slim AS deps
WORKDIR /app

# Generate Prisma from the schema before copying application source.
COPY package.json package-lock.json ./
COPY prisma/schema.prisma prisma/schema.prisma
RUN npm ci --no-audit --no-fund \
 && test -f src/generated/prisma/internal/class.ts

# ── 2. builder ────────────────────────────────────────────────────
FROM rust:1-bookworm AS paste-bridge
WORKDIR /bridge
COPY crates/canvix-canva-bridge ./
RUN cargo build --locked --release

FROM node:22-slim AS builder
WORKDIR /app

# scripts/build.mjs branches on WORKERS_CI (Cloudflare Workers
# Builds) — Docker is the plain standalone path, so pin it off.
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/src/generated ./src/generated
COPY --from=paste-bridge /bridge/target/release/canvix-canva-bridge /opt/canvix-canva-bridge
COPY . .
ENV WORKERS_CI=
ENV CANVIX_BRIDGE_BINARY=/opt/canvix-canva-bridge
RUN npm run build \
 && test -f .next/standalone/server.js \
 || (echo "✗ next build did not emit .next/standalone" && exit 1)

# ── 3. runner ─────────────────────────────────────────────────────
FROM node:22-slim AS runner
WORKDIR /app

# dumb-init: PID 1 signal handling (SIGTERM reaches node, so
# `docker stop` drains in-flight requests instead of the 10 s kill).
# curl: the container healthcheck. openssl: NOT for the runtime —
# the app's prisma client is WASM — but for Prisma's own libssl
# DETECTION at image build and boot (the CLI shells out to
# `openssl version` to pick the engine binaryTarget). Without the
# CLI package, detection fails on a bare slim image and Prisma
# defaults to the openssl-1.1.x target, which bookworm (libssl3
# only) cannot run — observed on aarch64 (issue #99), where the
# correct target is linux-arm64-openssl-3.0.x. From the slim
# image's own bookworm apt — no extra repos.
RUN apt-get update \
 && apt-get install -y --no-install-recommends dumb-init curl ca-certificates openssl \
 && rm -rf /var/lib/apt/lists/*

# Keep the database directory owned by the non-root service account.
RUN groupadd --system --gid 1001 canvix \
 && useradd --system --uid 1001 --gid canvix canvix

# The standalone server Next's tracer assembled — server.js, the
# traced node_modules (sharp, pg, @prisma/client + wasm) AND (from
# scripts/build.mjs) .next/static + public/ inside it. One copy.
COPY --from=builder --chown=canvix:canvix /app/.next/standalone ./

# /opt/migrate: the prisma CLI toolchain for migrate-on-boot
# (docker-entrypoint.sh). Installed from its own minimal
# package.json so it CANNOT pull the app's dependency tree, pinned
# to the exact CLI version package-lock.json carries, and carrying
# the same effect override as the app — the @prisma/config→effect
# pin is why Dependabot #9 needed an override in the first place;
# without it the image would boot a known-vulnerable effect on
# every start. The trailing node check makes a regression loud.
RUN mkdir -p /opt/migrate \
 && cd /opt/migrate \
 && printf '%s\n' \
      '{' \
      '  "name": "canvix-migrate",' \
      '  "private": true,' \
      '  "description": "isolated prisma migrate-deploy toolchain (see Dockerfile)",' \
      '  "overrides": { "@prisma/config": { "effect": "^3.22.1" } }' \
      '}' > package.json \
 && npm install --no-audit --no-fund prisma@6.19.3 \
 # the app never uses the library engine (engineType="client"), so
 # the CLI's downloaded query-engine .so is dead weight in the image
 && rm -f node_modules/@prisma/engines/libquery_engine-*.so.node \
 && node -e "const v=require('effect/package.json').version;const p=v.split('.').map(Number);if(p[0]!==3||p[1]<22){console.error('effect '+v+' — override did not apply (Dependabot #9 regression)');process.exit(1)}console.log('effect override ok: '+v)" \
 # v0.34.3 (issue #99): the guard is ARCH-AGNOSTIC. The binary name
 # is the per-arch binaryTarget — schema-engine-debian-openssl-3.0.x
 # on x64, schema-engine-linux-arm64-openssl-3.0.x on aarch64 — so
 # the old exact-name test could never pass on arm. The glob accepts
 # whichever one this arch resolved to (with the openssl CLI
 # installed above, detection is correct on both) and still fails
 # loudly when none exists.
 && ls node_modules/@prisma/engines/schema-engine-* >/dev/null 2>&1 \
 || (echo "✗ migrate toolchain install failed" && exit 1)

# schema + migrations for migrate deploy; the entrypoint runs the
# CLI from /opt/migrate/node_modules/.bin/prisma
COPY --chown=canvix:canvix prisma ./prisma
COPY --chown=canvix:canvix docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x docker-entrypoint.sh \
 && install -d -o canvix -g canvix -m 0700 /app/data

# The standalone server binds process.env.HOSTNAME || 0.0.0.0 — but
# Docker sets HOSTNAME to the container id, which server.js would try
# (and fail) to bind. The entrypoint re-asserts it; the ENV is the
# default for anyone exec-ing a shell in the image.
ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=3000

USER canvix
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT}/api/health" || exit 1

ENTRYPOINT ["dumb-init", "--"]
CMD ["/app/docker-entrypoint.sh"]
