// ─────────────────────────────────────────────────────────────
// system-clipboard — cross-tab copy & OS paste (v0.14, D2).
//
// The in-editor clipboard stays the same-tab fast path (the store's
// module-level array, zero latency, no permissions). This module adds
// the SYSTEM side: copying writes a Canvix envelope to the OS
// clipboard (custom MIME + text/plain fallback so Firefox — which
// only supports writeText — still round-trips), and the paste path
// accepts the envelope back, OS image files, or falls back to the
// internal clipboard.
//
// Pasting is an UNTRUSTED INPUT surface: anything on the other side
// of the OS clipboard can hand us JSON. sanitizePastedElements keeps
// only known element types, caps every string/array/depth, forces
// finite geometry, and drops dangerous keys — the document pipeline
// only ever sees shapes it could have produced itself.
// ─────────────────────────────────────────────────────────────

import type { AnyElement, ElementType, PageData } from '@/lib/types'
import { isImageFilterId, clampFilterIntensity } from '@/lib/image-filters'
import { isChartKind, clampChartHole, sanitizeChartLabels, sanitizeChartSeries } from '@/lib/chart-geometry'

export const CANVIX_MIME = 'application/x-canvix'
const MAX_FOREIGN_PASTE = 512 * 1024

export interface ForeignPaste {
  format: 'html' | 'capture'
  input: string
  explicitCanva: boolean
}

/** Capture synchronous clipboard data before the browser invalidates it. */
export function readForeignPaste(dt: DataTransfer): ForeignPaste | null {
  try {
    const custom = dt.getData('application/x-canva') || dt.getData('application/x-canva+json')
      || dt.getData('x/html')
    const html = dt.getData('text/html')
    if (custom) {
      if (custom.trimStart().startsWith('<')) return { format: 'html', input: custom, explicitCanva: true }
      return {
        format: 'capture',
        input: html && custom.length + html.length < MAX_FOREIGN_PASTE / 2
          ? JSON.stringify({ 'data-canva': custom, html }) : custom,
        explicitCanva: true,
      }
    }
    if (html) {
      return { format: 'html', input: html, explicitCanva: /data-canva|application\/x-canva|<!--\s*canva:/i.test(html) }
    }
    const plain = dt.getData('text/plain')
    if (/^\s*[\[{]/.test(plain) && /"(?:pages|slides|capture|html|x\/html|elements|layers)"\s*:/.test(plain.slice(0, 4096))) {
      return { format: 'capture', input: plain, explicitCanva: true }
    }
    return null
  } catch {
    return null
  }
}

/** Development calibration logs only the fingerprint of each representation. */
export function diagnosePaste(dt: DataTransfer) {
  if (process.env.NODE_ENV !== 'development' ||
      (process.env.NEXT_PUBLIC_CANVIX_PASTE_DIAGNOSTICS !== '1' &&
       new URLSearchParams(window.location.search).get('canvixPasteDiagnostics') !== '1')) return

  const maxBytes = 3 * 1024 * 1024
  const mimeType = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i
  async function fingerprint(mime: string, bytes: ArrayBuffer | Uint8Array<ArrayBuffer>) {
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    console.info({ mime, byteLength: bytes.byteLength, sha256 })
  }
  // DataTransfer is readable only during the paste event.
  for (const mime of dt.types.slice(0, 16)) {
    if (mime.length > 100 || !mimeType.test(mime)) continue
    const value = dt.getData(mime)
    if (value.length > maxBytes) continue
    const bytes = new TextEncoder().encode(value)
    if (bytes.byteLength <= maxBytes) void fingerprint(mime, bytes).catch(() => undefined)
  }
  for (const file of Array.from(dt.files).slice(0, 8)) {
    if (file.type.length <= 100 && mimeType.test(file.type) && file.size <= maxBytes) {
      void file.arrayBuffer().then((bytes) => fingerprint(file.type, bytes)).catch(() => undefined)
    }
  }
}

export async function convertForeignPaste(paste: ForeignPaste, designId: string) {
  if (paste.input.length > MAX_FOREIGN_PASTE || new TextEncoder().encode(paste.input).length > MAX_FOREIGN_PASTE) {
    throw new Error('Copy a smaller selection. Clipboard imports are limited to 512 KiB.')
  }
  const response = await fetch('/api/import/canva-paste', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ designId, format: paste.format, input: paste.input }),
    signal: AbortSignal.timeout(10_000),
  })
  const result = await response.json() as {
    app?: string
    v?: number
    pages?: PageData[]
    report?: { converted: number; unsupportedCount: number; unsupported: string[]; fontFallbacks: string[] }
    error?: string
  }
  if (!response.ok || result.app !== 'canvix' || result.v !== 1 || !result.pages || !result.report) {
    throw new Error(result.error || 'The clipboard content could not be imported.')
  }
  const { pages, report } = result
  // Keep small assets inline. Larger rasters use the existing local uploads
  // library so a single data URL cannot exceed the collaboration limit.
  for (const page of pages) {
    for (const [index, element] of page.elements.entries()) {
      if (element.type !== 'image' || !element.src.startsWith('data:') || element.src.length <= 80_000) continue
      try {
        const { uploadMediaFile, mediaSrc } = await import('@/lib/media/media-client')
        const bytes = await (await fetch(element.src)).blob()
        const upload = await uploadMediaFile(new File([bytes], 'Clipboard image', { type: bytes.type }))
        page.elements[index] = { ...element, src: mediaSrc(upload.id) }
      } catch {
        page.elements[index] = { ...element, type: 'frame', frameShape: 'rect', src: '', fill: '#E3E8ED' }
        report.unsupportedCount++
        report.unsupported.push('A large image could not be stored. Its frame was preserved.')
      }
    }
  }
  return { pages, report }
}

