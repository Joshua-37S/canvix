'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Search,
  Plus,
  MoreHorizontal,
  Pencil,
  Copy,
  Trash2,
  RotateCcw,
  Presentation,
  Printer,
  BadgeCheck,
  Video,
  Square,
  FileText,
  BarChart3,
  SlidersHorizontal,
  Shield,
  LayoutGrid,
  LayoutTemplate,
  FolderOpen,
  Upload,
  CircleHelp,
  AlertTriangle,
  LogIn,
  LogOut,
  FolderInput,
  Folder,
  FolderPlus,
  FolderMinus,
  Check,
  UserRound,
  Maximize,
  Smartphone,
  Monitor,
  FileSpreadsheet,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  ArrowRight,
  Sparkles,
  Clock,
} from 'lucide-react'
import { Instagram } from '@/components/icons/BrandIcons'
import { useAppStore } from '@/store/app-store'
import { useEditorStore } from '@/store/editor-store'
import { Logo, LogoMark } from '@/components/logo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DesignPreview } from '@/components/design-preview'
import { AuthDialog } from '@/components/auth/AuthDialog'
import { ProfilePanel } from '@/components/dashboard/ProfilePanel'
import { UploadsView } from '@/components/dashboard/UploadsView'
import { useAuth, adoptAllDesigns, adoptDesign } from '@/lib/auth/client'
import { createPage, TEMPLATE_CATEGORIES, type PageData, type TemplateRecord } from '@/lib/types'
import { PRESET_GROUPS, type SizePreset } from '@/lib/editor-utils'
import { parseCsv, csvToFieldRows, fillTemplateFields } from '@/lib/templates/fields'
import { cn } from '@/lib/utils'
import {
  ApiError,
  createDesign,
  createFolder,
  deleteDesign,
  deleteDesignForever,
  deleteFolder,
  duplicateDesign,
  fetchDesign,
  listTrash,
  moveDesignToFolder,
  renameDesign,
  renameFolder,
  restoreDesign,
  timeAgo,
  useDesigns,
  useFolders,
  useTemplates,
  type DesignMeta,
} from './hooks'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { toast } from '@/hooks/use-toast'

type WorkspaceTab = 'home' | 'projects' | 'templates' | 'uploads' | 'trash'

const RAIL_COLLAPSED_KEY = 'canvix-workspace-rail-collapsed'

/** Quick-create preset chips tailored for modern Canva-style workspace ergonomics. */
const QUICK_PRESETS = [
  { id: 'presentation', label: 'Presentation 16:9', short: '1920 × 1080', width: 1920, height: 1080, icon: Presentation, tint: 'from-[#FF7A59]/25 to-[#FF5C8A]/20 text-[#FF9B7D]' },
  { id: 'document', label: 'Document / A4', short: '1240 × 1754', width: 1240, height: 1754, icon: FileText, tint: 'from-[#3B82F6]/25 to-[#02C0CC]/20 text-[#60C5FF]' },
  { id: 'social', label: 'Social Post', short: '1080 × 1080', width: 1080, height: 1080, icon: Instagram, tint: 'from-[#A855F7]/25 to-[#FF5C8A]/20 text-[#D896FF]' },
  { id: 'youtube', label: 'YouTube Thumbnail', short: '1280 × 720', width: 1280, height: 720, icon: Video, tint: 'from-[#EF4444]/25 to-[#F97316]/20 text-[#FF8A80]' },
  { id: 'infographic', label: 'Infographic', short: '800 × 2000', width: 800, height: 2000, icon: BarChart3, tint: 'from-[#10B981]/25 to-[#02C0CC]/20 text-[#5EEAD4]' },
] as const

const CATEGORY_ICONS: Record<string, typeof Presentation> = {
  social: Instagram,
  presentation: Presentation,
  print: Printer,
  document: FileText,
  logo: BadgeCheck,
  thumbnail: Video,
}

const GROUP_ICONS: Record<string, typeof Instagram> = {
  social: Smartphone,
  video: Video,
  docs: Presentation,
  print: Printer,
  web: Monitor,
}

