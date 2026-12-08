import { PrismaLibSQL } from '@prisma/adapter-libsql'
import { PrismaClient } from '../generated/prisma/client'
import { databaseUrl } from './database-location'

export function createDbClient(rawUrl?: string): PrismaClient {
  const url = databaseUrl(rawUrl)
  if (!/^(file:|libsql:\/\/|https:\/\/)/.test(url)) {
    throw new Error('DATABASE_URL must be a SQLite file: path or a Turso libsql:// or https:// URL.')
  }
  const local = url.startsWith('file:')
  const authToken = local ? undefined : process.env.TURSO_AUTH_TOKEN?.trim()
  if (!local && !authToken) throw new Error('TURSO_AUTH_TOKEN is required for a remote database.')
  return new PrismaClient({ adapter: new PrismaLibSQL({ url, authToken }), log: ['error'] })
}
