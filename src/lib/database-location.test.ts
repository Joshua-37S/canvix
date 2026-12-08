import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { databaseConfig } from './database-location'

const remote = 'libsql://example.turso.io'

describe('databaseConfig', () => {
  it('uses the repository-local SQLite file by default', () => {
    expect(databaseConfig(undefined, {}).url).toBe(`file:${resolve('data/canvix.db')}`)
  })

  it('keeps the explicit file separate from remote credentials', () => {
    expect(databaseConfig(undefined, {
      DATABASE_URL: 'file:./local.db', TURSO_DATABASE_URL: remote, TURSO_AUTH_TOKEN: 'test',
    })).toMatchObject({ url: `file:${resolve('local.db')}`, authToken: undefined, syncUrl: undefined })
  })

  it('uses the hosted alias when no explicit database URL is set', () => {
    expect(databaseConfig(undefined, {
      TURSO_DATABASE_URL: remote, TURSO_AUTH_TOKEN: 'test',
    })).toMatchObject({ url: remote, authToken: 'test' })
  })

  it('defaults replication to a separate file and passes through sync options', () => {
    expect(databaseConfig(undefined, {
      LIBSQL_SYNC_URL: remote, TURSO_AUTH_TOKEN: 'test',
    })).toMatchObject({
      url: `file:${resolve('data/canvix-replica.db')}`, syncUrl: remote, authToken: 'test', syncInterval: 30,
    })
  })

  it('requires credentials and a local replica path', () => {
    expect(() => databaseConfig(undefined, { LIBSQL_SYNC_URL: remote })).toThrow('TURSO_AUTH_TOKEN')
    expect(() => databaseConfig(remote, { LIBSQL_SYNC_URL: remote, TURSO_AUTH_TOKEN: 'test' }))
      .toThrow('requires a file:')
  })
})
