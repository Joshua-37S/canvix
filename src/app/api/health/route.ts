import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { databaseConfig } from '@/lib/database-location'
import { APP_VERSION, APP_BUILD_COMMIT, APP_BUILD_TIME } from '@/lib/observability'
import { withLogging } from '@/lib/observability'

// GET /api/health — one-shot setup diagnostics.
// Tells you whether the database is reachable, migrated and seeded,
// and prints the exact fix when it is not. Point a browser here first
// whenever designs/templates fail to open after a host switch
// (e.g. Neon → Supabase).
//
// v0.12.5 (H7): ?v=2 adds the observability payload — aggregate
// counts (never ids), a DB latency probe and the app version —
// behind an explicit opt-in so plain liveness probes stay as cheap
// as they were. v1's shape is otherwise unchanged (additive `v`).

const REQUIRED_TABLES = [
  'AIUsage', 'ApiKey', 'AppConfig', 'BrandKitRecord', 'Comment', 'DailyActive',
  'Design', 'DesignAgentRun', 'DesignEvent', 'DesignProvenance', 'DesignVersion',
  'Folder', 'Media', 'PluginAsset', 'PluginInstall', 'Presence', 'Session',
  'Template', 'TrafficStat', 'User', 'UserAIProvider', 'UserTemplate',
]
const SEQUENCE_TABLES = ['DesignEvent', 'TrafficStat', 'DailyActive']

async function __canvix_get(req: NextRequest) {
  const { url, syncUrl } = databaseConfig()
  const database = { kind: syncUrl ? 'libsql-replica' : url.startsWith('file:') ? 'sqlite' : 'turso' }
  const setup = database.kind === 'sqlite'
    ? 'Run bun run db:setup to apply migrations and seed templates.'
    : 'Apply the checked-in migrations and seed on the Turso primary, then allow the replica to catch up.'
  const wantsV2 = req.nextUrl.searchParams.get('v') === '2'

  const probeStart = Date.now()
  try {
    await db.$queryRaw`SELECT 1`
  } catch {
    return NextResponse.json(
      {
        ok: false,
        step: 'connect',
        database,
        error: 'Cannot connect to the database',
        fix: 'Check the SQLite path or the Turso URL and token.',
      },
      { status: 503 }
    )
  }
  const dbLatencyMs = Date.now() - probeStart

  // Check for the app tables on both local SQLite and remote Turso.
  const rows = await db.$queryRaw<{ table_name: string; sql: string | null }[]>`
    SELECT name AS table_name, sql FROM sqlite_schema WHERE type = 'table'
  `
  const present = new Map(rows.map((r) => [r.table_name, r.sql]))
  const missing = REQUIRED_TABLES.filter((t) => !present.has(t))
  const invalidSequences = SEQUENCE_TABLES.filter(
    (t) => present.has(t) && !/\bINTEGER\b[^,\n]*\bPRIMARY KEY AUTOINCREMENT\b/i.test(present.get(t) ?? ''),
  )
  if (missing.length || invalidSequences.length) {
    return NextResponse.json(
      {
        ok: false,
        step: 'migrate',
        database,
        error: missing.length
          ? `Missing tables: ${missing.join(', ')}`
          : `Invalid sequence keys: ${invalidSequences.join(', ')}`,
        fix: setup,
      },
      { status: 503 }
    )
  }

  // 4. seeded? (template library loaded)
  const [templateCount] = await db.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*) AS count FROM "Template"
  `
  const templates = Number(templateCount?.count ?? 0)
  if (templates === 0) {
    return NextResponse.json(
      {
        ok: false,
        step: 'seed',
        database,
        error: 'Template table is empty',
        fix: database.kind === 'libsql-replica' ? setup : 'Run bun run db:seed to load the built-in template library.',
      },
      { status: 503 }
    )
  }

  // 5. all green (v1: unchanged shape + explicit version tag)
  if (!wantsV2) {
    return NextResponse.json(
      {
        v: 1,
        ok: true,
        database,
        templates,
      },
      {
        headers: {
          // v0.9.2: diagnostics must never be cached (stale health is worse
          // than none) and should not be indexed.
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex',
        },
      }
    )
  }

  // 5b. v2: the observability payload — counts only, never ids
  // (H7 acceptance: “returns counts without leaking ids”)
  const [designs, users, media, versions, comments] = await Promise.all([
    db.$queryRaw<{ count: bigint }[]>`SELECT COUNT(*) AS count FROM "Design" WHERE "deletedAt" IS NULL`,
    db.$queryRaw<{ count: bigint }[]>`SELECT COUNT(*) AS count FROM "User"`,
    db.$queryRaw<{ count: bigint; bytes: bigint | null }[]>`SELECT COUNT(*) AS count, COALESCE(SUM("size"), 0) AS bytes FROM "Media" WHERE "finalizedAt" IS NOT NULL`,
    db.$queryRaw<{ count: bigint }[]>`SELECT COUNT(*) AS count FROM "DesignVersion"`,
    db.$queryRaw<{ count: bigint }[]>`SELECT COUNT(*) AS count FROM "Comment"`,
  ])
  const n = (r: { count: bigint }[] | undefined) => Number(r?.[0]?.count ?? 0)
  return NextResponse.json(
    {
      v: 2,
      ok: true,
      database,
      templates,
      counts: {
        designs: n(designs),
        users: n(users),
        media: n(media),
        mediaBytes: Number(media?.[0]?.bytes ?? 0),
        versions: n(versions),
        comments: n(comments),
      },
      db: { latencyMs: dbLatencyMs },
      app: { version: APP_VERSION, commit: APP_BUILD_COMMIT, builtAt: APP_BUILD_TIME, uptimeSec: Math.round(process.uptime()) },
    },
    {
      headers: {
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex',
      },
    }
  )
}

// v0.12.5 (H7): opt-in request logging wrapper — passthrough
// unless CANVIX_LOG=requests (see src/lib/observability.ts)
export const GET = withLogging('GET /api/health', __canvix_get)
