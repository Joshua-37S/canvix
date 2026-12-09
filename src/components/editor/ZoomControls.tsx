'use client'

import { useState } from 'react'
import { ZoomIn, ZoomOut, Maximize, Check, ChevronsUpDown, Scan, Grid3x3, Magnet } from 'lucide-react'
import { useEditorStore } from '@/store/editor-store'
import { canvasBridge } from './canvas/canvas-bridge'
import { cn } from '@/lib/utils'

const PRESETS = [300, 200, 125, 100, 75, 50, 25, 10]

/** Canva-style inline zoom slider + percentage dropdown + fit + canvas grid toggle. */
export function ZoomControls() {
  const zoom = useEditorStore((s) => s.zoom)
  const zoomIn = useEditorStore((s) => s.zoomIn)
  const zoomOut = useEditorStore((s) => s.zoomOut)
  const setZoom = useEditorStore((s) => s.setZoom)
  const fitToScreen = useEditorStore((s) => s.fitToScreen)
  const showGrid = useEditorStore((s) => s.showGrid)
  const setShowGrid = useEditorStore((s) => s.setShowGrid)
  const snapToGrid = useEditorStore((s) => s.snapToGrid)
  const setSnapToGrid = useEditorStore((s) => s.setSnapToGrid)
  const gridSize = useEditorStore((s) => s.gridSize)
  const setGridSize = useEditorStore((s) => s.setGridSize)

  const [open, setOpen] = useState(false)
  const percent = Math.round(zoom * 100)
  const sliderVal = Math.min(300, Math.max(10, percent))
  const isFit = Math.abs(zoom - 1) < 0.001 || percent === 100

  const applyPreset = (p: number) => {
    setZoom(p / 100)
    setOpen(false)
  }

  const doFill = () => {
    const vp = useEditorStore.getState().viewport
    const { height } = useEditorStore.getState()
    if (vp.height > 50) {
      setZoom(Math.max(0.05, (vp.height - 60) / height))
    } else {
      setZoom(1)
    }
    setOpen(false)
  }

  const sliderProgress = ((sliderVal - 10) / (300 - 10)) * 100

  return (
    <div className="relative flex items-center gap-1 shrink-0">
      {/* Zoom slider (desktop) */}
      <div className="hidden sm:flex items-center gap-1.5 mr-0.5">
        <button
          className="h-7 w-7 rounded-lg flex items-center justify-center text-white/60 hover:bg-white/10 hover:text-white transition-colors"
          onClick={zoomOut}
          aria-label="Zoom out"
          title="Zoom out (-)"
        >
          <ZoomOut size={14} />
        </button>
        <input
          type="range"
          min={10}
          max={300}
          step={1}
          value={sliderVal}
          onChange={(e) => setZoom(Number(e.target.value) / 100)}
          className="cv-slider w-24 lg:w-28"
          style={{
            background: `linear-gradient(to right, #7630D7 0%, #02C0CC ${sliderProgress}%, rgba(255,255,255,0.14) ${sliderProgress}%)`,
          }}
          aria-label="Zoom slider"
          data-testid="zoom-slider"
        />
        <button
          className="h-7 w-7 rounded-lg flex items-center justify-center text-white/60 hover:bg-white/10 hover:text-white transition-colors"
          onClick={zoomIn}
          aria-label="Zoom in"
          title="Zoom in (+)"
        >
          <ZoomIn size={14} />
        </button>
      </div>

      {/* Percentage dropdown */}
      <button
        className="h-7 min-w-[54px] px-2 rounded-lg text-[12px] font-semibold tabular-nums text-white/85 hover:bg-white/10 flex items-center justify-center gap-0.5 transition-colors"
        onClick={() => setOpen(!open)}
        aria-label="Zoom options"
        aria-expanded={open}
        aria-haspopup="listbox"
        title="Zoom presets"
      >
        {percent}% <ChevronsUpDown size={10} className="opacity-50" />
      </button>

      {/* Fit to screen */}
      <button
        className="h-7 w-7 rounded-lg flex items-center justify-center text-white/65 hover:bg-white/10 hover:text-white transition-colors"
        onClick={() => {
          if (canvasBridge.fitToScreen) canvasBridge.fitToScreen()
          else fitToScreen()
        }}
        aria-label="Fit to screen"
        title="Fit to screen"
      >
        <Maximize size={14} />
      </button>

      <span className="h-4 w-px bg-white/10 mx-0.5" aria-hidden="true" />

      {/* Canvas grid overlay toggle */}
      <button
        className={cn(
          'h-7 w-7 rounded-lg flex items-center justify-center hover:bg-white/10 hover:text-white transition-colors',
          showGrid ? 'text-[#02C0CC] bg-white/10' : 'text-white/60',
        )}
        onClick={() => setShowGrid(!showGrid)}
        aria-label="Toggle grid"
        aria-pressed={showGrid}
        title="Canvas grid overlay"
        data-testid="grid-toggle"
      >
        <Grid3x3 size={14} />
      </button>

      {showGrid && (
        <>
          <button
            className={cn(
              'h-7 w-7 rounded-lg flex items-center justify-center hover:bg-white/10 hover:text-white transition-colors',
              snapToGrid ? 'text-[#02C0CC] bg-white/10' : 'text-white/60',
            )}
            onClick={() => setSnapToGrid(!snapToGrid)}
            aria-label="Snap to grid"
            aria-pressed={snapToGrid}
            title="Snap to grid"
            data-testid="snap-toggle"
          >
            <Magnet size={13} />
          </button>
          <select
            value={gridSize}
            onChange={(e) => setGridSize(Number(e.target.value))}
            className="h-7 rounded-lg bg-black/30 border border-white/10 text-[11px] text-white/80 px-1.5 focus:outline-none focus:border-[#02C0CC]"
            aria-label="Grid size"
            title="Grid size"
            data-testid="grid-size"
          >
            {[10, 20, 40, 80, 120].map((g) => (
              <option key={g} value={g}>
                {g}px
              </option>
            ))}
          </select>
        </>
      )}

      {open && (
        <>
          <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)} onContextMenu={(e) => { e.preventDefault(); setOpen(false) }} />
          <div
            className="cv-menu !min-w-[128px] !max-w-[128px] !p-1.5"
            role="listbox"
            aria-label="Zoom level"
            style={{ right: 12, bottom: 48, left: 'auto', top: 'auto' }}
          >
            {PRESETS.map((p) => (
              <button
                key={p}
                role="option"
                aria-selected={percent === p}
                className={cn('cv-menu-item !h-8 !justify-between', percent === p && 'bg-white/[0.08]')}
                onClick={() => applyPreset(p)}
              >
                {p}%
                {percent === p && <Check size={12} className="text-[#02C0CC]" />}
              </button>
            ))}
            <div className="cv-menu-sep" />
            <button
              role="option"
              aria-selected={isFit}
              className="cv-menu-item !h-8 !justify-between"
              onClick={() => {
                if (canvasBridge.fitToScreen) canvasBridge.fitToScreen()
                else fitToScreen()
                setOpen(false)
              }}
            >
              <span className="flex items-center gap-1.5"><Scan size={12} /> Fit</span>
              {isFit && <Check size={12} className="text-[#02C0CC]" />}
            </button>
            <button role="option" aria-selected={false} className="cv-menu-item !h-8" onClick={doFill}>
              Fill
            </button>
          </div>
        </>
      )}
    </div>
  )
}