const KNOWN_TYPES: ReadonlySet<string> = new Set([
  'text', 'rect', 'ellipse', 'triangle', 'star', 'line', 'path', 'stroke',
  'image', 'sticker', 'group', 'table', 'frame', 'embed', 'audio', 'video', 'plugin', 'chart',
])

export const MAX_PASTE_ELEMENTS = 50
const MAX_STRING = 20_000
const MAX_ARRAY = 600
const MAX_DEPTH = 8
const MAX_FILED_KEYS = 80

interface Envelope {
  app: 'canvix'
  v: 1
  elements: unknown[]
}

/** The JSON envelope written to the OS clipboard. */
export function serializeEnvelope(elements: AnyElement[]): string {
  const env: Envelope = { app: 'canvix', v: 1, elements }
  return JSON.stringify(env)
}

/** deep-sanitize one pasted value; returns null when it must be dropped */
function sanitizeValue(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return null
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') return value.length > MAX_STRING ? null : value
  if (Array.isArray(value)) {
    if (value.length > MAX_ARRAY) return null
    const out: unknown[] = []
    for (const v of value as unknown[]) {
      const s = sanitizeValue(v, depth + 1)
      if (s !== null) out.push(s)
    }
    return out
  }
  if (typeof value === 'object') {
    const src = value as Record<string, unknown>
    const keys = Object.keys(src)
    if (keys.length > MAX_FILED_KEYS) return null
    const out: Record<string, unknown> = {}
    for (const k of keys) {
      // prototype-pollution & dunder keys never survive a paste
      if (k === '__proto__' || k === 'constructor' || k === 'prototype' || k.startsWith('_')) continue
      const s = sanitizeValue(src[k], depth + 1)
      if (s !== null) out[k] = s
    }
    return out
  }
  return null
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? (v as number) : fallback
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100))
}

/**
 * Validate + sanitize pasted elements. Only known types survive; ids
 * are NOT trusted (the store remaps them); geometry is clamped to a
 * sane canvas range; every nested value is capped. Returns at most
 * MAX_PASTE_ELEMENTS elements.
 */
