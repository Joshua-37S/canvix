import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { resolveDesignAccess, NOT_YOUR_DESIGN } from '@/lib/auth/design-guard'
import { isSameOrigin, CSRF_REJECTED } from '@/lib/auth/csrf'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { mergePages } from '@/lib/collab/merge'
import type { PageData } from '@/lib/types'
import { withLogging } from '@/lib/observability'
import { getSessionUser } from '@/lib/auth/session'
import { anonHashFrom } from '@/lib/auth/anon'
import { recordActive } from '@/lib/admin/traffic'
import { getSettings } from '@/lib/admin/config'
import { getDesignProvenance, saveDesignProvenance, revalidateDesignProvenance } from '@/lib/design-provenance'

// Normalise incoming pages payload (accepts object or legacy JSON string)
// into JSON for the design document column.
function toPages(value: unknown): PageData[] | null {
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { return null }
  }
  if (!Array.isArray(value) || !value.every(
    (page) => page && typeof page.id === 'string' && Array.isArray(page.elements),
  )) return null
  return value as PageData[]
}

function asPages(value: unknown): PageData[] {
  return Array.isArray(value) ? (value as PageData[]) : []
}

// GET /api/designs/[id] — full design incl. pages.
// v0.9: open to anyone with the link (share/view), but carries a
// `readOnly` flag when the design belongs to another account so the
// editor can switch to view-only mode.
// v0.10: also returns `seq` (the design's current event-log cursor) so a
// freshly loaded editor does not replay pre-load events over a document
// that already contains them.
async function __canvix_get(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const access = await resolveDesignAccess(req, id)
    if (!access) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const design = access.design
    // v0.16 (A1): opening the editor counts as daily activity
    void recordActive((await getSessionUser(req))?.id ?? anonHashFrom(req))
    const maxEvent = await db.designEvent
      .aggregate({ where: { designId: id }, _max: { id: true } })
      .catch(() => null)
    // v0.32 (Unified Canvix AI): the stored brief contract (provenance)
    // rides the design load so the editor — and the chat agent through
    // it — knows the requirements an applied autonomous generation was
    // verified against. Null when the design has no AI provenance.
    // v0.32.1 (review P0): the ORIGINAL PROMPT is private — it ships
    // only to callers who may edit this design; link viewers get the
    // shareable contract (brief + verification state), never the
    // prompt that produced it.
    const aiProvenance = await getDesignProvenance(id, { includePrompt: access.canEdit }).catch(() => null)
    return NextResponse.json({
      ...design,
      pages: design.pages ?? [],
      readOnly: !access.canEdit,
      seq: maxEvent ? Number(maxEvent._max.id ?? 0) : 0,
      aiProvenance,
    })
  } catch (error) {
    console.error('GET /api/designs/[id] failed', error)
    return NextResponse.json({ error: 'Failed to get design' }, { status: 500 })
  }
}

