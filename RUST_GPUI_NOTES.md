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
output.

The Pro runs the single Canvix primary bare-metal on the NVMe. A user
LaunchAgent supervises Bun on `127.0.0.1:3000`. Tailscale Serve provides
HTTPS on port 8520 under the tailnet's existing access rules. The Air and
Neo use the editor as thin clients without a local server or database copy.

To install the launch agents on the Pro after building the standalone app,
run these commands from the project root. Use `bootout` for each existing
job before reinstalling its configuration. A user LaunchAgent starts at
login. It checks the mount path, recorded volume UUID and existing database
before starting Bun. SQLite also opens the file in read/write mode with
creation disabled.

```sh
bash scripts/macos/install-canvix-agents.sh
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.ja.canvix.plist"
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.ja.canvix.backup.plist"
curl -fsS 'http://127.0.0.1:3000/api/health?v=2'
```

After a new build, restart the service with
`launchctl kickstart -k "gui/$(id -u)/com.ja.canvix"` and check the public
tailnet URL and local health endpoint. The wrapper and logs live under
`~/Library/Application Support/Canvix` on the internal SSD.

The backup LaunchAgent takes a consistent `VACUUM INTO` snapshot daily at
3:30am into that directory's private `backups` folder on the FileVault
SSD. The script publishes a snapshot only after SQLite's integrity check
passes. Run it on demand with
`launchctl kickstart "gui/$(id -u)/com.ja.canvix.backup"` and check its
exit code and log. To exercise recovery, use SQLite's `.restore` against
a separate private file. Run `PRAGMA integrity_check` and
`PRAGMA foreign_key_check`, compare key row counts with the snapshot,
and boot the restored file on an isolated loopback port before replacing
the primary. The jobs leave completed snapshots in place.
[SQLite VACUUM INTO](https://www.sqlite.org/lang_vacuum.html)

## Database Port

- `prisma/schema.prisma` describes the SQLite schema. The checked-in SQLite
  migrations create it and establish integer sequence IDs.
  Upstream PostgreSQL migration history lives in `prisma/postgresql-migrations/`.
  This install starts with a new database. A later PostgreSQL import should
  copy rows in foreign-key order and verify counts, IDs, media hashes and
  document round-trips on a staging copy before cutover.
- The application and seed share `src/lib/db-client.ts`. Run local migrations
  on standalone SQLite. For Turso, apply the checked-in SQL on the primary, then
  run `bun run db:seed` in direct Turso mode. Keep tokens in local server
  configuration and keep the original NVMe file until import is verified.
- Local Prisma connections use WAL, a five-second SQLite busy timeout,
  foreign-key enforcement and `synchronous=FULL`. The same settings apply
  when libSQL replaces a connection after handing one to a transaction.
  The adapter serializes access within the server. Explicit write
  transactions acquire SQLite's write lock at `BEGIN IMMEDIATE`.
  [SQLite PRAGMA reference](https://sqlite.org/pragma.html)
- SQLite uses numbered `?N` binds for existing raw queries. Chunked uploads
  compare the stored byte length and cast concatenated bytes back to BLOB.
  Collaboration inserts use the unique `(designId, eventId)` index and a
  targeted conflict clause so a retried batch does not duplicate events.
  The Prisma `Int` sequence uses a signed 32-bit range. Treat cursors as
  opaque positions and review the limit before a large legacy event import.

## Turso, Replicas and Offline Editing

| Mode | Server environment | Behaviour |
| --- | --- | --- |
| Local | Leave database variables unset, or set `DATABASE_URL=file:./data/canvix.db`. | A local writable NVMe database. |
| Remote | Set `TURSO_DATABASE_URL=libsql://…` and `TURSO_AUTH_TOKEN`. Unset `DATABASE_URL` when using the alias. | Direct connection to an existing Turso primary. A remote `DATABASE_URL` also works. |
| Embedded replica for trusted server experiments | Set `LIBSQL_SYNC_URL=libsql://…` and `TURSO_AUTH_TOKEN`. Leave `DATABASE_URL` unset for `data/canvix-replica.db`, or point it at a new local file. | Local reads, periodic 30-second sync and writes forwarded to the primary. An explicit `DATABASE_URL` must be a file for this mode. |

Prisma and its adapter currently resolve to **6.19.3**, with
`@libsql/client` **0.8.1**. The **6.16.0** adapter's npm metadata also
requires the libSQL client. The Prisma factory consumes that client's
execution and transaction interfaces. The pure-Rust Turso Database
(formerly Limbo) exposes a different prepared-statement API. Its
`@tursodatabase/database` package cannot substitute for libSQL in this
factory. Using it would need a separate Prisma driver adapter or a native
persistence layer. Use a new test file for a Rust pilot. See
[Prisma's v6 driver guide](https://docs.prisma.io/docs/orm/v6/overview/databases/turso),
[Turso's SDK comparison](https://docs.turso.tech/sdk/ts/reference) and
[the pure-Rust engine's compatibility notes](https://github.com/tursodatabase/turso/blob/main/COMPAT.md).

The Astra, Sol and Opus reviews converge on one writable Pro primary and
thin Air and Neo clients. Full replicas carry account, session and provider
data, sensitive credentials and media BLOBs. Keep the replica modes for
trusted server experiments. The pinned libSQL replica still needs its
primary for writes. The browser can queue edits in an open editor during a
disconnect and replay them after reconnecting. Offline cold launch and
offline media uploads require additional app work. A future native client
can cache selected designs and media per user and replay authorised,
idempotent edits. A database sync that replaces a whole JSON row cannot
arbitrate simultaneous edits inside that row. Hosted and replica operation
still need an acceptance pass against a provisioned primary.

## Runtime and Packaging

- **Bun 1.4.5 (Zig and JavaScriptCore).** Runs the Pro service. Keep it for
  this setup. The standalone bundle has native libSQL and Sharp dependencies.
- **Node 26.14.0 (V8).** The same macOS standalone bundle returned
  a healthy SQLite response with 366 templates. Next.js documents the standalone `node server.js` entry.
  Set the absolute SQLite URL and loopback bind before launching it.
  Use this entry point in the Linux container.
  [Next.js standalone output](https://nextjs.org/docs/app/api-reference/config/next-config-js/output)
- **Deno 2.9.8 (Rust and V8).** On the Pro, the unmodified entry failed
  because `require` was unavailable. `--unstable-detect-cjs`
  enabled startup with local `node_modules` and FFI, but the bundled
  libSQL selected its Deno web export and rejected the local `file:` URL.
  `/api/health` returned 503. A future trial can explicitly select the
  native Node export in a separate build and recheck database writes,
  auth cookies, SSE, media ranges and Sharp export.
  [Deno's Node compatibility notes](https://docs.deno.com/runtime/fundamentals/node/)
- **Build.** The build log identifies Turbopack, the Rust bundler.
  Next already uses Rust-based SWC for the compiler and Lightning CSS
  in Turbopack for CSS. The type-check is still TypeScript. Moving the
  server to Deno would leave these build layers in place.
  [Turbopack](https://nextjs.org/docs/app/api-reference/turbopack),
  [SWC](https://nextjs.org/docs/architecture/nextjs-compiler),
  [Lightning CSS](https://nextjs.org/docs/pages/api-reference/config/next-config-js/useLightningcss)
- **Dock wrapper.** Pake can wrap the existing HTTPS origin in a macOS
  WebView. Use Tauri directly if native file access, a narrowly scoped
  command bridge or a bundled local process becomes necessary. Keep
  remote navigation outside privileged WebViews and verify clipboard,
  file export and on-device inference before shipping either.
  [Pake](https://github.com/tw93/Pake),
  [Tauri security model](https://v2.tauri.app/security/)
- **Containers.** Kiri and OrbStack run Linux VMs on macOS. Use them for
  Linux parity when needed. Keep the SQLite volume inside the VM and use
  SQLite backups to move data. The existing Docker VM could validate
  Compose configuration but ran out of disk space when downloading its
  base image. The Pro's live service remains bare-metal.
  [Kiri architecture](https://docs.runkiri.com/how-it-works/),
  [OrbStack architecture](https://docs.orbstack.dev/architecture)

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
