import type { PrismaClient } from '@/generated/prisma/client'
import { createDbClient } from '@/lib/db-client'

const globalForPrisma = globalThis as typeof globalThis & {
  canvixDb?: PrismaClient
}

export const db = globalForPrisma.canvixDb ??= createDbClient()