// PUT /api/designs/[id] — save design (name / pages / width / height /
// thumbnail). v0.31.2 (issue #123): width/height ride the same save the
// editor always sent, so Magic Resize in place persists the new canvas
// size together with the relaid pages.
// v0.9: ownerless designs stay link-editable; owned designs only save
// for their owner (403 otherwise). v0.9.1: same-origin enforced (CSRF).
// v0.10 offline merge: the body may carry `baseUpdatedAt` — the server
// `updatedAt` the client's pages are based on. When it matches the stored
// row, this is a fast-path save (plain overwrite). When it does not (the
// tab was offline while others saved), the server MERGES element-wise by
// HLC stamps (`_m`) + tombstones instead of clobbering — the same pure
// rule every client applies, so all replicas converge.
async function __canvix_put(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return NextResponse.json(CSRF_REJECTED, { status: 403 })
  // v0.12.3 (H5): generous cap — autosave fires ≤ ~37/min after its
  // 1.6 s debounce; 300/min leaves multi-tab headroom, stops runaway loops
  const limit = checkRateLimit(req, 'designs:update')
  if (!limit.ok) return rateLimitResponse(limit)
  try {
    const { id } = await params
    const access = await resolveDesignAccess(req, id)
    if (!access) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (!access.canEdit) return NextResponse.json(NOT_YOUR_DESIGN, { status: 403 })

    // v0.16 (A1): anonymous saves are refused when the console disables
    // anonymous editing (the ownerless commons included). The session is
    // only resolved on the disabled path — the default path costs one
    // cached config read and nothing else.
    if (!(await getSettings()).anonymousEditing && !(await getSessionUser(req))) {
      return NextResponse.json(
        { error: 'Anonymous editing is disabled on this instance. Sign in to save changes.', code: 'ANON_DISABLED' },
        { status: 403 }
      )
    }

    const body = await req.json()
    const data: Prisma.DesignUpdateInput = {}
    if (typeof body.name === 'string' && body.name.trim()) data.name = body.name.trim().slice(0, 120)
    const submittedPages = body.pages === undefined ? undefined : toPages(body.pages)
    if (submittedPages === null) {
      return NextResponse.json({ error: 'Pages must be an array of design pages.' }, { status: 400 })
    }
    if (body.thumbnail !== undefined) data.thumbnail = typeof body.thumbnail === 'string' ? body.thumbnail : null

    // v0.31.2 (issue #123): Magic Resize in place changes the canvas
    // dimensions — persist them in the SAME design update as the relaid
    // pages. They used to live in memory only (the editor never sent
    // them), so the reopened canvas kept the old size while its elements
    // sat at the new coordinates. Finite positive numbers, rounded — the
    // same normalization the creation route applies. Last writer wins
    // for the dimensions on a divergent save: pages merge by HLC stamps,
    // the canvas size itself has no stamps to merge.
    const resizeW = Number(body.width)
    const resizeH = Number(body.height)
    if (body.width !== undefined && Number.isFinite(resizeW) && resizeW > 0) data.width = Math.round(resizeW)
    if (body.height !== undefined && Number.isFinite(resizeH) && resizeH > 0) data.height = Math.round(resizeH)

    // ── v0.10 divergence check ──────────────────────────────────
    const baseTime = typeof body.baseUpdatedAt === 'string' ? Date.parse(body.baseUpdatedAt) : NaN
    let current = access.design
    let mergedPages: PageData[] | null = null
    let design: typeof current | undefined
    for (let attempt = 0; attempt < 4; attempt++) {
      const currentTime = current.updatedAt.getTime()
      const diverged = Number.isFinite(baseTime) ? baseTime !== currentTime : attempt > 0
      mergedPages = submittedPages && diverged
        ? mergePages(asPages(current.pages), submittedPages)
        : null
      try {
        design = await db.design.update({
          where: { id, updatedAt: current.updatedAt, deletedAt: null, ownerId: current.ownerId },
          data: {
            ...data,
            ...(submittedPages && { pages: (mergedPages ?? submittedPages) as unknown as Prisma.InputJsonValue }),
            updatedAt: new Date(Math.max(Date.now(), currentTime + 1)),
          },
        })
        break
      } catch (error) {
        if ((error as { code?: string }).code !== 'P2025') throw error
        const latest = await resolveDesignAccess(req, id)
        if (!latest) return NextResponse.json({ error: 'Not found' }, { status: 404 })
        if (!latest.canEdit) return NextResponse.json(NOT_YOUR_DESIGN, { status: 403 })
        current = latest.design
      }
    }
    if (!design) {
      return NextResponse.json({ error: 'The design changed while saving. Retry the save.' }, { status: 409 })
    }

    // ── v0.32.1 (Unified Canvix AI, review P1): provenance persistence
    // rides the design save itself ─────────────────────────────────
    // The apply flow marks the store's pending contract; the FIRST
    // save that lands those pages persists it — normalized in
    // 'reject' mode (over-limit briefs are REFUSED with a reason,
    // never stored weakened) and verified SERVER-SIDE against the
    // final saved pages (post-merge). Every LATER save re-validates
    // the stored brief and keeps the verdict true to the document,
    // so `verified` is proof bound to the saved version, not a
    // client's claim.
    let provenanceExtra: Record<string, unknown> = {}
    try {
      const pending = (body as { aiProvenance?: { prompt?: unknown; outcome?: unknown; brief?: unknown } }).aiProvenance
      const finalPages = asPages(design.pages)
      if (pending && typeof pending === 'object' && (pending.brief !== undefined || pending.outcome !== undefined)) {
        const result = await saveDesignProvenance(
          id,
          {
            prompt: typeof pending.prompt === 'string' ? pending.prompt : '',
            outcome: typeof pending.outcome === 'string' ? pending.outcome : undefined,
            brief: pending.brief,
          },
          { pages: finalPages, width: design.width, height: design.height },
        )
        provenanceExtra =
          result.status === 'stored'
            ? { aiProvenance: result.payload }
            : { aiProvenanceRejected: result.reason }
      } else if (body.pages !== undefined) {
        // plain content save — keep the stored verdict honest
        const revalidated = await revalidateDesignProvenance(id, {
          pages: finalPages,
          width: design.width,
          height: design.height,
        })
        if (revalidated) provenanceExtra = { aiProvenanceVerified: revalidated.verified }
      }
    } catch (provErr) {
      // provenance persistence is best-effort ON TOP of a successful
      // design save — a provenance failure must never fail the save
      console.error('PUT /api/designs/[id] provenance hook failed', provErr)
    }

    return NextResponse.json({
      id: design.id,
      name: design.name,
      updatedAt: design.updatedAt,
      ...(mergedPages ? { merged: true, pages: mergedPages } : {}),
      ...provenanceExtra,
    })
  } catch (error) {
    console.error('PUT /api/designs/[id] failed', error)
    return NextResponse.json({ error: 'Failed to save design' }, { status: 500 })
  }
}

// DELETE /api/designs/[id] — move to Trash (soft delete).
// ?permanent=1 → delete permanently (also removes version snapshots).
// v0.9: ownerless designs stay link-editable; owned designs only delete
// for their owner (403 otherwise). v0.9.1: same-origin enforced (CSRF).
async function __canvix_delete(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return NextResponse.json(CSRF_REJECTED, { status: 403 })
  const limit = checkRateLimit(req, 'designs:delete')
  if (!limit.ok) return rateLimitResponse(limit)
  try {
    const { id } = await params
    const access = await resolveDesignAccess(req, id)
    if (!access) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (!access.canEdit) return NextResponse.json(NOT_YOUR_DESIGN, { status: 403 })

    if (req.nextUrl.searchParams.get('permanent') === '1') {
      await db.design.delete({ where: { id } })
      return NextResponse.json({ ok: true, permanent: true })
    }
    await db.design.update({ where: { id }, data: { deletedAt: new Date() } })
    return NextResponse.json({ ok: true, trashed: true })
  } catch (error) {
    console.error('DELETE /api/designs/[id] failed', error)
    return NextResponse.json({ error: 'Failed to delete design' }, { status: 500 })
  }
}

// v0.12.5 (H7): opt-in request logging wrapper — passthrough
// unless CANVIX_LOG=requests (see src/lib/observability.ts)
export const GET = withLogging('GET /api/designs/[id]', __canvix_get)
export const PUT = withLogging('PUT /api/designs/[id]', __canvix_put)
export const DELETE = withLogging('DELETE /api/designs/[id]', __canvix_delete)
