import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from './route'

const { design, media, session, invoke } = vi.hoisted(() => ({
  design: vi.fn(), media: vi.fn(), session: vi.fn(), invoke: vi.fn(),
}))
vi.mock('@/lib/db', () => ({
  db: { design: { findUnique: design }, media: { findMany: media } },
}))
vi.mock('@/lib/auth/session', () => ({ getSessionUser: session }))
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: () => ({ ok: true }),
  rateLimitResponse: () => new Response(null, { status: 429 }),
}))
vi.mock('node:child_process', () => ({ execFile: invoke }))

function request(body: BodyInit = JSON.stringify({ designId: 'test-1', format: 'html', input: '<p>Example</p>' }),
                 headers: Record<string, string> = {}) {
  return new NextRequest('https://canvix.test/api/import/canva-paste', {
    method: 'POST', headers: { host: 'canvix.test', origin: 'https://canvix.test', ...headers }, body,
  })
}

function converterImages(...sources: string[]) {
  const elements = sources.map((src) => ({ type: 'image', src }))
  const output = {
    app: 'canvix', v: 1, elements,
    pages: [{ elements: [] }, { elements }], report: { unsupportedCount: 0, unsupported: [] },
  }
  invoke.mockImplementation((_file, _args, _options, callback) => {
    queueMicrotask(() => callback(null, JSON.stringify({ output })))
    return { stdin: { on: vi.fn(), end: vi.fn() } }
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  design.mockResolvedValue({ ownerId: null })
  session.mockResolvedValue(null)
  media.mockResolvedValue([])
  converterImages()
})

describe('Canva paste route', () => {
  it('requires editing access before invoking the helper', async () => {
    design.mockResolvedValue({ ownerId: 'owner' })
    expect((await POST(request())).status).toBe(403)
    session.mockResolvedValue({ id: 'other' })
    expect((await POST(request())).status).toBe(403)
    expect(invoke).not.toHaveBeenCalled()
    session.mockResolvedValue({ id: 'owner' })
    expect((await POST(request())).status).toBe(200)
    expect(invoke.mock.calls[0][2]).toMatchObject({
      shell: false, timeout: 5000, maxBuffer: 3 * 1024 * 1024, killSignal: 'SIGKILL',
    })
  })

  it('scopes finalized media by owner and turns unsafe sources into frames', async () => {
    session.mockResolvedValue({ id: 'owner' })
    converterImages('/api/media/owned-1', '/api/media/foreign', '/api/media/owned-1?token=secret',
      '/api/media/owned-1\n', 'https://cdn.example.test/photo?signature=secret', 'data:image/png;base64,AAAA')
    media.mockResolvedValue([{ id: 'owned-1' }])
    const res = await POST(request())
    const result = await res.json()
    expect(res.status).toBe(200)
    expect(media).toHaveBeenCalledWith({
      where: { ownerId: 'owner', id: { in: ['owned-1', 'foreign'] }, finalizedAt: { not: null } },
      select: { id: true },
    })
    expect(result.elements).toEqual([])
    expect(result.pages[1].elements.map((el: { src: string }) => el.src))
      .toEqual(['/api/media/owned-1', '', '', '', '', 'data:image/png;base64,AAAA'])
    expect(result.report.unsupportedCount).toBe(4)
    expect(JSON.stringify(result)).not.toContain('secret')
  })

  it('does not bind anonymous media without its browser token', async () => {
    converterImages('/api/media/owned-1')
    expect((await POST(request())).status).toBe(200)
    expect(media).not.toHaveBeenCalled()
    expect((await POST(request(undefined, { cookie: 'canvix_anon=test-token' }))).status).toBe(200)
    expect(media.mock.calls[0][0].where).toMatchObject({
      ownerId: null, anonKey: expect.stringMatching(/^[a-f0-9]{64}$/),
    })
  })

  it('rejects cross-site requests and stream overflow before parsing or invoking', async () => {
    expect((await POST(request(undefined, { origin: 'https://other.test' }))).status).toBe(403)
    let cancelled = false
    const stream = new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(3 * 1024 * 1024 + 1)) },
      cancel() { cancelled = true },
    })
    expect((await POST(request(stream))).status).toBe(413)
    expect(cancelled).toBe(true)
    expect(invoke).not.toHaveBeenCalled()
  })
})
