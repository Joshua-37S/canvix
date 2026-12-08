import { resolve } from 'node:path'

const DEFAULT_URL = 'file:./data/canvix.db'
const DEFAULT_REPLICA_URL = 'file:./data/canvix-replica.db'

function resolveFileUrl(url: string): string {
  if (!url.startsWith('file:')) return url
  // Prisma's CLI resolves a relative file URL against the schema, while
  // libSQL uses the process directory. Resolve once from the project root.
  const filename = url.slice('file:'.length)
  if (!filename || filename.startsWith('//') || /[?#]/.test(filename)) {
    throw new Error('Use a file: URL followed by a local database path.')
  }
  return `file:${resolve(filename)}`
}

function checkRemoteUrl(value: string, name: string): void {
  const url = URL.parse(value)
  if (!url?.hostname || !['libsql:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error(`${name} must be a libsql:// or https:// URL without embedded credentials.`)
  }
}

export function databaseConfig(raw?: string, env: Record<string, string | undefined> = process.env) {
  const explicitUrl = (raw ?? env.DATABASE_URL)?.trim()
  const syncUrl = env.LIBSQL_SYNC_URL?.trim() || undefined
  const url = resolveFileUrl(
    explicitUrl ||
      (syncUrl ? DEFAULT_REPLICA_URL : env.TURSO_DATABASE_URL?.trim() || DEFAULT_URL),
  )
  const local = url.startsWith('file:')
  if (syncUrl) {
    checkRemoteUrl(syncUrl, 'LIBSQL_SYNC_URL')
    if (!local) throw new Error('LIBSQL_SYNC_URL requires a file: DATABASE_URL for the local replica.')
  }
  if (!local) checkRemoteUrl(url, explicitUrl ? 'DATABASE_URL' : 'TURSO_DATABASE_URL')

  const authToken = !local || syncUrl ? env.TURSO_AUTH_TOKEN?.trim() : undefined
  if ((!local || syncUrl) && !authToken) {
    throw new Error('TURSO_AUTH_TOKEN is required for Turso connections and replicas.')
  }
  return { url, syncUrl, authToken, syncInterval: syncUrl ? 30 : undefined }
}
