'use client'

import { useState } from 'react'
import {
  Home,
  MessageCircle,
  Play,
  Presentation,
  ChevronDown,
  Undo2,
  Redo2,
  Download,
  Cloud,
  Check,
  Loader2,
  Ruler,
  History,
  Languages,
  Wand2,
  BookMarked,
  Scaling,
  Keyboard,
} from 'lucide-react'
import { useAppStore } from '@/store/app-store'
import { useEditorStore } from '@/store/editor-store'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { ExportDialog } from './ExportDialog'
import { ResizeDialog } from './ResizeDialog'
import { VersionHistoryDialog } from './VersionHistoryDialog'
import { SaveAsTemplateDialog } from './SaveAsTemplateDialog'
import { TranslateDialog } from './TranslateDialog'
import { MagicLayersDialog } from './MagicLayersDialog'
import { PresenceAvatars } from './PresenceAvatars'
import { ShareExportPopover } from './ShareExportPopover'
import { useCommentsStore } from '@/lib/comments-store'
import { markAllCommentsRead } from '@/hooks/use-comments'

/** Clean 48px single-row Canva-style editor header.
 *  Zero wrapped labels at 1280×800; contextual element controls live in the
 *  dedicated 44px EditorContextBar directly below so the design title, Undo/Redo,
 *  and Share/Export popover stay reachable at all times. */