function LazyTemplatePreview({ page, width, height }: { page: PageData; width: number; height: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')

  useEffect(() => {
    if (visible) return
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true)
          io.disconnect()
        }
      },
      { rootMargin: '500px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [visible])

  return (
    <div ref={ref} className="w-full h-full flex items-center justify-center">
      {visible ? (
        <div
          className="relative max-w-full max-h-full shadow-md shadow-black/40 rounded-[6px] overflow-hidden bg-white"
          style={{
            aspectRatio: `${width} / ${height}`,
            height: width / height >= 1.55 ? 'auto' : '100%',
            width: width / height >= 1.55 ? '100%' : 'auto',
          }}
        >
          <DesignPreview page={page} width={width} height={height} />
        </div>
      ) : (
        <div className="cv-skeleton w-3/4 h-3/4 rounded-md" />
      )}
    </div>
  )
}

function newBlankPages() {
  return [createPage()]
}

function apiErrorToast(error: unknown, fallbackTitle: string) {
  if (error instanceof ApiError) {
    const detail =
      error.code === 'DB_NOT_MIGRATED'
        ? ' — run npm run db:setup once'
        : error.code === 'DB_UNREACHABLE'
          ? ' — check DATABASE_URL (see /api/health)'
          : error.fix
            ? ` — ${error.fix}`
            : ''
    toast({ title: `${error.message}${detail}`, variant: 'destructive' })
  } else {
    toast({ title: fallbackTitle, variant: 'destructive' })
  }
}

export function Dashboard() {
  const openEditor = useAppStore((s) => s.openEditor)
  const loadEditorDesign = useEditorStore((s) => s.loadDesign)

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('home')
  const [railCollapsed, setRailCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false
    try {
      return window.localStorage.getItem(RAIL_COLLAPSED_KEY) === 'true'
    } catch {
      return false
    }
  })
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  const toggleRail = () => {
    setRailCollapsed((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem(RAIL_COLLAPSED_KEY, String(next))
      } catch {
        /* ignore */
      }
      return next
    })
  }

  const [activeFolder, setActiveFolder] = useState<string | null>(null)
  const { designs, loading, refresh, dbIssue, hasMore, loadMore } = useDesigns(activeFolder)
  const { folders, refresh: refreshFolders } = useFolders()
  const { templates } = useTemplates()

  const { user, refresh: refreshAuth, logout } = useAuth()
  const [authOpen, setAuthOpen] = useState(false)
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  const [profileOpen, setProfileOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [adopting, setAdopting] = useState(false)

  const mineCount = (designs ?? []).filter((d) => d.mine === true).length
  const legacyCount = (designs ?? []).filter((d) => d.ownerId === null && d.claimable === true && d.mine !== true).length

  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<string>('all')
  const [sort, setSort] = useState<'recent' | 'name'>('recent')

  const [createMenuOpen, setCreateMenuOpen] = useState(false)
  const [customOpen, setCustomOpen] = useState(false)
  const [customW, setCustomW] = useState('1920')
  const [customH, setCustomH] = useState('1080')
  const [creating, setCreating] = useState(false)
  const [sizesOpen, setSizesOpen] = useState(false)
  const [sizeQuery, setSizeQuery] = useState('')

  const [csvTarget, setCsvTarget] = useState<TemplateRecord | null>(null)
  const [csvText, setCsvText] = useState('')
  const [csvBusy, setCsvBusy] = useState(false)

  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)

  const [trash, setTrash] = useState<DesignMeta[] | null>(null)
  const [folderDialog, setFolderDialog] = useState<
    { mode: 'create' } | { mode: 'rename'; id: string; name: string } | null
  >(null)
  const [folderValue, setFolderValue] = useState('')

  const refreshTrash = useCallback(async () => {
    try {
      setTrash(await listTrash())
    } catch {
      setTrash([])
    }
  }, [])

  useEffect(() => {
    if (activeTab === 'trash' && trash === null) {
      void Promise.resolve().then(() => refreshTrash())
    }
  }, [activeTab, trash, refreshTrash])

  const csvParsed = useMemo(() => {
    if (!csvTarget?.fields?.length || !csvText.trim()) return null
    try {
      return csvToFieldRows(parseCsv(csvText), csvTarget.fields.map((f) => f.key))
    } catch (err) {
      return { rows: [], missing: [], error: err instanceof Error ? err.message : 'CSV parse failed' }
    }
  }, [csvTarget, csvText])

  const generateCsvDesigns = async () => {
    if (!csvTarget || !csvParsed?.rows.length) return
    setCsvBusy(true)
    try {
      const res = await fetch(`/api/templates/${encodeURIComponent(csvTarget.slug)}/fill?persist=1`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: csvParsed.rows.slice(0, 100) }),
      })
      if (!res.ok) throw new Error('fill failed')
      const body = (await res.json()) as { created?: { id: string }[] }
      toast({ title: `Created ${body.created?.length ?? 0} design${(body.created?.length ?? 0) === 1 ? '' : 's'} from “${csvTarget.name}”` })
      setCsvTarget(null)
      setCsvText('')
      await refresh()
    } catch {
      toast({ title: 'Bulk fill failed — try fewer rows', variant: 'destructive' })
    } finally {
      setCsvBusy(false)
    }
  }

  const normalizedQuery = query.trim().toLowerCase()

  const filteredTemplates = useMemo<TemplateRecord[]>(() => {
    return templates.filter((t) => {
      const inCat = category === 'all' || t.category === category
      const inQuery =
        !normalizedQuery ||
        t.name.toLowerCase().includes(normalizedQuery) ||
        t.category.toLowerCase().includes(normalizedQuery)
      return inCat && inQuery
    })
  }, [templates, category, normalizedQuery])

  const filteredDesigns = useMemo(() => {
    return (designs ?? [])
      .filter((d) => !normalizedQuery || d.name.toLowerCase().includes(normalizedQuery))
      .sort((a, b) =>
        sort === 'name'
          ? a.name.localeCompare(b.name)
          : new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      )
  }, [designs, normalizedQuery, sort])

  const folderNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const f of folders ?? []) map.set(f.id, f.name)
    return map
  }, [folders])

  // ── actions ─────────────────────────────────────────────────
  const startBlank = async (w: number, h: number, name?: string) => {
    setCreating(true)
    try {
      const record = await createDesign({
        name: name ?? 'Untitled design',
        width: w,
        height: h,
        pages: newBlankPages(),
        folderId: activeFolder,
      })
      openEditor(record)
      loadEditorDesign(record)
    } catch (error) {
      apiErrorToast(error, 'Could not create design')
    } finally {
      setCreating(false)
    }
  }

  const startFromUpload = async (opts: { name: string; width: number; height: number; pages: PageData[] }) => {
    setCreating(true)
    try {
      const record = await createDesign({
        ...opts,
        source: 'upload',
        folderId: activeFolder,
      })
      openEditor(record)
      loadEditorDesign(record)
    } catch (error) {
      apiErrorToast(error, 'Could not create design')
    } finally {
      setCreating(false)
    }
  }

  const startFromTemplate = async (t: TemplateRecord) => {
    setCreating(true)
    try {
      const exampleValues = Object.fromEntries((t.fields ?? []).map((f) => [f.key, f.example]))
      const pages = t.fields?.length ? fillTemplateFields(t.pages, exampleValues) : t.pages
      const record = await createDesign({
        name: t.name,
        width: t.width,
        height: t.height,
        pages,
        source: `template:${t.slug}`,
        folderId: activeFolder,
      })
      openEditor(record)
      loadEditorDesign(record)
    } catch (error) {
      apiErrorToast(error, 'Could not open template')
    } finally {
      setCreating(false)
    }
  }

  const openDesign = async (id: string) => {
    try {
      const record = await fetchDesign(id)
      openEditor(record)
      loadEditorDesign(record)
    } catch {
      toast({ title: 'Could not open design', variant: 'destructive' })
    }
  }

  const doDuplicate = async (d: DesignMeta) => {
    try {
      const mineFolder =
        d.folderId && (folders ?? []).some((f) => f.id === d.folderId) ? d.folderId : null
      await duplicateDesign(d.id, mineFolder)
      await Promise.all([refresh(), refreshFolders()])
      toast({ title: `Duplicated “${d.name}”` })
    } catch {
      toast({ title: 'Could not duplicate', variant: 'destructive' })
    }
  }

  const doDelete = async (id: string) => {
    setDeleteTarget(null)
    try {
      await deleteDesign(id)
      await Promise.all([refresh(), refreshFolders()])
      if (trash !== null) await refreshTrash()
      toast({ title: 'Moved to Trash' })
    } catch {
      toast({ title: 'Could not delete', variant: 'destructive' })
    }
  }

  const doRename = async () => {
    if (!renameTarget) return
    const target = renameTarget
    setRenameTarget(null)
    if (!renameValue.trim()) return
    try {
      await renameDesign(target.id, renameValue.trim())
      await refresh()
      toast({ title: 'Design renamed' })
    } catch {
      toast({ title: 'Could not rename', variant: 'destructive' })
    }
  }

  const doRestore = async (id: string, name: string) => {
    try {
      await restoreDesign(id)
      await Promise.all([refresh(), refreshTrash()])
      toast({ title: `“${name}” restored` })
    } catch {
      toast({ title: 'Could not restore', variant: 'destructive' })
    }
  }

  const doDeleteForever = async (id: string, name: string) => {
    try {
      await deleteDesignForever(id)
      await refreshTrash()
      toast({ title: `“${name}” deleted forever` })
    } catch {
      toast({ title: 'Could not delete', variant: 'destructive' })
    }
  }

  // ── folder actions ──────────────────────────────────────────
  const openCreateFolder = () => {
    setFolderValue('')
    setFolderDialog({ mode: 'create' })
  }

  const openRenameFolder = (id: string, name: string) => {
    setFolderValue(name)
    setFolderDialog({ mode: 'rename', id, name })
  }

  const doFolderSubmit = async () => {
    if (!folderDialog) return
    const dialog = folderDialog
    const name = folderValue.trim()
    setFolderDialog(null)
    if (!name) return
    try {
      if (dialog.mode === 'create') {
        const folder = await createFolder(name)
        await refreshFolders()
        toast({ title: `Folder “${folder.name}” created` })
      } else {
        await renameFolder(dialog.id, name)
        await refreshFolders()
        toast({ title: 'Folder renamed' })
      }
    } catch (error) {
      apiErrorToast(error, 'Could not save folder')
    }
  }

  const doDeleteFolder = async (id: string, name: string) => {
    const ok = window.confirm(
      `Delete the folder “${name}”?\n\nThe designs inside are not deleted — they return to All designs.`,
    )
    if (!ok) return
    try {
      await deleteFolder(id)
      if (activeFolder === id) setActiveFolder(null)
      await Promise.all([refreshFolders(), refresh()])
      toast({ title: `Folder “${name}” deleted` })
    } catch {
      toast({ title: 'Could not delete folder', variant: 'destructive' })
    }
  }

  const doMoveDesign = async (id: string, folderId: string | null, name: string) => {
    try {
      await moveDesignToFolder(id, folderId)
      await Promise.all([refresh(), refreshFolders()])
      toast({
        title: folderId
          ? `Moved “${name}” to “${folderNameById.get(folderId) ?? 'folder'}”`
          : `Removed “${name}” from folder`,
      })
    } catch (error) {
      apiErrorToast(error, 'Could not move design')
    }
  }

  const navItems: { id: WorkspaceTab; label: string; icon: typeof LayoutGrid; badge?: string | number }[] = [
    { id: 'home', label: 'Home', icon: LayoutGrid },
    { id: 'projects', label: 'Projects', icon: FolderOpen, badge: designs?.length ? designs.length : undefined },
    { id: 'templates', label: 'Templates', icon: LayoutTemplate, badge: templates.length },
    { id: 'uploads', label: 'Uploads', icon: Upload },
    { id: 'trash', label: 'Trash', icon: Trash2, badge: trash && trash.length > 0 ? trash.length : undefined },
  ]

  const selectNav = (tab: WorkspaceTab) => {
    setActiveTab(tab)
    setMobileNavOpen(false)
    if (tab !== 'projects') setActiveFolder(null)
  }

  const renderDesignCard = (d: DesignMeta) => {
    const folderLabel = d.folderId ? folderNameById.get(d.folderId) : null
    return (
      <div
        key={d.id}
        className="group flex flex-col rounded-xl border border-white/[0.07] bg-[#161820] hover:border-white/20 hover:bg-[#1A1C26] transition-all overflow-hidden"
      >
        <div className="relative aspect-[16/10] bg-[#0D0E13] overflow-hidden">
          <button
            onClick={() => void openDesign(d.id)}
            className="w-full h-full flex items-center justify-center p-2.5 focus-visible:outline-none"
            aria-label={`Open ${d.name}`}
          >
            {d.thumbnail ? (
              <img
                src={d.thumbnail}
                alt={d.name}
                className="max-w-full max-h-full rounded-[5px] shadow-md shadow-black/50 object-contain transition-transform duration-200 group-hover:scale-[1.03]"
              />
            ) : (
              <div
                className="max-w-full max-h-full rounded-[5px] border border-white/10 bg-[#1B1D26] flex flex-col items-center justify-center px-3 py-2 text-white/35"
                style={{
                  aspectRatio: `${d.width} / ${d.height}`,
                  height: d.width / d.height >= 1.55 ? 'auto' : '100%',
                  width: d.width / d.height >= 1.55 ? '100%' : 'auto',
                }}
              >
                <span className="text-[11px] font-semibold tabular-nums">{d.width} × {d.height}</span>
              </div>
            )}
          </button>

          {/* Subtle gradient hover actions */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/30 opacity-0 group-hover:opacity-100 transition-opacity" />
          <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            <button
              onClick={(e) => { e.stopPropagation(); void doDuplicate(d) }}
              className="h-7 w-7 rounded-lg bg-[#161820]/90 hover:bg-[#7630D7] text-white/85 hover:text-white border border-white/10 flex items-center justify-center backdrop-blur-sm transition-colors"
              title="Duplicate"
              aria-label={`Duplicate ${d.name}`}
            >
              <Copy size={13} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation()
                setRenameTarget({ id: d.id, name: d.name })
                setRenameValue(d.name)
              }}
              className="h-7 w-7 rounded-lg bg-[#161820]/90 hover:bg-[#7630D7] text-white/85 hover:text-white border border-white/10 flex items-center justify-center backdrop-blur-sm transition-colors"
              title="Rename"
              aria-label={`Rename ${d.name}`}
            >
              <Pencil size={13} />
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); setDeleteTarget(d.id) }}
              className="h-7 w-7 rounded-lg bg-[#161820]/90 hover:bg-red-600 text-white/85 hover:text-white border border-white/10 flex items-center justify-center backdrop-blur-sm transition-colors"
              title="Move to Trash"
              aria-label={`Delete ${d.name}`}
            >
              <Trash2 size={13} />
            </button>
          </div>
          <span className="absolute bottom-2 left-2 rounded-md bg-black/65 backdrop-blur-sm px-1.5 py-0.5 text-[10px] font-medium text-white/75 tabular-nums opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
            {d.width} × {d.height}
          </span>
        </div>

        <div className="px-3 py-2.5 flex items-center justify-between gap-2">
          <button
            onClick={() => void openDesign(d.id)}
            className="min-w-0 text-left flex-1"
          >
            <div className="text-[13px] font-semibold truncate text-white/90 group-hover:text-white">{d.name}</div>
            <div className="flex items-center gap-1.5 text-[11px] text-white/45 mt-0.5 truncate">
              <Clock size={10} className="shrink-0 opacity-70" />
              <span>{timeAgo(d.updatedAt)}</span>
              {folderLabel && (
                <>
                  <span>·</span>
                  <span className="truncate text-[#A78BFA]">{folderLabel}</span>
                </>
              )}
            </div>
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 rounded-lg shrink-0 text-white/45 hover:bg-white/10 hover:text-white"
                aria-label={`Options for ${d.name}`}
              >
                <MoreHorizontal size={15} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 bg-[#181A22] border-white/10 text-white">
              <DropdownMenuItem onClick={() => void openDesign(d.id)}>
                <Pencil size={14} className="mr-2" /> Open in editor
              </DropdownMenuItem>
              {user && d.ownerId === null && d.claimable && (
                <DropdownMenuItem
                  onClick={async () => {
                    const r = await adoptDesign(d.id)
                    if (r.ok) {
                      await refresh()
                      toast({ title: `“${d.name}” saved to your account` })
                    } else {
                      toast({ title: r.error ?? 'Could not save design', variant: 'destructive' })
                    }
                  }}
                >
                  <FolderInput size={14} className="mr-2" /> Save to my account
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => { setRenameTarget({ id: d.id, name: d.name }); setRenameValue(d.name) }}>
                <Pencil size={14} className="mr-2" /> Rename
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void doDuplicate(d)}>
                <Copy size={14} className="mr-2" /> Duplicate
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="gap-2">
                  <Folder size={14} /> Move to folder
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-44 bg-[#181A22] border-white/10 text-white">
                  {(folders ?? []).length === 0 ? (
                    <DropdownMenuItem onClick={openCreateFolder}>
                      <FolderPlus size={14} className="mr-2" /> Create a folder…
                    </DropdownMenuItem>
                  ) : (
                    (folders ?? []).map((f) => (
                      <DropdownMenuItem
                        key={f.id}
                        onClick={() => void doMoveDesign(d.id, f.id, d.name)}
                        className="gap-2"
                      >
                        {d.folderId === f.id ? (
                          <Check size={14} className="text-[#02C0CC]" />
                        ) : (
                          <span className="w-[14px]" />
                        )}
                        <span className="truncate">{f.name}</span>
                      </DropdownMenuItem>
                    ))
                  )}
                  {d.folderId && (
                    <>
                      <DropdownMenuSeparator className="bg-white/10" />
                      <DropdownMenuItem onClick={() => void doMoveDesign(d.id, null, d.name)}>
                        <FolderMinus size={14} className="mr-2" /> Remove from folder
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator className="bg-white/10" />
              <DropdownMenuItem className="text-red-400 focus:text-red-300" onClick={() => setDeleteTarget(d.id)}>
                <Trash2 size={14} className="mr-2" /> Move to Trash
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    )
  }

  const renderTemplateCard = (t: TemplateRecord) => (
    <div
      key={t.slug}
      className="group relative flex flex-col rounded-xl border border-white/[0.07] bg-[#161820] hover:border-[#7630D7]/60 hover:bg-[#1B1D27] transition-all overflow-hidden"
    >
      <button
        onClick={() => void startFromTemplate(t)}
        disabled={creating}
        className="relative aspect-[16/11] w-full bg-[#0D0E13] p-2.5 overflow-hidden text-left disabled:opacity-50"
        aria-label={`Open template ${t.name}`}
      >
        <LazyTemplatePreview page={t.pages[0]} width={t.width} height={t.height} />
        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
        <span className="absolute bottom-2 right-2 h-7 px-2.5 rounded-lg bg-[#7630D7] text-white text-[11px] font-semibold flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shadow-lg">
          <Plus size={12} /> Use
        </span>
      </button>
      {t.fields?.length ? (
        <button
          onClick={(e) => { e.stopPropagation(); setCsvTarget(t); setCsvText('') }}
          className="absolute top-2 left-2 h-6 px-2 rounded-full bg-[#02C0CC] text-[#082F39] text-[10px] font-bold flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shadow"
          title="Bulk-fill with CSV"
        >
          <FileSpreadsheet size={11} /> CSV
        </button>
      ) : null}
      <div className="px-2.5 py-2">
        <div className="text-[12.5px] font-medium truncate text-white/90 group-hover:text-white">{t.name}</div>
        <div className="text-[11px] text-white/40 flex items-center justify-between mt-0.5">
          <span className="capitalize">{t.category}</span>
          <span className="tabular-nums">{t.width} × {t.height}</span>
        </div>
      </div>
    </div>
  )

  const homeTemplates = normalizedQuery ? filteredTemplates.slice(0, 24) : filteredTemplates.slice(0, 15)

  const sidebarContent = (isCompact: boolean) => (
    <div className="flex flex-col h-full">
      {/* Brand + Collapse */}
      <div className={cn('h-14 flex items-center shrink-0 px-3', isCompact ? 'justify-center' : 'justify-between')}>
        <button
          onClick={() => selectNav('home')}
          className="flex items-center gap-2.5 min-w-0 text-left"
          aria-label="Canvix workspace home"
        >
          {isCompact ? <LogoMark size={26} /> : <Logo size={26} />}
        </button>
        {!isCompact && (
          <button
            onClick={toggleRail}
            className="hidden md:flex h-7 w-7 rounded-lg text-white/45 hover:text-white hover:bg-white/[0.08] items-center justify-center transition-colors"
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
          >
            <PanelLeftClose size={15} />
          </button>
        )}
      </div>

      {/* Primary + Create a design CTA */}
      <div className={cn('px-3 pb-3', isCompact && 'flex justify-center')}>
        <button
          onClick={() => setCreateMenuOpen(true)}
          className={cn(
            'btn-cv flex items-center justify-center gap-2 shadow-lg shadow-[#7630D7]/30 transition-all',
            isCompact ? 'h-10 w-10 rounded-xl p-0' : 'h-10 w-full rounded-xl px-3.5 text-[13px]',
          )}
          aria-label="Create a design"
          title="Create a design"
        >
          <Plus size={18} strokeWidth={2.4} />
          {!isCompact && <span>Create a design</span>}
        </button>
      </div>

      {/* Main Nav */}
      <div className="px-2.5 space-y-0.5 flex-1 overflow-y-auto cv-scroll-dark">
        {navItems.map((item) => {
          const active = activeTab === item.id
          return (
            <button
              key={item.id}
              onClick={() => selectNav(item.id)}
              className={cn(
                'w-full flex items-center rounded-xl transition-colors text-[13px] font-medium',
                isCompact ? 'h-10 justify-center px-0' : 'h-10 gap-2.5 px-3',
                active
                  ? 'bg-[#7630D7]/20 text-white border border-[#7630D7]/35'
                  : 'text-white/65 hover:text-white hover:bg-white/[0.06] border border-transparent',
              )}
              aria-current={active ? 'page' : undefined}
              title={isCompact ? item.label : undefined}
            >
              <item.icon size={17} className={cn('shrink-0', active && 'text-[#C4B5FD]')} />
              {!isCompact && (
                <>
                  <span className="truncate">{item.label}</span>
                  {item.badge !== undefined && (
                    <span className="ml-auto text-[11px] font-semibold tabular-nums text-white/40 bg-white/[0.06] rounded-full px-2 py-0.5">
                      {item.badge}
                    </span>
                  )}
                </>
              )}
            </button>
          )
        })}

        {/* Quick Folders list when expanded */}
        {!isCompact && (folders ?? []).length > 0 && (
          <div className="pt-4 mt-3 border-t border-white/[0.06]">
            <div className="flex items-center justify-between px-3 pb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-white/35">Folders</span>
              <button
                onClick={openCreateFolder}
                className="text-white/40 hover:text-white transition-colors"
                title="New folder"
                aria-label="New folder"
              >
                <FolderPlus size={13} />
              </button>
            </div>
            <div className="space-y-0.5">
              {(folders ?? []).map((f) => {
                const isSelected = activeTab === 'projects' && activeFolder === f.id
                return (
                  <button
                    key={f.id}
                    onClick={() => {
                      setActiveFolder(f.id)
                      setActiveTab('projects')
                      setMobileNavOpen(false)
                    }}
                    className={cn(
                      'w-full h-8 px-3 rounded-lg flex items-center gap-2 text-[12.5px] transition-colors',
                      isSelected ? 'bg-white/[0.1] text-white font-medium' : 'text-white/55 hover:text-white hover:bg-white/[0.05]',
                    )}
                  >
                    <Folder size={14} className="shrink-0 text-[#02C0CC]/80" />
                    <span className="truncate">{f.name}</span>
                    <span className="ml-auto text-[10.5px] text-white/35 tabular-nums">{f.designCount}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bottom utility section */}
      <div className="p-2.5 border-t border-white/[0.06] space-y-1 shrink-0">
        {isCompact && (
          <button
            onClick={toggleRail}
            className="hidden md:flex w-full h-9 rounded-xl text-white/50 hover:text-white hover:bg-white/[0.06] items-center justify-center transition-colors"
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <PanelLeftOpen size={16} />
          </button>
        )}
        {user?.admin && (
          <a
            href="/admin"
            className={cn(
              'w-full h-9 rounded-xl text-white/55 hover:text-white hover:bg-white/[0.06] flex items-center transition-colors text-[12.5px]',
              isCompact ? 'justify-center' : 'gap-2.5 px-3',
            )}
            title="Admin console"
            aria-label="Admin console"
          >
            <Shield size={15} />
            {!isCompact && <span>Admin console</span>}
          </a>
        )}
        <button
          onClick={() => setHelpOpen(true)}
          className={cn(
            'w-full h-9 rounded-xl text-white/55 hover:text-white hover:bg-white/[0.06] flex items-center transition-colors text-[12.5px]',
            isCompact ? 'justify-center' : 'gap-2.5 px-3',
          )}
          title="Help & shortcuts"
          aria-label="Help and shortcuts"
        >
          <CircleHelp size={15} />
          {!isCompact && <span>Shortcuts &amp; help</span>}
        </button>

        {/* Account switcher */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className={cn(
                'w-full h-10 rounded-xl hover:bg-white/[0.07] flex items-center transition-colors text-left',
                isCompact ? 'justify-center px-0' : 'gap-2.5 px-2.5',
              )}
              aria-label="Account menu"
              onPointerEnter={() => {
                if (!user) return
                void fetch('/api/profile/ai-providers', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => {})
                void fetch('/api/keys', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => {})
              }}
            >
              <span className="h-7 w-7 rounded-full bg-gradient-to-br from-[#02C0CC] to-[#7630D7] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                {user ? user.username.slice(0, 2).toUpperCase() : 'WS'}
              </span>
              {!isCompact && (
                <div className="min-w-0 flex-1">
                  <div className="text-[12px] font-semibold text-white/90 truncate">
                    {user ? `@${user.username}` : 'Local Workspace'}
                  </div>
                  <div className="text-[10.5px] text-white/40 truncate">
                    {user ? 'Signed in' : 'Self-hosted SQLite'}
                  </div>
                </div>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top" className="w-64 bg-[#181A22] border-white/10 text-white">
            <div className="px-3 py-2.5 border-b border-white/[0.07]">
              {user ? (
                <>
                  <div className="text-[13px] font-semibold text-[#02C0CC]">@{user.username}</div>
                  <div className="text-[11px] text-white/45">Designs saved to your account</div>
                </>
              ) : (
                <>
                  <div className="text-[13px] font-semibold">Local Workspace</div>
                  <div className="text-[11px] text-white/45">Sign in to manage personal folders &amp; AI keys</div>
                </>
              )}
            </div>
            {user ? (
              <>
                {mineCount > 0 && (
                  <DropdownMenuItem
                    className="gap-2"
                    disabled={adopting}
                    onClick={async () => {
                      setAdopting(true)
                      try {
                        const adopted = await adoptAllDesigns()
                        await refresh()
                        toast({ title: `${adopted} design${adopted === 1 ? '' : 's'} moved into your account` })
                      } catch {
                        toast({ title: 'Could not adopt designs', variant: 'destructive' })
                      } finally {
                        setAdopting(false)
                      }
                    }}
                  >
                    <FolderInput size={14} /> {adopting ? 'Adopting…' : `Save local designs (${mineCount})`}
                  </DropdownMenuItem>
                )}
                {legacyCount > 0 && (
                  <DropdownMenuItem
                    className="gap-2"
                    disabled={adopting}
                    onClick={async () => {
                      const ok = window.confirm(`Adopt ${legacyCount} legacy design${legacyCount === 1 ? '' : 's'} into your account?`)
                      if (!ok) return
                      setAdopting(true)
                      try {
                        const adopted = await adoptAllDesigns(true)
                        await Promise.all([refreshAuth(), refresh()])
                        toast({ title: `${adopted} design${adopted === 1 ? '' : 's'} moved into your account` })
                      } catch {
                        toast({ title: 'Could not adopt designs', variant: 'destructive' })
                      } finally {
                        setAdopting(false)
                      }
                    }}
                  >
                    <FolderInput size={14} /> Adopt legacy designs ({legacyCount})
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem className="gap-2" onClick={() => setProfileOpen(true)}>
                  <UserRound size={14} /> Profile &amp; AI keys
                </DropdownMenuItem>
                <DropdownMenuItem className="gap-2" onClick={() => void logout().then(() => { void refreshAuth(); void refresh() })}>
                  <LogOut size={14} /> Sign out
                </DropdownMenuItem>
              </>
            ) : (
              <>
                <DropdownMenuItem className="gap-2" onClick={() => { setAuthMode('login'); setAuthOpen(true) }}>
                  <LogIn size={14} /> Sign in
                </DropdownMenuItem>
                <DropdownMenuItem className="gap-2" onClick={() => { setAuthMode('register'); setAuthOpen(true) }}>
                  <LogIn size={14} /> Create account
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen flex bg-[#101117] text-[#EDEEF2]">
      {/* ── Desktop Collapsible Left Navigation Rail ── */}
      <aside
        className={cn(
          'hidden md:flex shrink-0 flex-col bg-[#14151C] border-r border-white/[0.06] sticky top-0 h-screen transition-[width] duration-200 z-30',
          railCollapsed ? 'w-[68px]' : 'w-[216px]',
        )}
        aria-label="Workspace navigation"
      >
        {sidebarContent(railCollapsed)}
      </aside>

      {/* ── Mobile Slide-over Rail ── */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative z-10 w-[240px] max-w-[80vw] bg-[#14151C] border-r border-white/10 h-full">
            <button
              onClick={() => setMobileNavOpen(false)}
              className="absolute top-3.5 right-3 h-7 w-7 rounded-lg text-white/60 hover:text-white flex items-center justify-center"
              aria-label="Close navigation"
            >
              <X size={16} />
            </button>
            {sidebarContent(false)}
          </aside>
        </div>
      )}

      {/* ── Main Workspace Column ── */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Mobile Header (desktop gets the clean workspace canvas directly) */}
        <header className="md:hidden sticky top-0 z-30 h-14 px-4 flex items-center justify-between bg-[#14151C]/95 backdrop-blur border-b border-white/[0.06]">
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="h-9 w-9 rounded-xl text-white/80 hover:bg-white/10 flex items-center justify-center"
              aria-label="Open navigation"
            >
              <Menu size={19} />
            </button>
            <Logo size={24} />
          </div>
          <Button size="sm" className="btn-cv h-9 px-3.5 gap-1.5 text-xs" onClick={() => setCreateMenuOpen(true)}>
            <Plus size={15} /> Create
          </Button>
        </header>

        <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-7 py-5 pb-14 space-y-7">
          {dbIssue && (
            <section className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 flex items-start gap-3">
              <AlertTriangle className="size-5 text-amber-300 shrink-0 mt-0.5" />
              <div className="text-sm">
                <p className="font-semibold text-amber-200">Database needs attention</p>
                <p className="text-white/70 mt-0.5">
                  Run <code className="rounded bg-black/40 px-1.5 py-0.5 text-amber-200">npm run db:setup</code> to initialise migrations and templates, then reload.
                </p>
              </div>
            </section>
          )}

          {/* ══════════════════ HOME VIEW ══════════════════ */}
          {activeTab === 'home' && (
            <>
              {/* Hero Surface & Search Bar + Quick-Create Chips */}
              <section
                className="relative overflow-hidden rounded-2xl border border-white/[0.09] px-5 sm:px-7 py-6"
                style={{
                  background:
                    'radial-gradient(110% 130% at 8% 0%, rgba(2, 192, 204, 0.22) 0%, rgba(118, 48, 215, 0.22) 48%, rgba(24, 26, 36, 0.96) 100%)',
                }}
              >
                <div className="max-w-2xl mx-auto text-center">
                  <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-white">
                    What will you design today?
                  </h1>

                  {/* Unified Search Bar */}
                  <div className="relative mt-4">
                    <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-white/45 pointer-events-none" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={`Search your designs or ${templates.length} templates…`}
                      className="w-full h-11 pl-11 pr-10 rounded-full bg-[#101219]/85 border border-white/15 text-sm text-white placeholder:text-white/40 outline-none focus:border-[#02C0CC]/70 focus:ring-2 focus:ring-[#7630D7]/30 shadow-lg shadow-black/25 transition-all"
                      aria-label="Search designs"
                    />
                    {query && (
                      <button
                        onClick={() => setQuery('')}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-white/45 hover:text-white"
                        aria-label="Clear search"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Quick-Create Preset Chips */}
                <div className="mt-4 flex items-center justify-center flex-wrap gap-1.5">
                  {QUICK_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      onClick={() => void startBlank(preset.width, preset.height, preset.label)}
                      disabled={creating}
                      className="group inline-flex items-center gap-1.5 h-8 pl-1.5 pr-3 rounded-full border border-white/12 bg-[#141620]/80 hover:bg-[#1E2130] hover:border-white/25 transition-all disabled:opacity-50"
                      title={`${preset.label} (${preset.short})`}
                      aria-label={`Create ${preset.label}`}
                    >
                      <span className={cn('h-5 w-5 rounded-full bg-gradient-to-br flex items-center justify-center', preset.tint)}>
                        <preset.icon size={12} />
                      </span>
                      <span className="text-[11.5px] font-semibold text-white/90 group-hover:text-white">{preset.label}</span>
                    </button>
                  ))}
                  <button
                    onClick={() => setCustomOpen(true)}
                    disabled={creating}
                    className="group inline-flex items-center gap-1.5 h-8 pl-1.5 pr-3 rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] hover:border-white/30 transition-all disabled:opacity-50"
                    aria-label="Custom size"
                  >
                    <span className="h-5 w-5 rounded-full bg-white/10 text-white/80 flex items-center justify-center">
                      <SlidersHorizontal size={11} />
                    </span>
                    <span className="text-[11.5px] font-semibold text-white/90">Custom Size</span>
                  </button>
                  <button
                    onClick={() => { setSizesOpen(true); setSizeQuery('') }}
                    disabled={creating}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-full border border-dashed border-white/15 text-[11.5px] font-medium text-white/60 hover:text-white hover:border-white/30 transition-all"
                    aria-label="Browse all design sizes"
                  >
                    <Maximize size={11} /> More sizes
                  </button>
                </div>
              </section>

              {/* Recent Designs Grid */}
              <section id="cv-recents">
                <div className="flex items-center justify-between gap-3 mb-3.5">
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-lg font-bold text-white">Recent designs</h2>
                    {designs && designs.length > 0 && (
                      <span className="text-xs text-white/40 font-medium tabular-nums">{filteredDesigns.length}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.03] p-0.5" role="group" aria-label="Sort designs">
                      {(['recent', 'name'] as const).map((mode) => (
                        <button
                          key={mode}
                          onClick={() => setSort(mode)}
                          className={cn(
                            'h-6 px-2.5 rounded-full text-[11px] font-semibold transition-colors',
                            sort === mode ? 'bg-[#7630D7] text-white' : 'text-white/55 hover:text-white',
                          )}
                          aria-pressed={sort === mode}
                        >
                          {mode === 'recent' ? 'Recent' : 'Name'}
                        </button>
                      ))}
                    </div>
                    <button
                      onClick={() => selectNav('projects')}
                      className="text-xs font-semibold text-[#A78BFA] hover:text-white flex items-center gap-1 transition-colors"
                    >
                      All projects <ArrowRight size={13} />
                    </button>
                  </div>
                </div>

                {loading ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="rounded-xl border border-white/[0.06] bg-[#161820] p-2.5">
                        <div className="cv-skeleton w-full aspect-[16/10]" />
                        <div className="cv-skeleton h-3.5 w-2/3 mt-3" />
                        <div className="cv-skeleton h-2.5 w-1/3 mt-1.5" />
                      </div>
                    ))}
                  </div>
                ) : filteredDesigns.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-white/12 bg-white/[0.02] p-8 flex flex-col sm:flex-row items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 text-center sm:text-left">
                      <div className="h-11 w-11 rounded-xl bg-brand-gradient-soft text-[#A78BFA] flex items-center justify-center shrink-0">
                        <Sparkles size={20} />
                      </div>
                      <div>
                        <p className="font-semibold text-sm text-white">
                          {normalizedQuery ? `No designs matching “${query}”` : 'Your workspace is ready'}
                        </p>
                        <p className="text-xs text-white/45 mt-0.5">
                          {normalizedQuery
                            ? 'Check matching templates below or clear the search filter.'
                            : 'Pick a preset above or start from one of the 366 templates below.'}
                        </p>
                      </div>
                    </div>
                    <Button className="btn-cv h-9 px-4 text-xs gap-1.5 shrink-0" onClick={() => void startBlank(1920, 1080, 'Untitled presentation')}>
                      <Plus size={14} /> Blank presentation
                    </Button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                    {filteredDesigns.slice(0, 10).map(renderDesignCard)}
                  </div>
                )}
              </section>

              {/* Templates Shelf (wired to SQLite 366 templates) */}
              <section id="cv-templates">
                <div className="flex items-center justify-between flex-wrap gap-3 mb-3.5">
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-lg font-bold text-white">Templates</h2>
                    <span className="text-[11px] font-semibold text-[#02C0CC] bg-[#02C0CC]/10 border border-[#02C0CC]/25 rounded-full px-2 py-0.5 tabular-nums">
                      {filteredTemplates.length}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      onClick={() => setCategory('all')}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold border transition-colors',
                        category === 'all'
                          ? 'bg-[#7630D7] text-white border-transparent'
                          : 'bg-white/[0.03] border-white/10 text-white/60 hover:border-white/25 hover:text-white',
                      )}
                    >
                      All
                    </button>
                    {TEMPLATE_CATEGORIES.map((c) => {
                      const Icon = CATEGORY_ICONS[c.id] ?? LayoutGrid
                      return (
                        <button
                          key={c.id}
                          onClick={() => setCategory(c.id)}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold border transition-colors',
                            category === c.id
                              ? 'bg-[#7630D7] text-white border-transparent'
                              : 'bg-white/[0.03] border-white/10 text-white/60 hover:border-white/25 hover:text-white',
                          )}
                        >
                          <Icon size={12} /> {c.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {homeTemplates.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-white/12 p-8 text-center text-sm text-white/45">
                    No templates match “{query}”.
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                      {homeTemplates.map(renderTemplateCard)}
                    </div>
                    {filteredTemplates.length > homeTemplates.length && (
                      <div className="mt-5 flex justify-center">
                        <Button
                          variant="outline"
                          className="rounded-full px-5 h-9 text-xs font-semibold border-white/15 bg-white/[0.03] text-white/85 hover:bg-white/10 hover:text-white gap-1.5"
                          onClick={() => selectNav('templates')}
                        >
                          Browse all {filteredTemplates.length} templates <ArrowRight size={13} />
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </section>
            </>
          )}

          {/* ══════════════════ PROJECTS / FOLDERS VIEW ══════════════════ */}
          {activeTab === 'projects' && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-white">
                    {activeFolder ? folderNameById.get(activeFolder) ?? 'Folder' : 'Projects'}
                  </h1>
                  <p className="text-sm text-white/50 mt-0.5">Organise your designs into folders or jump right back in.</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative w-56 sm:w-64">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Filter designs…"
                      className="w-full h-9 pl-9 pr-3 rounded-xl bg-white/[0.05] border border-white/10 text-xs text-white placeholder:text-white/35 outline-none focus:border-[#7630D7]"
                      aria-label="Search designs"
                    />
                  </div>
                  <Button
                    variant="outline"
                    className="h-9 rounded-xl border-white/15 bg-white/[0.03] text-white hover:bg-white/10 hover:text-white gap-1.5 text-xs"
                    onClick={openCreateFolder}
                    aria-label="New folder"
                  >
                    <FolderPlus size={14} /> New folder
                  </Button>
                  <Button className="btn-cv h-9 px-3.5 text-xs gap-1.5" onClick={() => setCreateMenuOpen(true)}>
                    <Plus size={14} /> New design
                  </Button>
                </div>
              </div>

              {/* Folder chips + Sort */}
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Design folders">
                  <button
                    onClick={() => setActiveFolder(null)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold border transition-colors',
                      activeFolder === null
                        ? 'bg-[#7630D7] text-white border-transparent'
                        : 'bg-white/[0.03] border-white/10 text-white/65 hover:border-white/25 hover:text-white',
                    )}
                    aria-pressed={activeFolder === null}
                  >
                    <LayoutGrid size={13} /> All designs
                  </button>
                  {(folders ?? []).map((f) => (
                    <span
                      key={f.id}
                      className={cn(
                        'inline-flex items-center rounded-full border transition-colors',
                        activeFolder === f.id
                          ? 'bg-[#7630D7] text-white border-transparent'
                          : 'bg-white/[0.03] border-white/10 text-white/65 hover:border-white/25',
                      )}
                    >
                      <button
                        onClick={() => setActiveFolder(f.id)}
                        className="inline-flex items-center gap-1.5 rounded-l-full pl-3.5 py-1.5 pr-1.5 text-xs font-semibold hover:text-white"
                        aria-pressed={activeFolder === f.id}
                        aria-label={`Open folder ${f.name}`}
                      >
                        <Folder size={13} /> {f.name}
                        <span className="text-[11px] opacity-60 tabular-nums">{f.designCount}</span>
                      </button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 rounded-r-full text-white/55 hover:bg-white/10 hover:text-white"
                            aria-label={`Options for folder ${f.name}`}
                          >
                            <MoreHorizontal size={13} />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-40 bg-[#181A22] border-white/10 text-white">
                          <DropdownMenuItem onClick={() => openRenameFolder(f.id, f.name)}>
                            <Pencil size={14} className="mr-2" /> Rename
                          </DropdownMenuItem>
                          <DropdownMenuItem className="text-red-400 focus:text-red-300" onClick={() => void doDeleteFolder(f.id, f.name)}>
                            <Trash2 size={14} className="mr-2" /> Delete folder
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </span>
                  ))}
                </div>

                <div className="flex items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.03] p-0.5" role="group" aria-label="Sort designs">
                  {(['recent', 'name'] as const).map((mode) => (
                    <button
                      key={mode}
                      onClick={() => setSort(mode)}
                      className={cn(
                        'h-7 px-3 rounded-full text-[11.5px] font-semibold transition-colors',
                        sort === mode ? 'bg-[#7630D7] text-white' : 'text-white/55 hover:text-white',
                      )}
                      aria-pressed={sort === mode}
                    >
                      {mode === 'recent' ? 'Recent' : 'Name'}
                    </button>
                  ))}
                </div>
              </div>

              {loading ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="rounded-xl border border-white/[0.06] bg-[#161820] p-2.5">
                      <div className="cv-skeleton w-full aspect-[16/10]" />
                      <div className="cv-skeleton h-3.5 w-2/3 mt-3" />
                    </div>
                  ))}
                </div>
              ) : filteredDesigns.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/12 p-12 text-center">
                  <div className="mx-auto h-12 w-12 rounded-2xl bg-brand-gradient-soft flex items-center justify-center text-[#A78BFA]">
                    {activeFolder ? <Folder size={22} /> : <FolderOpen size={22} />}
                  </div>
                  <p className="mt-4 font-semibold text-white">{activeFolder ? 'This folder is empty' : 'No designs yet'}</p>
                  <p className="mt-1 text-sm text-white/45">
                    {activeFolder
                      ? 'Move a design here from its options menu, or create a new design inside this folder.'
                      : 'Start with a blank canvas or choose a template to create your first design.'}
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                    {filteredDesigns.map(renderDesignCard)}
                  </div>
                  {hasMore && (
                    <div className="flex justify-center pt-2">
                      <Button
                        variant="outline"
                        className="rounded-full px-6 border-white/15 bg-transparent text-white/80 hover:bg-white/10 hover:text-white"
                        onClick={() => void loadMore()}
                      >
                        Load more designs
                      </Button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* ══════════════════ TEMPLATES VIEW (All 366 SQLite Templates) ══════════════════ */}
          {activeTab === 'templates' && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h1 className="text-2xl font-bold tracking-tight text-white">Templates</h1>
                    <span className="text-xs font-semibold text-[#02C0CC] bg-[#02C0CC]/10 border border-[#02C0CC]/25 rounded-full px-2.5 py-0.5 tabular-nums">
                      {filteredTemplates.length} of {templates.length}
                    </span>
                  </div>
                  <p className="text-sm text-white/50 mt-0.5">Browse every template stored in your local library.</p>
                </div>
                <div className="relative w-full sm:w-72">
                  <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/40" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search templates…"
                    className="w-full h-10 pl-10 pr-8 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white placeholder:text-white/35 outline-none focus:border-[#7630D7]"
                    aria-label="Search templates"
                  />
                  {query && (
                    <button
                      onClick={() => setQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-white/45 hover:text-white"
                      aria-label="Clear template search"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  onClick={() => setCategory('all')}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold border transition-colors',
                    category === 'all'
                      ? 'bg-[#7630D7] text-white border-transparent'
                      : 'bg-white/[0.03] border-white/10 text-white/60 hover:border-white/25 hover:text-white',
                  )}
                >
                  <LayoutGrid size={13} /> All ({templates.length})
                </button>
                {TEMPLATE_CATEGORIES.map((c) => {
                  const Icon = CATEGORY_ICONS[c.id] ?? LayoutGrid
                  const count = templates.filter((t) => t.category === c.id).length
                  return (
                    <button
                      key={c.id}
                      onClick={() => setCategory(c.id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold border transition-colors',
                        category === c.id
                          ? 'bg-[#7630D7] text-white border-transparent'
                          : 'bg-white/[0.03] border-white/10 text-white/60 hover:border-white/25 hover:text-white',
                      )}
                    >
                      <Icon size={13} /> {c.label} <span className="opacity-55 tabular-nums">{count}</span>
                    </button>
                  )
                })}
              </div>

              {filteredTemplates.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/12 p-12 text-center text-sm text-white/45">
                  No templates match “{query}”.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                  {filteredTemplates.map(renderTemplateCard)}
                </div>
              )}
            </section>
          )}

          {/* ══════════════════ UPLOADS VIEW ══════════════════ */}
          {activeTab === 'uploads' && <UploadsView onCreateFromUpload={startFromUpload} />}

          {/* ══════════════════ TRASH VIEW ══════════════════ */}
          {activeTab === 'trash' && (
            <section className="space-y-5">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-white">Trash</h1>
                <p className="text-sm text-white/50 mt-0.5">Deleted designs land here first. Restore them anytime or delete permanently.</p>
              </div>

              {trash === null ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="rounded-xl border border-white/[0.06] bg-[#161820] p-2.5">
                      <div className="cv-skeleton w-full aspect-[16/10]" />
                      <div className="cv-skeleton h-3.5 w-2/3 mt-3" />
                    </div>
                  ))}
                </div>
              ) : trash.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/12 bg-white/[0.02] p-12 text-center">
                  <div className="mx-auto h-12 w-12 rounded-2xl bg-white/[0.05] text-white/40 flex items-center justify-center">
                    <Trash2 size={22} />
                  </div>
                  <p className="mt-4 font-semibold text-white">Trash is empty</p>
                  <p className="mt-1 text-sm text-white/45">Nothing has been deleted yet.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                  {trash.map((d) => (
                    <div key={d.id} className="group rounded-xl border border-white/[0.07] bg-[#161820] overflow-hidden opacity-85 hover:opacity-100 transition-opacity">
                      <div className="relative aspect-[16/10] bg-[#0D0E13] flex items-center justify-center p-2.5 grayscale group-hover:grayscale-0 transition-all">
                        {d.thumbnail ? (
                          <img src={d.thumbnail} alt={d.name} className="max-w-full max-h-full rounded-[5px] object-contain" />
                        ) : (
                          <span className="text-white/30 text-xs font-medium tabular-nums">
                            {d.width} × {d.height}
                          </span>
                        )}
                      </div>
                      <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium truncate text-white/85">{d.name}</div>
                          <div className="text-[11px] text-white/40">deleted {timeAgo(d.deletedAt ?? d.updatedAt)}</div>
                        </div>
                        <div className="flex gap-1 shrink-0">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 rounded-lg text-white/60 hover:bg-white/10 hover:text-white"
                            onClick={() => void doRestore(d.id, d.name)}
                            aria-label={`Restore ${d.name}`}
                            title="Restore"
                          >
                            <RotateCcw size={14} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 rounded-lg text-white/60 hover:bg-red-500/15 hover:text-red-400"
                            onClick={() => void doDeleteForever(d.id, d.name)}
                            aria-label={`Delete ${d.name} forever`}
                            title="Delete forever"
                          >
                            <Trash2 size={14} />
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </main>
      </div>

      {/* ── Create a design quick picker ── */}
      <Dialog open={createMenuOpen} onOpenChange={setCreateMenuOpen}>
        <DialogContent className="rounded-2xl sm:max-w-md bg-[#161820] border-white/10 text-white">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Create a design</DialogTitle>
            <DialogDescription className="text-white/50 text-xs">Choose a canvas format or enter custom dimensions.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-1.5">
            {QUICK_PRESETS.map((preset) => (
              <button
                key={preset.id}
                onClick={() => {
                  setCreateMenuOpen(false)
                  void startBlank(preset.width, preset.height, preset.label)
                }}
                disabled={creating}
                className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.08] hover:border-[#7630D7]/50 px-3 py-2.5 text-left transition-colors"
              >
                <span className={cn('h-8 w-8 rounded-lg bg-gradient-to-br flex items-center justify-center shrink-0', preset.tint)}>
                  <preset.icon size={16} />
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-white/90">{preset.label}</div>
                  <div className="text-[11px] text-white/45 tabular-nums">{preset.short} px</div>
                </div>
                <ArrowRight size={14} className="text-white/35" />
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 pt-1">
            <Button
              variant="outline"
              className="flex-1 rounded-xl border-white/15 bg-transparent text-white hover:bg-white/10 hover:text-white gap-1.5 text-xs h-9"
              onClick={() => {
                setCreateMenuOpen(false)
                setCustomOpen(true)
              }}
            >
              <SlidersHorizontal size={13} /> Custom size
            </Button>
            <Button
              variant="outline"
              className="flex-1 rounded-xl border-white/15 bg-transparent text-white hover:bg-white/10 hover:text-white gap-1.5 text-xs h-9"
              onClick={() => {
                setCreateMenuOpen(false)
                setSizesOpen(true)
                setSizeQuery('')
              }}
            >
              <Maximize size={13} /> All 60+ sizes
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Help & shortcuts modal ── */}
      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="rounded-2xl sm:max-w-md bg-[#161820] border-white/10 text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CircleHelp size={18} className="text-[#02C0CC]" /> Shortcuts &amp; tips
            </DialogTitle>
            <DialogDescription className="text-white/50">Keyboard shortcuts for fast editing.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5 max-h-[60vh] overflow-y-auto cv-scroll-dark">
            {[
              ['⌘Z / ⌘⇧Z', 'Undo / redo'],
              ['⌘V', 'Paste from Canva or clipboard'],
              ['⌘D', 'Duplicate selection'],
              ['⌘G / ⌘⇧G', 'Group / ungroup'],
              ['⌘A', 'Select all'],
              ['⌘L', 'Lock / unlock'],
              ['⇧R', 'Show / hide rulers'],
              ['V', 'Select tool'],
              ['Delete', 'Delete selection'],
              ['Space + drag', 'Pan the canvas'],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between py-1.5 text-[12.5px] border-b border-white/[0.06] last:border-0">
                <span className="text-white/75">{v}</span>
                <kbd className="text-[11px] font-semibold bg-white/[0.08] border border-white/10 rounded-md px-2 py-0.5">{k}</kbd>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Custom size dialog ── */}
      <Dialog open={customOpen} onOpenChange={setCustomOpen}>
        <DialogContent className="rounded-2xl sm:max-w-sm bg-[#161820] border-white/10 text-white">
          <DialogHeader>
            <DialogTitle>Custom size</DialogTitle>
            <DialogDescription className="text-white/50">Choose any pixel dimensions (40–8000 px).</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-white/70" htmlFor="custom-w">Width (px)</label>
              <Input id="custom-w" type="number" min={40} max={8000} value={customW} onChange={(e) => setCustomW(e.target.value)} className="mt-1 bg-white/[0.06] border-white/10 text-white [color-scheme:dark]" />
            </div>
            <div>
              <label className="text-xs font-semibold text-white/70" htmlFor="custom-h">Height (px)</label>
              <Input id="custom-h" type="number" min={40} max={8000} value={customH} onChange={(e) => setCustomH(e.target.value)} className="mt-1 bg-white/[0.06] border-white/10 text-white [color-scheme:dark]" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="border-white/15 bg-transparent text-white hover:bg-white/10 hover:text-white" onClick={() => setCustomOpen(false)}>Cancel</Button>
            <Button
              className="btn-cv"
              onClick={() => {
                const w = parseInt(customW, 10)
                const h = parseInt(customH, 10)
                if (!Number.isFinite(w) || !Number.isFinite(h) || w < 40 || h < 40 || w > 8000 || h > 8000) {
                  toast({ title: 'Size must be between 40 and 8000 px', variant: 'destructive' })
                  return
                }
                setCustomOpen(false)
                void startBlank(w, h)
              }}
            >
              Create design
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── All design sizes modal ── */}
      <Dialog open={sizesOpen} onOpenChange={setSizesOpen}>
        <DialogContent className="rounded-2xl sm:max-w-2xl bg-[#161820] border-white/10 text-white">
          <DialogHeader>
            <DialogTitle>All design sizes</DialogTitle>
            <DialogDescription className="text-white/50">
              {PRESET_GROUPS.reduce((n, g) => n + g.presets.length, 0)} presets across five categories, or{' '}
              <button className="text-[#A78BFA] underline" onClick={() => { setSizesOpen(false); setCustomOpen(true) }}>
                create a custom size
              </button>
              .
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2 h-10 rounded-xl bg-white/[0.06] border border-white/10 px-3">
            <Search size={15} className="text-white/40 shrink-0" />
            <input
              value={sizeQuery}
              onChange={(e) => setSizeQuery(e.target.value)}
              className="bg-transparent outline-none text-sm text-white w-full placeholder:text-white/35"
              placeholder="Search sizes — try “A4”, “presentation”, “story”…"
              aria-label="Search design sizes"
            />
          </div>
          <div className="max-h-[52vh] overflow-y-auto cv-scroll pr-1 -mr-1">
            {PRESET_GROUPS.map((group) => {
              const q = sizeQuery.trim().toLowerCase()
              const presets = q
                ? group.presets.filter((p) => p.name.toLowerCase().includes(q) || p.hint.toLowerCase().includes(q))
                : group.presets
              if (!presets.length) return null
              const Icon = GROUP_ICONS[group.id] ?? Square
              return (
                <div key={group.id} className="mb-4 last:mb-0">
                  <h4 className="flex items-center gap-1.5 text-[11px] font-bold text-white/45 uppercase tracking-wide mb-2">
                    <Icon size={12} /> {group.label}
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {presets.map((p: SizePreset) => (
                      <button
                        key={group.id + p.name}
                        onClick={() => {
                          setSizesOpen(false)
                          void startBlank(p.width, p.height, p.name)
                        }}
                        disabled={creating}
                        className="flex flex-col items-start gap-0.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 hover:border-[#7630D7]/60 hover:bg-[#7630D7]/10 transition-all text-left disabled:opacity-50"
                        aria-label={`Create ${p.name} (${p.hint})`}
                      >
                        <span className="text-[12px] font-semibold text-white/90 truncate w-full">{p.name}</span>
                        <span className="text-[10.5px] text-white/40">{p.hint}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── CSV bulk fill modal ── */}
      <Dialog open={!!csvTarget} onOpenChange={(open) => { if (!open) setCsvTarget(null) }}>
        <DialogContent className="rounded-2xl sm:max-w-md bg-[#161820] border-white/10 text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileSpreadsheet size={16} className="text-[#02C0CC]" /> Bulk-fill “{csvTarget?.name}”
            </DialogTitle>
            <DialogDescription className="text-white/50">
              Upload a CSV whose header row names the template fields (up to 100 rows).
            </DialogDescription>
          </DialogHeader>
          {csvTarget?.fields?.length ? (
            <>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="text-[11px] font-bold text-white/45 uppercase tracking-wide mb-1.5">Expected columns</div>
                <div className="flex gap-1.5 flex-wrap">
                  {csvTarget.fields.map((f) => (
                    <code key={f.key} className="text-[11px] px-2 py-0.5 rounded-md bg-[#02C0CC]/10 border border-[#02C0CC]/25 text-[#7DE9E1]">{f.key}</code>
                  ))}
                </div>
                <button
                  className="mt-2 text-[11px] text-[#A78BFA] hover:underline"
                  onClick={() => {
                    const header = csvTarget.fields!.map((f) => f.key).join(',')
                    const sample = csvTarget.fields!.map((f) => f.example.replace(/[,"\n]/g, ' ')).join(',')
                    setCsvText(`${header}\n${sample}\n`)
                  }}
                >
                  Insert a sample CSV
                </button>
              </div>
              <input
                type="file"
                accept=".csv,text/csv"
                className="block w-full text-sm text-white/70 file:mr-3 file:rounded-lg file:border-0 file:bg-[#7630D7] file:px-3 file:py-1.5 file:text-white file:text-xs file:font-semibold cursor-pointer"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (file) setCsvText(await file.text())
                  e.target.value = ''
                }}
                aria-label="Upload CSV file"
              />
              <textarea
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                rows={4}
                className="w-full rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2 text-[12px] font-mono text-white outline-none focus:border-[#7630D7] placeholder:text-white/30"
                placeholder={'…or paste CSV here'}
                aria-label="CSV content"
              />
              {csvParsed && 'error' in csvParsed && csvParsed.error ? (
                <p className="text-[12px] text-red-300">{csvParsed.error}</p>
              ) : csvParsed ? (
                <p className="text-[12px] text-white/60">
                  {csvParsed.rows.length} row{csvParsed.rows.length === 1 ? '' : 's'} detected
                  {csvParsed.missing.length > 0 && (
                    <span className="text-amber-300"> · missing columns: {csvParsed.missing.join(', ')}</span>
                  )}
                </p>
              ) : null}
            </>
          ) : null}
          <DialogFooter>
            <Button variant="outline" className="border-white/15 bg-transparent text-white hover:bg-white/10 hover:text-white" onClick={() => setCsvTarget(null)}>Cancel</Button>
            <Button className="btn-cv" disabled={!csvParsed?.rows.length || csvBusy} onClick={() => void generateCsvDesigns()}>
              {csvBusy ? <Loader2 size={14} className="animate-spin" /> : <FileSpreadsheet size={14} />}
              Generate {Math.min(csvParsed?.rows.length ?? 0, 100)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Rename dialog ── */}
      <Dialog open={!!renameTarget} onOpenChange={(open) => !open && setRenameTarget(null)}>
        <DialogContent className="rounded-2xl sm:max-w-sm bg-[#161820] border-white/10 text-white">
          <DialogHeader>
            <DialogTitle>Rename design</DialogTitle>
          </DialogHeader>
          <Input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} autoFocus onKeyDown={(e) => e.key === 'Enter' && void doRename()} className="bg-white/[0.06] border-white/10 text-white" />
          <DialogFooter>
            <Button variant="outline" className="border-white/15 bg-transparent text-white hover:bg-white/10 hover:text-white" onClick={() => setRenameTarget(null)}>Cancel</Button>
            <Button className="btn-cv" onClick={() => void doRename()}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Delete confirm dialog ── */}
      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="rounded-2xl sm:max-w-sm bg-[#161820] border-white/10 text-white">
          <DialogHeader>
            <DialogTitle>Move design to Trash?</DialogTitle>
            <DialogDescription className="text-white/50">
              You can restore it from Trash anytime or delete it permanently there.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" className="border-white/15 bg-transparent text-white hover:bg-white/10 hover:text-white" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => deleteTarget && void doDelete(deleteTarget)}>Move to Trash</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Folder create / rename dialog ── */}
      <Dialog open={!!folderDialog} onOpenChange={(open) => !open && setFolderDialog(null)}>
        <DialogContent className="rounded-2xl sm:max-w-sm bg-[#161820] border-white/10 text-white">
          <DialogHeader>
            <DialogTitle>{folderDialog?.mode === 'rename' ? 'Rename folder' : 'New folder'}</DialogTitle>
            {folderDialog?.mode === 'create' && (
              <DialogDescription className="text-white/50">
                Group related designs together. Deleting a folder keeps its designs intact.
              </DialogDescription>
            )}
          </DialogHeader>
          <Input
            value={folderValue}
            onChange={(e) => setFolderValue(e.target.value)}
            autoFocus
            maxLength={60}
            placeholder="Folder name"
            onKeyDown={(e) => e.key === 'Enter' && void doFolderSubmit()}
            className="bg-white/[0.06] border-white/10 text-white"
            aria-label="Folder name"
          />
          <DialogFooter>
            <Button variant="outline" className="border-white/15 bg-transparent text-white hover:bg-white/10 hover:text-white" onClick={() => setFolderDialog(null)}>Cancel</Button>
            <Button className="btn-cv" onClick={() => void doFolderSubmit()}>
              {folderDialog?.mode === 'rename' ? 'Save' : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Account & Profile dialogs ── */}
      <AuthDialog
        open={authOpen}
        onOpenChange={setAuthOpen}
        initialMode={authMode}
        onAuthed={() => {
          void refreshAuth()
          void refresh()
          void refreshFolders()
        }}
      />
      {user ? <ProfilePanel open={profileOpen} onOpenChange={setProfileOpen} user={user} /> : null}
    </div>
  )
}
