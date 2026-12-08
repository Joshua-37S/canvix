import { PrismaLibSQL } from '@prisma/adapter-libsql'
import { PrismaClient } from '../generated/prisma/client'
import { databaseConfig } from './database-location'

export function createDbClient(rawUrl?: string): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaLibSQL(databaseConfig(rawUrl)),
    log: ['error'],
  })
}
