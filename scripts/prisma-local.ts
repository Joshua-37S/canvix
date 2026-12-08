import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { databaseConfig } from '../src/lib/database-location'

const { url, syncUrl } = databaseConfig()
if (syncUrl || !url.startsWith('file:')) {
  throw new Error('Prisma migrations require a standalone SQLite file. Apply migration SQL to the Turso primary instead.')
}
mkdirSync(dirname(url.slice('file:'.length)), { recursive: true, mode: 0o700 })
const prisma = spawnSync('prisma', process.argv.slice(2), {
  env: { ...process.env, DATABASE_URL: url },
  stdio: 'inherit',
})
if (prisma.error) throw prisma.error
process.exit(prisma.status ?? 1)
