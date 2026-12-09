'use client'

import { useMemo } from 'react'
import {
  LayoutTemplate,
  Shapes,
  Type,
  Upload,
  Brush,
  FolderOpen,
  Image,
  BookMarked,
  Layers,
  LayoutGrid,
  Video,
} from 'lucide-react'
import { useEditorStore, type PanelId } from '@/store/editor-store'
import { cn } from '@/lib/utils'
import { useStockVideo } from '@/hooks/use-stock-video'
import { Tip } from './tooltip'

type RailItem = {
  id: Exclude<PanelId, null>
  label: string
  tip?: string
  icon: typeof LayoutTemplate
}

/** Primary Canva-style icon rail: Design/Templates, Elements, Text, Uploads, Draw, Projects. */
const PRIMARY_PANELS: RailItem[] = [
  { id: 'templates', label: 'Design', tip: 'Design & Templates', icon: LayoutTemplate },
  { id: 'elements', label: 'Elements', icon: Shapes },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'uploads', label: 'Uploads', icon: Upload },
  { id: 'tools', label: 'Draw', tip: 'Draw & Tools', icon: Brush },
  { id: 'projects', label: 'Projects', icon: FolderOpen },
]

/** Secondary creative tools neatly separated below a hairline divider. */
const SECONDARY_PANELS: RailItem[] = [
  { id: 'photos', label: 'Photos', icon: Image },
  { id: 'brand', label: 'Brand', icon: BookMarked },
  { id: 'layers', label: 'Layers', icon: Layers },
  { id: 'videos', label: 'Videos', icon: Video },
  { id: 'apps', label: 'Apps', icon: LayoutGrid },
]

export function LeftRail({ vertical = true }: { vertical?: boolean }) {
  const panel = useEditorStore((s) => s.panel)
  const setPanel = useEditorStore((s) => s.setPanel)
  const setCommentsOpen = useEditorStore((s) => s.setCommentsOpen)

  const stockVideo = useStockVideo()
  const secondary = useMemo(
    () => (stockVideo.available ? SECONDARY_PANELS : SECONDARY_PANELS.filter((p) => p.id !== 'videos')),
    [stockVideo.available],
  )

  const onSelect = (id: Exclude<PanelId, null>) => {
    setCommentsOpen(false)
    setPanel(id)
  }

  const renderItem = (p: RailItem, compactSecondary = false) => {
    const active = panel === p.id
    return (
      <Tip key={p.id} label={p.tip ?? p.label} side={vertical ? 'right' : 'top'}>
        <button
          onClick={() => onSelect(p.id)}
          className={cn(
            'relative flex flex-col items-center justify-center gap-1 transition-all',
            vertical
              ? cn('w-[58px] rounded-xl', compactSecondary ? 'h-[48px]' : 'h-[56px]')
              : 'w-16 h-11 shrink-0 rounded-xl',
            active
              ? 'bg-white/[0.11] text-white shadow-inner shadow-black/20'
              : 'text-white/55 hover:text-white hover:bg-white/[0.06]',
          )}
          aria-label={p.tip ?? p.label}
          aria-pressed={active}
        >
          {vertical && active && (
            <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-[3px] rounded-r-full bg-[#02C0CC]" aria-hidden="true" />
          )}
          <p.icon size={compactSecondary ? 18 : 20} strokeWidth={active ? 2.2 : 1.8} />
          <span className="text-[10px] font-medium leading-none tracking-[-0.01em]">{p.label}</span>
        </button>
      </Tip>
    )
  }

  if (!vertical) {
    const all = [...PRIMARY_PANELS, ...secondary]
    return (
      <nav
        className="bg-[#16171E] shrink-0 z-30 flex items-center justify-around px-2 h-14 overflow-x-auto cv-tabscroll"
        aria-label="Editor tools"
      >
        {all.map((p) => renderItem(p, false))}
      </nav>
    )
  }

  return (
    <nav
      className="w-[68px] bg-[#16171E] shrink-0 z-30 border-r border-white/[0.06] flex flex-col items-center py-2 gap-0.5 overflow-y-auto cv-tabscroll"
      aria-label="Editor tools"
    >
      {PRIMARY_PANELS.map((p) => renderItem(p, false))}
      <div className="w-8 h-px bg-white/[0.08] my-1.5 shrink-0" aria-hidden="true" />
      {secondary.map((p) => renderItem(p, true))}
    </nav>
  )
}
