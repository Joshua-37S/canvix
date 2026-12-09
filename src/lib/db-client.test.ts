import { mkdtempSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDbClient } from './db-client'

const dirs: string[] = []

function databasePath() {
  const dir = mkdtempSync(join(tmpdir(), 'canvix-sqlite-'))
  dirs.push(dir)
  return join(dir, 'canvix data.db')
}

afterEach(() => {
  vi.unstubAllEnvs()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('the local Prisma adapter', () => {
  it('never creates a missing database when supervised', async () => {
    vi.stubEnv('CANVIX_REQUIRE_EXISTING_DB', '1')
    const file = databasePath()
    const client = createDbClient(`file:${file}`)
    try {
      await expect(client.$connect()).rejects.toThrow()
      expect(existsSync(file)).toBe(false)
    } finally {
      await client.$disconnect()
    }
  })

  it('configures replacement connections and serializes read-modify-write transactions', async () => {
    vi.stubEnv('CANVIX_REQUIRE_EXISTING_DB', '0')
    const file = databasePath()
    const seed = createDbClient(`file:${file}`)
    try {
      await seed.$executeRaw`CREATE TABLE counter (value INTEGER NOT NULL)`
      await seed.$executeRaw`INSERT INTO counter VALUES (0)`
      await seed.$executeRaw`CREATE TABLE parent (id INTEGER PRIMARY KEY)`
      await seed.$executeRaw`CREATE TABLE child (parentId INTEGER REFERENCES parent(id))`
    } finally {
      await seed.$disconnect()
    }

    vi.stubEnv('CANVIX_REQUIRE_EXISTING_DB', '1')
    const client = createDbClient(`file:${file}`)
    try {
      await Promise.all(Array.from({ length: 8 }, () => client.$transaction(async (tx) => {
        const [{ value }] = await tx.$queryRaw<{ value: bigint }[]>`SELECT value FROM counter`
        await tx.$executeRaw`UPDATE counter SET value = ${Number(value) + 1}`
      })))
      const [{ value }] = await client.$queryRaw<{ value: bigint }[]>`SELECT value FROM counter`
      expect(Number(value)).toBe(8)
      for (const [pragma, expected] of [
        ['journal_mode', 'wal'], ['foreign_keys', '1'], ['synchronous', '2'], ['busy_timeout', '5000'],
      ]) {
        const [row] = await client.$queryRawUnsafe<Record<string, unknown>[]>(`PRAGMA ${pragma}`)
        expect(String(Object.values(row)[0])).toBe(expected)
      }
      await expect(client.$executeRaw`INSERT INTO child VALUES (999)`).rejects.toThrow(/foreign key/i)
    } finally {
      await client.$disconnect()
    }
  })
})
