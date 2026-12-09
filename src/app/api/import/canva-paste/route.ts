import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { NextRequest, NextResponse } from 'next/server'
import { anonHashFrom } from '@/lib/auth/anon'
import { CSRF_REJECTED, isSameOrigin } from '@/lib/auth/csrf'
import { canEditDesign } from '@/lib/auth/design-guard'
import { getSessionUser } from '@/lib/auth/session'
import { db } from '@/lib/db'
import type { AnyElement, PageData } from '@/lib/types'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const maxDuration = 10

const MAX_INPUT = 512 * 1024
const MAX_WIRE = 3 * 1024 * 1024
const ID = /^[A-Za-z0-9_-]{1,100}(?![\s\S])/
const MEDIA_PATH = /^\/api\/media\/([A-Za-z0-9_-]{1,100})(?![\s\S])/
const RASTER_DATA = /^data:image\/(?:png|jpeg|gif|webp);base64,/
let active = 0

interface BridgeOutput {
  app: 'canvix'
  v: 1
  elements: AnyElement[]
  pages: PageData[]
  report: { unsupportedCount: number; unsupported: string[] }
}

async function bindOwnedMedia(output: BridgeOutput, ownerId: string | null, anonKey: string | null) {
  const media = output.pages.flatMap((page) => page.elements.flatMap((element, index) => {
    if ((element.type !== 'image' && element.type !== 'frame') || !element.src) return []
    if (RASTER_DATA.test(element.src)) return []
    return [{ page, index, element, id: MEDIA_PATH.exec(element.src)?.[1] }]
  }))
  const ids = [...new Set(media.flatMap(({ id }) => id ? [id] : []))]
  const attribution = ownerId ? { ownerId } : anonKey ? { ownerId: null, anonKey } : null
  const owned = attribution && ids.length ? await db.media.findMany({
    where: { ...attribution, id: { in: ids }, finalizedAt: { not: null } },
    select: { id: true },
  }) : []
  const allowed = new Set(owned.map(({ id }) => id))
  let skipped = 0
  for (const { page, index, element, id } of media) {
    if (id && allowed.has(id)) continue
    page.elements[index] = { ...element, type: 'frame', frameShape: 'rect', src: '', fill: '#E3E8ED' }
    skipped++
  }
  if (skipped) {
    output.report.unsupportedCount += skipped
    output.report.unsupported.push('An unavailable image was left as an editable frame.')
  }
  output.elements = output.pages[0]?.elements ?? []
}

async function readBounded(req: NextRequest) {
  const reader = req.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const chunks: string[] = []
  const timeout = AbortSignal.timeout(5_000)
  const cancel = () => { void reader.cancel().catch(() => undefined) }
  timeout.addEventListener('abort', cancel, { once: true })
  req.signal.addEventListener('abort', cancel, { once: true })
  let size = 0
  try {
    for (;;) {
      const part = await reader.read()
      if (timeout.aborted || req.signal.aborted) throw new Error('Clipboard request expired')
      if (part.done) break
      size += part.value.byteLength
      if (size > MAX_WIRE) {
        cancel()
        return null
      }
      chunks.push(decoder.decode(part.value, { stream: true }))
    }
    chunks.push(decoder.decode())
    return chunks.join('')
  } finally {
    timeout.removeEventListener('abort', cancel)
    req.signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
}

function invokeBridge(file: string, input: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(file, [], {
      shell: false, timeout: 5_000, killSignal: 'SIGKILL', maxBuffer: MAX_WIRE, signal,
      env: { NODE_ENV: 'production' },
    }, (error, stdout) => error ? reject(error) : resolve(stdout))
    // A rejected or cancelled child may close its pipe before stdin drains.
    child.stdin?.on('error', () => child.kill('SIGKILL'))
    child.stdin?.end(input)
  })
}

function reply(body: unknown, status: number) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return reply(CSRF_REJECTED, 403)
  const rate = checkRateLimit(req, 'import:canva-paste')
  if (!rate.ok) return rateLimitResponse(rate)
  if (active >= 2) return reply({ error: 'The paste converter is busy. Try again shortly.' }, 503)
  active++
  try {
    if (Number(req.headers.get('content-length')) > MAX_WIRE) {
      return reply({ error: 'Clipboard request is too large.' }, 413)
    }
    let body: { designId?: unknown; format?: unknown; input?: unknown; allow_raster_fallback?: unknown }
    try {
      const raw = await readBounded(req)
      if (raw === null) return reply({ error: 'Clipboard request is too large.' }, 413)
      const parsed: unknown = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object') throw new Error('Invalid request')
      body = parsed
    } catch {
      return reply({ error: 'Invalid clipboard request.' }, 400)
    }
    if ((body.format !== 'html' && body.format !== 'capture') || typeof body.input !== 'string') {
      return reply({ error: 'Send HTML or capture JSON as clipboard text.' }, 400)
    }
    if (Buffer.byteLength(body.input) > MAX_INPUT) {
      return reply({ error: 'Clipboard content exceeds 512 KiB.' }, 413)
    }
    if (typeof body.designId !== 'string' || !ID.test(body.designId)) {
      return reply({ error: 'Open a design before importing clipboard content.' }, 400)
    }
    // Preserve the editor's link-access policy on the private Canvix host.
    // Account-owned designs require a verified session. Guest media still
    // requires the anonymous browser token that owns the finalized upload.
    const [design, user] = await Promise.all([
      db.design.findUnique({ where: { id: body.designId }, select: { ownerId: true } }),
      getSessionUser(req),
    ])
    if (!design || !canEditDesign(design, user)) return reply({ error: 'This design is unavailable for editing.' }, 403)
    const name = process.platform === 'win32' ? 'canvix-canva-bridge.exe' : 'canvix-canva-bridge'
    const bundled = join(process.cwd(), name)
    const local = join(process.cwd(), 'crates', 'canvix-canva-bridge', 'target', 'release', name)
    const file = existsSync(bundled) ? bundled : local
    const result = JSON.parse(await invokeBridge(file, JSON.stringify({
      format: body.format, input: body.input, allow_raster_fallback: body.allow_raster_fallback === true,
    }), req.signal))
    if (result.error) {
      const status = result.error.code === 'limit' ? 413 : 422
      return reply({ error: result.error.message }, status)
    }
    if (result.output?.app !== 'canvix' || result.output.v !== 1) throw new Error('Invalid converter output')
    await bindOwnedMedia(result.output, user?.id ?? null, user ? null : anonHashFrom(req))
    return reply(result.output, 200)
  } catch {
    return reply({ error: 'The paste converter is unavailable. Try again shortly.' }, 503)
  } finally {
    active--
  }
}
