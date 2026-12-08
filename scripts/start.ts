import { resolve } from 'node:path'
import { databaseUrl } from '../src/lib/database-location'

process.env.DATABASE_URL = databaseUrl()
// Next's generated server changes directory into the standalone bundle.
process.env.HOSTNAME = process.env.CANVIX_BIND_HOST ?? '127.0.0.1'
await import(resolve('.next/standalone/server.js'))
