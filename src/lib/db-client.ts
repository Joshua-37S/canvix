import { PrismaLibSQL } from '@prisma/adapter-libsql'
import type { Client, Config, TransactionMode } from '@libsql/client'
import { pathToFileURL } from 'node:url'
import { PrismaClient } from '../generated/prisma/client'
import { databaseConfig } from './database-location'

class CanvixLibSQL extends PrismaLibSQL {
  override createClient(config: Config): Client {
    const local = config.url.startsWith('file:/') && !config.syncUrl
    if (!local) return super.createClient(config)

    // The SDK decodes the outer file path before passing it to SQLite.
    // Pass a nested SQLite file URI to set the native no-create open mode.
    const url = process.env.CANVIX_REQUIRE_EXISTING_DB === '1'
      ? 'file:' + encodeURIComponent(pathToFileURL(config.url.slice(5)).href + '?mode=rw')
      : config.url
    const client = super.createClient({ ...config, url })
    const execute = client.execute.bind(client)
    const executeMultiple = client.executeMultiple.bind(client)
    const transaction = client.transaction.bind(client)
    const batch = client.batch.bind(client)
    let configure: Promise<void> | undefined
    function ready() {
      return configure ??= (async () => {
        await execute('PRAGMA busy_timeout = 5000')
        const journal = await execute('PRAGMA journal_mode')
        if (journal.rows[0]?.[0] !== 'wal') {
          const enabled = await execute('PRAGMA journal_mode = WAL')
          if (enabled.rows[0]?.[0] !== 'wal') throw new Error('Could not enable SQLite WAL mode.')
        }
        await executeMultiple('PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL;')
      })().catch((error: unknown) => {
        configure = undefined
        throw error
      })
    }
    client.execute = async (...args) => {
      await ready()
      return execute(...args)
    }
    client.executeMultiple = async (sql) => {
      await ready()
      return executeMultiple(sql)
    }
    client.batch = async (statements, mode) => {
      await ready()
      return batch(statements, mode)
    }
    // Prisma holds its adapter mutex until commit/rollback. Reserve the
    // writer at BEGIN so reads inside a transaction cannot fail an upgrade.
    client.transaction = async (mode?: TransactionMode) => {
      await ready()
      const tx = await transaction(mode === 'read' ? 'read' : 'write')
      // The SDK hands this connection to the transaction and opens a new one
      // for the next operation. Runtime PRAGMAs must follow that new connection.
      configure = undefined
      return tx
    }
    return client
  }
}

export function createDbClient(rawUrl?: string): PrismaClient {
  const config = databaseConfig(rawUrl)
  if (process.env.CANVIX_REQUIRE_EXISTING_DB === '1' &&
      (!config.url.startsWith('file:/') || config.syncUrl)) {
    throw new Error('The supervised Canvix service requires an existing local SQLite database.')
  }
  return new PrismaClient({
    adapter: new CanvixLibSQL(config),
    log: ['error'],
  })
}