export function TopBar({ onSave, onShortcuts }: { onSave: () => Promise<void>; onShortcuts: () => void }) {
  const goDashboard = useAppStore((s) => s.goDashboard)
  const name = useEditorStore((s) => s.designName)
  const rename = useEditorStore((s) => s.rename)
  const undo = useEditorStore((s) => s.undo)
  const redo = useEditorStore((s) => s.redo)
  const canUndo = useEditorStore((s) => s.past.length > 0)
  const canRedo = useEditorStore((s) => s.future.length > 0)
  const dirty = useEditorStore((s) => s.dirty)
  const saving = useEditorStore((s) => s.saving)
  const savedAt = useEditorStore((s) => s.savedAt)
  const setPreviewOpen = useEditorStore((s) => s.setPreviewOpen)
  const showRulers = useEditorStore((s) => s.showRulers)
  const toggleRulers = useEditorStore((s) => s.toggleRulers)
  const commentsOpen = useEditorStore((s) => s.commentsOpen)
  const toggleComments = useEditorStore((s) => s.toggleComments)
  const designId = useEditorStore((s) => s.designId)
  const unreadCount = useCommentsStore((s) => s.unreadIds.size)

  const [exportOpen, setExportOpen] = useState(false)
  const [resizeOpen, setResizeOpen] = useState(false)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [translateOpen, setTranslateOpen] = useState(false)
  const [saveTplOpen, setSaveTplOpen] = useState(false)
  const [magicLayersOpen, setMagicLayersOpen] = useState(false)

  const navBtn =
    'h-8 px-2.5 rounded-lg text-white/95 hover:bg-white/15 transition-colors text-[13px] font-semibold flex items-center gap-1.5 select-none whitespace-nowrap shrink-0'

  return (
    <header className="h-12 cv-topbar-gradient flex items-center gap-1 px-2 sm:px-3 z-40 shrink-0 shadow-[0_1px_0_rgba(0,0,0,0.2)]">
      {/* Left: Home + File + Resize + Undo/Redo + Save status */}
      <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 rounded-lg text-white hover:bg-white/15 hover:text-white shrink-0"
          onClick={goDashboard}
          aria-label="Back to home"
          title="Workspace Home"
        >
          <Home size={17} />
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className={navBtn} aria-label="File menu">
              File <ChevronDown size={11} className="opacity-75" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56 bg-[#181A22] border-white/10 text-white">
            <DropdownMenuItem className="gap-2" onClick={goDashboard}>
              <Home size={14} /> Workspace Home
            </DropdownMenuItem>
            <DropdownMenuItem className="gap-2" onClick={() => void onSave()}>
              <Cloud size={14} /> Save changes
              <span className="ml-auto text-[10px] text-white/40 font-semibold">⌘S</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator className="bg-white/10" />
            <DropdownMenuItem className="gap-2" onClick={() => setResizeOpen(true)}>
              <Scaling size={14} /> Magic Resize
            </DropdownMenuItem>
            <DropdownMenuItem className="gap-2" onClick={() => setMagicLayersOpen(true)}>
              <Wand2 size={14} /> Magic Layers
            </DropdownMenuItem>
            <DropdownMenuItem className="gap-2" onClick={() => setTranslateOpen(true)}>
              <Languages size={14} /> Translate design…
            </DropdownMenuItem>
            <DropdownMenuItem className="gap-2" onClick={toggleRulers}>
              <Ruler size={14} /> {showRulers ? 'Hide rulers' : 'Show rulers'}
              <span className="ml-auto text-[10px] text-white/40 font-semibold">⇧R</span>
            </DropdownMenuItem>
            <DropdownMenuItem className="gap-2" onClick={() => setVersionsOpen(true)}>
              <History size={14} /> Version history
            </DropdownMenuItem>
            <DropdownMenuItem className="gap-2" onClick={() => setSaveTplOpen(true)}>
              <BookMarked size={14} /> Save as template…
            </DropdownMenuItem>
            <DropdownMenuSeparator className="bg-white/10" />
            <DropdownMenuItem className="gap-2" onClick={() => setExportOpen(true)}>
              <Download size={14} /> Download / Export…
            </DropdownMenuItem>
            <DropdownMenuItem className="gap-2" onClick={onShortcuts}>
              <Keyboard size={14} /> Keyboard shortcuts
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <button className={cn(navBtn, 'hidden md:flex')} onClick={() => setResizeOpen(true)} aria-label="Magic Resize">
          <Scaling size={13} className="opacity-85" /> Resize
        </button>

        <span className="hidden sm:block h-4 w-px bg-white/20 mx-1 shrink-0" aria-hidden="true" />

        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 rounded-lg text-white hover:bg-white/15 hover:text-white disabled:opacity-35"
          onClick={undo}
          disabled={!canUndo}
          aria-label="Undo"
          title="Undo (⌘Z)"
        >
          <Undo2 size={15} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 rounded-lg text-white hover:bg-white/15 hover:text-white disabled:opacity-35"
          onClick={redo}
          disabled={!canRedo}
          aria-label="Redo"
          title="Redo (⌘⇧Z)"
        >
          <Redo2 size={15} />
        </Button>

        {/* Save status region — always visible even when elements are selected */}
        <span
          aria-live="polite"
          data-testid="save-status"
          className="hidden lg:inline-flex items-center gap-1 text-[11.5px] text-white/80 ml-1 px-1.5 whitespace-nowrap shrink-0"
          title={saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'All changes saved'}
        >
          {saving ? (
            <>
              <Loader2 size={12} className="animate-spin" /> Saving…
            </>
          ) : dirty ? (
            <>
              <Cloud size={12} /> Unsaved
            </>
          ) : savedAt ? (
            <>
              <Check size={12} /> Saved
            </>
          ) : null}
        </span>
      </div>

      {/* Center: Editable Design Name */}
      <div className="flex-1 flex justify-center min-w-0 px-2">
        <input
          value={name}
          onChange={(e) => rename(e.target.value)}
          onBlur={() => void onSave()}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="text-[13px] font-semibold bg-transparent text-white text-center outline-none rounded-lg px-2.5 py-1 hover:bg-white/15 focus:bg-white/20 focus:text-left min-w-0 w-full max-w-[240px] truncate placeholder:text-white/60 transition-colors"
          aria-label="Design name"
          maxLength={80}
          placeholder="Untitled design"
        />
      </div>

      {/* Right: Collaborators + Comments + Preview + Present + Share/Export Popover */}
      <div className="flex items-center gap-1 shrink-0">
        <PresenceAvatars />

        <Button
          variant="ghost"
          size="icon"
          className={cn(
            'relative h-8 w-8 rounded-lg hover:bg-white/15 hover:text-white',
            commentsOpen ? 'text-white bg-white/20' : 'text-white',
          )}
          onClick={() => {
            toggleComments()
            if (!commentsOpen && designId) markAllCommentsRead(designId)
          }}
          aria-label="Comments"
          title="Comments"
        >
          <MessageCircle size={16} className={cn(commentsOpen && 'fill-white/20')} />
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-1 rounded-full bg-[#FF5C8A] text-white text-[9px] font-bold flex items-center justify-center">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </Button>

        <Button
          variant="ghost"
          size="icon"
          className="hidden sm:inline-flex h-8 w-8 rounded-lg text-white hover:bg-white/15 hover:text-white"
          onClick={() => setPreviewOpen(true)}
          aria-label="Preview design"
          title="Preview"
        >
          <Play size={15} />
        </Button>

        <button
          className={cn(navBtn, 'hidden md:flex bg-white/12 hover:bg-white/20')}
          onClick={() => useEditorStore.getState().setPresentOpen(true)}
          aria-label="Present with speaker notes"
          title="Present with speaker notes"
          data-testid="present-notes-button"
        >
          <Presentation size={14} /> Present
        </button>

        <ShareExportPopover onOpenFullExport={() => setExportOpen(true)} />
      </div>

      <ExportDialog open={exportOpen} onOpenChange={setExportOpen} />
      <ResizeDialog open={resizeOpen} onOpenChange={setResizeOpen} />
      <VersionHistoryDialog open={versionsOpen} onOpenChange={setVersionsOpen} />
      <SaveAsTemplateDialog open={saveTplOpen} onOpenChange={setSaveTplOpen} />
      <TranslateDialog open={translateOpen} onOpenChange={setTranslateOpen} />
      <MagicLayersDialog open={magicLayersOpen} onOpenChange={setMagicLayersOpen} />
    </header>
  )
}
