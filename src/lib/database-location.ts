import { resolve } from 'node:path'

const DEFAULT_URL = 'file:./data/canvix.db'

export function databaseUrl(raw = process.env.DATABASE_URL): string {
  const url = raw?.trim() || DEFAULT_URL
  if (!url.startsWith('file:')) return url
  // Prisma's CLI resolves a relative file URL against the schema, while
  // libSQL uses the process directory. Resolve once from the project root.
  const filename = url.slice('file:'.length)
  if (!filename || filename.startsWith('//') || /[?#]/.test(filename)) {
    throw new Error('Use a file: URL followed by a local database path.')
  }
  return `file:${resolve(filename)}`
}
