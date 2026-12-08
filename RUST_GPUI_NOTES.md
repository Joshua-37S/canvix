# Canvix SQLite and Rust/GPUI Notes

## Run the Standalone App

From the repository root, use a supported Node.js version and Bun.

```sh
bun install --frozen-lockfile
bun run db:setup
bun run build
bun run start
```

The default is `DATABASE_URL=file:./data/canvix.db`. Paths are relative to
the repository root. The startup script resolves the path before Next.js
changes to its standalone directory. Keep the database outside the build
output. Use SQLite's backup command for a consistent copy of a live database.

The Pro runs Canvix in the `canvix-web` Rex job. It listens on
`127.0.0.1:3000`. Tailscale Serve provides HTTPS on port 8520 under the
tailnet's existing access rules.

```sh
~/bin/tmrun canvix-web -- env PORT=3000 /opt/homebrew/bin/bun run start
tailscale serve --bg --https=8520 http://127.0.0.1:3000
```

The job stays up when the chat closes. Start it again after reboot once the
NVMe is mounted. If Rex kept its finished session open, close that stopped
session first or use a new job label. Verify `/api/health?v=2` and confirm the app is loopback-only
before changing the proxy. If you need to remove the proxy, turn off this port
with `tailscale serve --https=8520 off`.

## Database Port

- `prisma/schema.prisma` describes the SQLite schema. The checked-in SQLite
  migrations create it and establish integer sequence IDs.
  Upstream PostgreSQL migration history lives in `prisma/postgresql-migrations/`.
  This install starts with a new database. A later PostgreSQL import should
  copy rows in foreign-key order and verify counts, IDs, media hashes and
  document round-trips on a staging copy before cutover.
- The application and seed share `src/lib/db-client.ts`. Prisma's command-line
  migration runner uses a local SQLite file. App and seed can connect directly
  to Turso with `DATABASE_URL=libsql://…` and `TURSO_AUTH_TOKEN` in a local
  environment file. Use the Turso CLI to apply the checked-in SQL separately,
  then seed the remote database with `bun run db:seed`.
- Deployment verification covered local libSQL on the Pro. Turso service
  provisioning and an embedded replica are future deployment steps. The
  replica needs an explicit sync policy and an online writer. Validate media
  sizes, write contention and collaboration latency against the chosen Turso
  plan before switching.
- SQLite uses numbered `?N` binds for existing raw queries. Chunked uploads
  compare the stored byte length and cast concatenated bytes back to BLOB.
  Collaboration inserts use the unique `(designId, eventId)` index and a
  targeted conflict clause so a retried batch does not duplicate events.
  The Prisma `Int` sequence uses a signed 32-bit range. Treat cursors as
  opaque positions and review the limit before a large legacy event import.

## Document Contract

| Storage | Reader and writer contract |
| --- | --- |
| `Design` | Stable string ID, name, canvas width and height in pixels, optional thumbnail and ownership metadata. `pages` is an ordered JSON array. |
| `DesignVersion` | Snapshot of name, canvas dimensions and pages for the same design ID. |
| `Template` and `UserTemplate` | Reuse the page array shape. Apply a template by creating a new design identity. |
| `Media` | Byte BLOB, MIME type, size, content hash and finalisation state. Designs can reference `/api/media/<id>`, inline data URLs or remote URLs. Carry referenced media when moving a design. |
| `DesignEvent` and `Presence` | Collaboration events and transient presence. Read the saved design first, then resume events from its cursor through the API. |

Start with `PageData`, `AnyElement` and `Background` in
[`src/lib/types.ts`](src/lib/types.ts). Each page has a stable ID, background
and ordered elements. An element's `type` determines its fields. Page-level
dimensions override the design dimensions when present. Preserve unknown
fields, element order and IDs when a client saves a document back. Preserve
`_m`, `_pm` and tombstones for offline merges
([`src/lib/collab/merge.ts`](src/lib/collab/merge.ts)).

Prisma declares JSON columns as `JSONB`, but libSQL stores these documents
as JSON text. A native reader can pass fetched text to `serde_json`. Store
UTC date-time text in the format used by the adapter, for example
`2026-12-08T15:28:52.049+00:00`. Treat application concurrency checks and
timestamp updates as part of the write contract. Enable foreign keys on every
SQLite connection and apply the same migration history.

Start the GPUI port with a read-only design and media reader and a renderer
for a single page. Add round-trip fixtures covering text, images, page
dimensions, unknown element fields and tombstones before enabling writes.
Use the existing HTTP save route while the web app is sharing the database,
then implement equivalent save and merge semantics for direct writes.
If introducing a portable document file, put a format version on its outer
envelope and preserve the stored pages payload inside it.

GPUI background removal can take decoded image pixels and return PNG with
alpha through an independent inference interface. Verify licences, output
quality and memory use before choosing ONNX with Core ML acceleration or
Apple Vision. Keep inference outputs in the same media contract.
