// Probe a running standalone instance without PostgreSQL catalog assumptions.
const origin = process.env.CANVIX_URL || 'http://127.0.0.1:3000'
const response = await fetch(new URL('/api/health?v=2', origin), { signal: AbortSignal.timeout(10_000) })
const body = await response.json()
if (!response.ok || body.ok !== true) {
  console.error('Canvix health probe failed:', body.error ?? response.status)
  if (body.fix) console.error(body.fix)
  process.exitCode = 1
} else {
  console.log(`Canvix ready (${body.database.kind}, ${body.templates} templates)`)
}
export {}