export function sanitizePastedElements(raw: unknown): AnyElement[] {
  if (!Array.isArray(raw)) return []
  const out: AnyElement[] = []
  for (const item of raw.slice(0, MAX_PASTE_ELEMENTS)) {
    if (!item || typeof item !== 'object') continue
    const el = item as Record<string, unknown>
    if (typeof el.type !== 'string' || !KNOWN_TYPES.has(el.type)) continue
    const s = sanitizeValue(el, 0) as Record<string, unknown> | null
    if (!s || typeof s.type !== 'string') continue
    // geometry: finite, clamped to a generous canvas space
    s.x = clampNum(s.x, -50_000, 50_000, 60)
    s.y = clampNum(s.y, -50_000, 50_000, 60)
    s.width = clampNum(s.width, 1, 50_000, 300)
    s.height = clampNum(s.height, 1, 50_000, 200)
    if (typeof s.visible !== 'boolean') s.visible = true
    if (typeof s.locked !== 'boolean') s.locked = false
    const opacity = typeof s.opacity === 'number' ? s.opacity : 1
    s.opacity = Math.min(1, Math.max(0, opacity))
    // v0.14 (D4): image filter fields are whitelisted + clamped — a
    // pasted 'EVIL' preset id or a 1e9 intensity never enters the store
    if (s.type === 'image') {
      s.filter = isImageFilterId(s.filter) ? s.filter : 'none'
      s.filterIntensity = clampFilterIntensity(s.filterIntensity)
    }
    // v0.14 (D7): chart fields are whitelisted + capped — a pasted
    // 'EVIL' kind or a 60-series payload never enters the store
    if (s.type === 'chart') {
      const kind = isChartKind(s.kind) ? s.kind : 'bar'
      const scatter = kind === 'scatter'
      s.kind = kind
      s.labels = sanitizeChartLabels(s.labels)
      s.series = sanitizeChartSeries(s.series, scatter)
      s.barMode = s.barMode === 'stack' ? 'stack' : 'group'
      s.hole = clampChartHole(s.hole)
      s.smooth = s.smooth !== false
      s.showGrid = s.showGrid !== false
      s.showValues = s.showValues === true
      s.showLegend = s.showLegend !== false
    }
    // groups carry children through the same gauntlet
    if (s.type === 'group' && Array.isArray(s.children)) {
      s.children = sanitizePastedElements(s.children)
    }
    out.push(s as unknown as AnyElement)
  }
  return out
}

/** Parse a text payload as a Canvix envelope (custom MIME or fallback). */
export function parseEnvelope(text: string): AnyElement[] {
  try {
    const env = JSON.parse(text) as Partial<Envelope>
    if (!env || env.app !== 'canvix' || !Array.isArray(env.elements)) return []
    return sanitizePastedElements(env.elements)
  } catch {
    return []
  }
}

/**
 * Copy elements to the SYSTEM clipboard. Custom MIME when the browser
 * supports ClipboardItem (Chromium/WebKit); text/plain envelope always
 * (Firefox's writeText round-trips through the same parser). Returns
 * false when neither path works (e.g. no permissions) — the internal
 * clipboard still covers the same-tab case.
 */
export async function copySelectionToSystem(elements: AnyElement[]): Promise<boolean> {
  if (!elements.length || typeof navigator === 'undefined' || !navigator.clipboard) return false
  const envelope = serializeEnvelope(elements)
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          [CANVIX_MIME]: new Blob([envelope], { type: CANVIX_MIME }),
          'text/plain': new Blob([envelope], { type: 'text/plain' }),
        }),
      ])
      return true
    }
  } catch {
    // fall through to writeText
  }
  try {
    await navigator.clipboard.writeText(envelope)
    return true
  } catch {
    return false
  }
}

/** Read Canvix elements from a paste event's clipboardData (MIME, then text). */
export function readPastedElements(dt: DataTransfer): AnyElement[] {
  try {
    const custom = dt.getData(CANVIX_MIME)
    if (custom) {
      const els = parseEnvelope(custom)
      if (els.length) return els
    }
    const text = dt.getData('text/plain')
    if (text) {
      const els = parseEnvelope(text)
      if (els.length) return els
    }
  } catch {
    // clipboard read blocked — the internal fallback still applies
  }
  return []
}

/** A synchronously-captured clipboard image: the byte read is STARTED
 *  inside the event handler (the DataTransfer and its files are
 *  neutered the moment the handler returns — a File handed to an async
 *  continuation reads as empty), the File is rebuilt later. */
export interface ClipboardImageCapture {
  name: string
  type: string
  bytes: Promise<ArrayBuffer>
}

/** Capture the first image on a paste DataTransfer (OS screenshot etc.).
 *  MUST be called synchronously inside the paste handler. */
export function capturePastedImage(dt: DataTransfer): ClipboardImageCapture | null {
  try {
    for (const item of Array.from(dt.items ?? [])) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile()
        if (file) {
          return {
            name: file.name || 'image',
            type: file.type || 'image/png',
            // the read starts NOW — before the event handler returns
            bytes: file.arrayBuffer(),
          }
        }
      }
    }
  } catch {
    // non-file paste
  }
  return null
}

/** Rebuild a real File from a capture (safe to await anywhere). */
export async function fileFromClipboard(capture: ClipboardImageCapture): Promise<File> {
  return new File([await capture.bytes], capture.name, { type: capture.type })
}
