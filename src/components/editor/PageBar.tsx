'use client'

import { useState } from 'react'
import {
  Plus,
  Copy,
  Trash2,
  NotebookPen,
  Scaling,
  Check,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  X,
} from 'lucide-react'
import { useEditorStore } from '@/store/editor-store'
import { DesignPreview } from '@/components/design-preview'
import { pageSize, PRESET_SIZES } from '@/lib/editor-utils'
import { cn } from '@/lib/utils'
import { NotesAIGenerator } from './NotesAIGenerator'
import { ZoomControls } from './ZoomControls'

const THUMB_H = 48

export function PageBar() {
  const pages = useEditorStore((s) => s.pages)
  const currentPage = useEditorStore((s) => s.currentPage)
  const setCurrentPage = useEditorStore((s) => s.setCurrentPage)
  const addPage = useEditorStore((s) => s.addPage)
  const duplicatePage = useEditorStore((s) => s.duplicatePage)
  const deletePage = useEditorStore((s) => s.deletePage)
  const reorderPage = useEditorStore((s) => s.reorderPage)
  const resizePage = useEditorStore((s) => s.resizePage)
  const setPageNotes = useEditorStore((s) => s.setPageNotes)
  const width = useEditorStore((s) => s.width)
  const height = useEditorStore((s) => s.height)

  const [stripExpanded, setStripExpanded] = useState(true)
  const [notesOpen, setNotesOpen] = useState(false)
  const [gridViewOpen, setGridViewOpen] = useState(false)
  const [resizeOpen, setResizeOpen] = useState(false)
  const [sizeDraft, setSizeDraft] = useState<{ w: string; h: string } | null>(null)
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null)

  const page = pages[currentPage]
  const current = pageSize(page, width, height)

  const openResize = () => {
    setSizeDraft({ w: String(current.width), h: String(current.height) })
    setResizeOpen(true)
    setNotesOpen(false)
  }

  const applyResize = () => {
    if (!sizeDraft || !page) return
    const w = Math.round(Number(sizeDraft.w))
    const h = Math.round(Number(sizeDraft.h))
    if (Number.isFinite(w) && Number.isFinite(h) && w >= 32 && h >= 32 && w <= 8000 && h <= 8000) {
      resizePage(page.id, w, h)
    }
    setResizeOpen(false)
  }

  const resetPageSize = () => {
    if (!page) return
    resizePage(page.id, width, height)
    setResizeOpen(false)
  }

  const handleDropOn = (targetIdx: number) => {
    if (dragIdx !== null && dragIdx !== targetIdx) {
      reorderPage(dragIdx, targetIdx)
    }
    setDragIdx(null)
    setDragOverIdx(null)
  }

  return (
    <>
      {/* ── Full-workspace Grid View overlay ── */}
      {gridViewOpen && (
        <div
          className="absolute inset-0 z-40 bg-[#101117]/95 backdrop-blur-md flex flex-col"
          role="dialog"
          aria-label="Page grid view"
          data-testid="grid-view-overlay"
        >
          <div className="h-12 px-5 border-b border-white/[0.08] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <LayoutGrid size={16} className="text-[#02C0CC]" />
              <span className="text-sm font-bold text-white">Grid view</span>
              <span className="text-xs text-white/45 tabular-nums">{pages.length} page{pages.length === 1 ? '' : 's'}</span>
              <span className="hidden sm:inline text-[11px] text-white/35 ml-2">Drag slides to reorder or click one to edit</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={addPage}
                className="btn-cv h-8 px-3 text-xs flex items-center gap-1.5 rounded-lg"
              >
                <Plus size={14} /> Add page
              </button>
              <button
                onClick={() => setGridViewOpen(false)}
                className="h-8 px-3 rounded-lg border border-white/15 text-xs font-semibold text-white/80 hover:bg-white/10 hover:text-white flex items-center gap-1"
                aria-label="Close grid view"
              >
                <X size={14} /> Close
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto cv-scroll p-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5 max-w-6xl mx-auto">
              {pages.map((p, i) => {
                const ps = pageSize(p, width, height)
                const isActive = i === currentPage
                return (
                  <div
                    key={p.id}
                    draggable
                    onDragStart={() => setDragIdx(i)}
                    onDragOver={(e) => { e.preventDefault(); setDragOverIdx(i) }}
                    onDragLeave={() => setDragOverIdx(null)}
                    onDrop={() => handleDropOn(i)}
                    onDragEnd={() => { setDragIdx(null); setDragOverIdx(null) }}
                    className={cn(
                      'group rounded-xl border bg-[#161820] p-2.5 transition-all cursor-grab active:cursor-grabbing',
                      isActive ? 'border-[#02C0CC] ring-2 ring-[#02C0CC]/30' : 'border-white/10 hover:border-white/30',
                      dragOverIdx === i && dragIdx !== i && 'ring-2 ring-[#7630D7] border-[#7630D7]',
                    )}
                  >
                    <button
                      onClick={() => {
                        setCurrentPage(i)
                        setGridViewOpen(false)
                      }}
                      className="block w-full aspect-[16/10] rounded-lg overflow-hidden bg-[#0D0E13] flex items-center justify-center p-1.5"
                      aria-label={`Open page ${i + 1}`}
                    >
                      <div
                        className="max-w-full max-h-full rounded-[4px] overflow-hidden shadow-md bg-white"
                        style={{
                          aspectRatio: `${ps.width} / ${ps.height}`,
                          height: ps.width / ps.height >= 1.55 ? 'auto' : '100%',
                          width: ps.width / ps.height >= 1.55 ? '100%' : 'auto',
                        }}
                      >
                        <DesignPreview page={p} width={ps.width} height={ps.height} />
                      </div>
                    </button>
                    <div className="mt-2 flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-white/80 flex items-center gap-1.5">
                        <span className={cn('h-5 min-w-5 px-1 rounded-md text-[10px] font-bold flex items-center justify-center', isActive ? 'bg-[#02C0CC] text-[#0B0C10]' : 'bg-white/10 text-white/75')}>
                          {i + 1}
                        </span>
                        {p.notes ? <NotebookPen size={11} className="text-[#02C0CC]" /> : null}
                      </span>
                      <div className="flex items-center gap-0.5">
                        {i > 0 && (
                          <button
                            onClick={() => reorderPage(i, i - 1)}
                            className="h-6 w-6 rounded-md text-white/50 hover:bg-white/10 hover:text-white flex items-center justify-center"
                            title="Move earlier"
                            aria-label={`Move page ${i + 1} earlier`}
                          >
                            <ChevronLeft size={13} />
                          </button>
                        )}
                        {i < pages.length - 1 && (
                          <button
                            onClick={() => reorderPage(i, i + 1)}
                            className="h-6 w-6 rounded-md text-white/50 hover:bg-white/10 hover:text-white flex items-center justify-center"
                            title="Move later"
                            aria-label={`Move page ${i + 1} later`}
                          >
                            <ChevronRight size={13} />
                          </button>
                        )}
                        <button
                          onClick={() => duplicatePage(i)}
                          className="h-6 w-6 rounded-md text-white/50 hover:bg-white/10 hover:text-white flex items-center justify-center"
                          title="Duplicate page"
                          aria-label={`Duplicate page ${i + 1}`}
                        >
                          <Copy size={12} />
                        </button>
                        {pages.length > 1 && (
                          <button
                            onClick={() => deletePage(i)}
                            className="h-6 w-6 rounded-md text-white/50 hover:bg-red-500/20 hover:text-red-400 flex items-center justify-center"
                            title="Delete page"
                            aria-label={`Delete page ${i + 1}`}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}

              {/* Add page card */}
              <button
                onClick={addPage}
                className="rounded-xl border-2 border-dashed border-white/15 hover:border-[#02C0CC]/70 hover:bg-[#02C0CC]/5 min-h-[150px] flex flex-col items-center justify-center gap-2 text-white/50 hover:text-white transition-all"
              >
                <span className="h-9 w-9 rounded-full bg-white/[0.06] flex items-center justify-center">
                  <Plus size={18} />
                </span>
                <span className="text-xs font-semibold">Add page</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Docked Bottom Chrome (Notes drawer + Page filmstrip + Utility bar) ── */}
      <div className="shrink-0 bg-[#16171E] border-t border-white/[0.07] z-30 flex flex-col">
        {/* Collapsible Speaker Notes drawer */}
        {notesOpen && page && (
          <div className="border-b border-white/[0.07] bg-[#191B23] px-4 py-2.5" data-testid="notes-popover">
            <div className="max-w-3xl mx-auto flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <NotebookPen size={13} className="text-[#02C0CC]" />
                  <span className="text-[11.5px] font-semibold text-white/80">
                    Speaker notes · Page {currentPage + 1}
                  </span>
                  <span className="hidden sm:inline text-[11px] text-white/35">Shown in Presenter view only</span>
                </div>
                <div className="flex items-center gap-2">
                  <NotesAIGenerator />
                  <button
                    onClick={() => setNotesOpen(false)}
                    className="h-6 w-6 rounded-md text-white/45 hover:text-white hover:bg-white/10 flex items-center justify-center"
                    aria-label="Close speaker notes"
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
              <textarea
                value={page.notes ?? ''}
                onChange={(e) => setPageNotes(page.id, e.target.value)}
                placeholder="Write talking points for this slide…"
                data-testid="notes-textarea"
                rows={2}
                className="w-full resize-none rounded-lg bg-[#101218] border border-white/10 px-3 py-2 text-[12.5px] text-white/90 placeholder:text-white/30 focus:outline-none focus:border-[#02C0CC]"
              />
            </div>
          </div>
        )}

        {/* Collapsible Visual Page Thumbnail Strip */}
        {stripExpanded && (
          <div className="px-3 py-2 border-b border-white/[0.06] flex items-center gap-2 overflow-x-auto cv-scroll bg-[#13141A]">
            <div className="flex items-center gap-2">
              {pages.map((p, i) => {
                const ps = pageSize(p, width, height)
                const thumbW = Math.min(110, Math.max(34, Math.round(THUMB_H * (ps.width / ps.height))))
                const isActive = i === currentPage
                return (
                  <div
                    key={p.id}
                    draggable
                    onDragStart={() => setDragIdx(i)}
                    onDragOver={(e) => { e.preventDefault(); setDragOverIdx(i) }}
                    onDragLeave={() => setDragOverIdx(null)}
                    onDrop={() => handleDropOn(i)}
                    onDragEnd={() => { setDragIdx(null); setDragOverIdx(null) }}
                    className={cn(
                      'group relative shrink-0 rounded-lg transition-all',
                      dragOverIdx === i && dragIdx !== i && 'ring-2 ring-[#7630D7] ring-offset-2 ring-offset-[#13141A]',
                    )}
                  >
                    <button
                      onClick={() => setCurrentPage(i)}
                      className={cn(
                        'block rounded-md overflow-hidden border-2 transition-all bg-white shadow-sm',
                        isActive ? 'border-[#02C0CC] shadow-[#02C0CC]/25' : 'border-white/15 hover:border-white/45',
                      )}
                      style={{ height: THUMB_H, width: thumbW }}
                      aria-label={`Go to page ${i + 1}`}
                    >
                      <div className="w-full h-full">
                        <DesignPreview page={p} width={ps.width} height={ps.height} />
                      </div>
                    </button>

                    {/* Page number badge */}
                    <span
                      className={cn(
                        'absolute -top-1.5 -left-1.5 h-4 min-w-4 px-1 rounded-full text-[9px] font-bold flex items-center justify-center shadow pointer-events-none',
                        isActive ? 'bg-[#02C0CC] text-[#0B0C10]' : 'bg-[#262834] text-white/85 border border-white/15',
                      )}
                    >
                      {i + 1}
                    </span>

                    {/* Notes indicator */}
                    {p.notes ? (
                      <span
                        className="absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded-full bg-[#7630D7] text-white flex items-center justify-center shadow pointer-events-none"
                        title="Has speaker notes"
                      >
                        <NotebookPen size={8} />
                      </span>
                    ) : null}

                    {/* Hover quick actions: reorder left/right, duplicate, delete */}
                    <div className="absolute inset-x-0.5 bottom-0.5 hidden group-hover:flex items-center justify-center gap-0.5 bg-black/75 backdrop-blur-xs rounded px-0.5 py-0.5">
                      {i > 0 && (
                        <button
                          className="h-4 w-4 rounded text-white/85 hover:bg-white/20 flex items-center justify-center"
                          onClick={(e) => { e.stopPropagation(); reorderPage(i, i - 1) }}
                          title="Move page left"
                          aria-label={`Move page ${i + 1} left`}
                        >
                          <ChevronLeft size={10} />
                        </button>
                      )}
                      {i < pages.length - 1 && (
                        <button
                          className="h-4 w-4 rounded text-white/85 hover:bg-white/20 flex items-center justify-center"
                          onClick={(e) => { e.stopPropagation(); reorderPage(i, i + 1) }}
                          title="Move page right"
                          aria-label={`Move page ${i + 1} right`}
                        >
                          <ChevronRight size={10} />
                        </button>
                      )}
                      <button
                        className="h-4 w-4 rounded text-white/85 hover:bg-white/20 flex items-center justify-center"
                        onClick={(e) => { e.stopPropagation(); duplicatePage(i) }}
                        title="Duplicate page"
                        aria-label="Duplicate page"
                      >
                        <Copy size={9} />
                      </button>
                      {pages.length > 1 && (
                        <button
                          className="h-4 w-4 rounded text-white/85 hover:bg-red-600 flex items-center justify-center"
                          onClick={(e) => { e.stopPropagation(); deletePage(i) }}
                          title="Delete page"
                          aria-label="Delete page"
                        >
                          <Trash2 size={9} />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}

              {/* + Add page button */}
              <button
                onClick={addPage}
                className="h-[48px] px-3 rounded-lg border border-dashed border-white/20 text-white/65 hover:border-[#02C0CC] hover:text-white hover:bg-[#02C0CC]/10 flex items-center justify-center gap-1.5 shrink-0 transition-colors text-xs font-semibold"
                title="Add page"
                aria-label="Add page"
              >
                <Plus size={15} />
                <span className="hidden sm:inline">Add page</span>
              </button>
            </div>
          </div>
        )}

        {/* Bottom Utility Row (40px): Notes | Pages toggle | Page size --- Zoom slider | Grid view */}
        <div className="h-10 px-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {/* Speaker Notes toggle */}
            <button
              onClick={() => { setNotesOpen((v) => !v); setResizeOpen(false) }}
              className={cn(
                'h-7 px-2.5 rounded-lg text-[12px] font-medium flex items-center gap-1.5 transition-colors shrink-0',
                notesOpen
                  ? 'bg-[#7630D7]/25 text-white border border-[#7630D7]/50'
                  : 'text-white/70 hover:text-white hover:bg-white/10 border border-transparent',
              )}
              title="Toggle speaker notes"
              aria-label="Speaker notes"
              aria-expanded={notesOpen}
            >
              <NotebookPen size={13} className={cn(page?.notes && 'text-[#02C0CC]')} />
              <span>Notes</span>
              {page?.notes ? <span className="h-1.5 w-1.5 rounded-full bg-[#02C0CC]" /> : null}
            </button>

            {/* Collapse / Expand page filmstrip */}
            <button
              onClick={() => setStripExpanded((v) => !v)}
              className="h-7 px-2 rounded-lg text-[12px] font-medium text-white/65 hover:text-white hover:bg-white/10 flex items-center gap-1 transition-colors shrink-0 tabular-nums"
              title={stripExpanded ? 'Hide page strip' : 'Show page strip'}
              aria-label={stripExpanded ? 'Hide page strip' : 'Show page strip'}
            >
              {stripExpanded ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
              <span>Pages {currentPage + 1}/{pages.length}</span>
            </button>

            {/* Per-page size button & popover */}
            <div className="relative shrink-0 hidden sm:block">
              <button
                onClick={() => (resizeOpen ? setResizeOpen(false) : openResize())}
                className={cn(
                  'h-7 px-2 rounded-lg text-[11.5px] flex items-center gap-1 transition-colors tabular-nums',
                  resizeOpen
                    ? 'bg-white/12 text-[#02C0CC]'
                    : 'text-white/55 hover:text-white hover:bg-white/10',
                )}
                title="Resize this page"
                aria-label="Resize this page"
                aria-expanded={resizeOpen}
                data-testid="page-size-button"
              >
                <Scaling size={12} />
                <span>{current.width}×{current.height}</span>
                {page?.width && page?.height ? <span className="w-1.5 h-1.5 rounded-full bg-[#FFB84C]" title="Custom page size" /> : null}
              </button>

              {resizeOpen && sizeDraft && page && (
                <div className="absolute bottom-10 left-0 w-72 rounded-xl bg-[#181A22] border border-white/12 shadow-2xl p-3 z-50" data-testid="page-size-popover">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-white/50 mb-2">
                    Page {currentPage + 1} size
                  </div>
                  <div className="flex items-center gap-2 mb-2">
                    <label className="flex items-center gap-1.5 flex-1">
                      <span className="text-xs text-white/50">W</span>
                      <input
                        inputMode="numeric"
                        value={sizeDraft.w}
                        onChange={(e) => setSizeDraft({ ...sizeDraft, w: e.target.value.replace(/[^0-9]/g, '') })}
                        className="w-full h-8 rounded-lg bg-black/30 border border-white/10 px-2 text-[13px] text-white focus:outline-none focus:border-[#02C0CC]"
                        data-testid="page-size-w"
                      />
                    </label>
                    <span className="text-white/30">×</span>
                    <label className="flex items-center gap-1.5 flex-1">
                      <span className="text-xs text-white/50">H</span>
                      <input
                        inputMode="numeric"
                        value={sizeDraft.h}
                        onChange={(e) => setSizeDraft({ ...sizeDraft, h: e.target.value.replace(/[^0-9]/g, '') })}
                        className="w-full h-8 rounded-lg bg-black/30 border border-white/10 px-2 text-[13px] text-white focus:outline-none focus:border-[#02C0CC]"
                        data-testid="page-size-h"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 mb-2">
                    {PRESET_SIZES.slice(0, 6).map((p) => (
                      <button
                        key={p.name}
                        onClick={() => setSizeDraft({ w: String(p.width), h: String(p.height) })}
                        className={cn(
                          'h-7 rounded-lg text-[10.5px] leading-tight border transition-colors',
                          sizeDraft.w === String(p.width) && sizeDraft.h === String(p.height)
                            ? 'border-[#02C0CC] text-[#02C0CC] bg-[#02C0CC]/10'
                            : 'border-white/10 text-white/60 hover:border-white/30',
                        )}
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={applyResize}
                      className="flex-1 h-8 rounded-lg bg-[#02C0CC] text-[#0B0C10] text-xs font-semibold flex items-center justify-center gap-1 hover:bg-[#02C0CC]/85"
                      data-testid="page-size-apply"
                    >
                      <Check size={13} /> Apply
                    </button>
                    {page.width || page.height ? (
                      <button
                        onClick={resetPageSize}
                        className="h-8 px-2.5 rounded-lg border border-white/15 text-white/60 text-xs flex items-center gap-1 hover:border-white/35"
                        title="Back to the design size"
                      >
                        <RotateCcw size={12} /> Reset
                      </button>
                    ) : null}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right: Zoom slider + Canvas grid + Grid View toggle */}
          <div className="flex items-center gap-1.5 shrink-0">
            <ZoomControls />
            <span className="h-4 w-px bg-white/10 mx-0.5" aria-hidden="true" />
            <button
              onClick={() => setGridViewOpen((v) => !v)}
              className={cn(
                'h-7 px-2.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 transition-colors shrink-0',
                gridViewOpen
                  ? 'bg-[#7630D7] text-white'
                  : 'text-white/75 hover:text-white hover:bg-white/10',
              )}
              aria-label="Grid view"
              aria-pressed={gridViewOpen}
              title="Grid view (all pages)"
              data-testid="grid-view-button"
            >
              <LayoutGrid size={14} />
              <span className="hidden md:inline">Grid view</span>
              <span className="text-[11px] tabular-nums bg-white/10 rounded px-1 py-0.5 leading-none">{pages.length}</span>
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
