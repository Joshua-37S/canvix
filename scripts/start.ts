import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { databaseConfig } from '../src/lib/database-location'

const { url, syncUrl } = databaseConfig()
if (syncUrl) mkdirSync(dirname(url.slice('file:'.length)), { recursive: true, mode: 0o700 })
process.env.DATABASE_URL = url
// Next's generated server changes directory into the standalone bundle.
process.env.HOSTNAME = process.env.CANVIX_BIND_HOST ?? '127.0.0.1'
await import(resolve('.next/standalone/server.js'))
