import { afterEach, expect, it, vi } from 'vitest'

const putQueue = vi.hoisted(() => vi.fn(async (_id: string, _queue: unknown[]) => true))
vi.mock('./offline-store', () => ({
  getQueue: vi.fn(async () => []),
  putQueue,
}))

import { CollabSession } from './client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('keeps a large queue and retries the same batch after a 503', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('EventSource', class { close() {} })
  const batches: string[][] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (!url.endsWith('/events')) return new Response(null, { status: 200 })
    batches.push(JSON.parse(String(init.body)).events.map((event: { eventId: string }) => event.eventId))
    if (batches.length === 1) return new Response(null, { status: 503 })
    return Response.json({ ok: true, accepted: batches.at(-1)?.length, rejected: [] })
  }))

  const session = new CollabSession('design', 'participant', 'Editor', '#000000')
  const onDepth = vi.fn()
  session.onQueueDepth = onDepth
  session.start()
  await vi.advanceTimersByTimeAsync(0)
  for (let index = 0; index < 501; index++) {
    session.emit({ kind: 'design:rename', name: String(index) }, `event-${index}`)
  }
  await vi.advanceTimersByTimeAsync(600)
  expect(batches).toHaveLength(1)
  expect(putQueue.mock.lastCall?.[1]).toHaveLength(501)
  expect(onDepth).toHaveBeenLastCalledWith(501)

  await vi.advanceTimersByTimeAsync(1_400)
  expect(batches[1]).toEqual(batches[0])
  expect(onDepth).toHaveBeenLastCalledWith(481)
  session.dispose()
})
