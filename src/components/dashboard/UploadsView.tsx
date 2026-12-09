'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Upload, ImageIcon, Film, Music, Trash2, Pencil, Plus, Loader2, Check, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/hooks/use-toast'
import {
  fetchLibrary,
  renameLibraryItem,
  removeLibraryItem,
  formatBytes,
  type LibraryItem,
} from '@/lib/media/library-client'
import { uploadImageToLibrary, probeImageSize } from '@/components/editor/add-element'
import { createImageElement, createPage, type PageData } from '@/lib/types'
import { cn } from '@/lib/utils'

interface UploadsViewProps {
  onCreateFromUpload: (opts: { name: string; width: number; height: number; pages: PageData[] }) => Promise<void>
}

export function UploadsView({ onCreateFromUpload }: UploadsViewProps) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [items, setItems] = useState<LibraryItem[] | null>(null)
  const [quota, setQuota] = useState<{ used: number; total: number } | null>(null)
  const [uploading, setUploading] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [filter, setFilter] = useState<'all' | 'image' | 'video' | 'audio'>('all')
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null)

  const refresh = useCallback(async () => {
    try {
      const lib = await fetchLibrary()
      setItems(lib.items)
      setQuota({ used: lib.usedBytes, total: lib.quotaBytes })
    } catch {
      setItems([])
    }
  }, [])

  useEffect(() => {
    void Promise.resolve().then(() => refresh())
  }, [refresh])

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length) return
    setUploading(true)
    let ok = 0
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) {
        toast({ title: 'Image uploads supported from Home', description: 'Upload audio or video directly inside the editor Uploads panel.' })
        continue
      }
      try {
        await uploadImageToLibrary(file)
        ok += 1
      } catch (err) {
        toast({
          title: `Could not upload ${file.name}`,
          description: err instanceof Error ? err.message.slice(0, 140) : undefined,
          variant: 'destructive',
        })
      }
    }
    setUploading(false)
    if (ok > 0) {
      toast({ title: `${ok} file${ok === 1 ? '' : 's'} uploaded to library` })
      await refresh()
    }
  }

  const openInDesign = async (item: LibraryItem) => {
    if (!item.mime.startsWith('image/')) return
    try {
      const { w, h } = await probeImageSize(`/api/media/${item.id}`)
      const maxEdge = 1920
      const scale = Math.min(1, maxEdge / Math.max(w, h, 1))
      const cw = Math.max(320, Math.round(w * scale))
      const ch = Math.max(320, Math.round(h * scale))
      const page = createPage()
      page.elements = [
        createImageElement(`/api/media/${item.id}`, w, h, {
          x: 0,
          y: 0,
          width: cw,
          height: ch,
        }),
      ]
      await onCreateFromUpload({
        name: (item.name || 'Uploaded image').replace(/\.[^.]+$/, ''),
        width: cw,
        height: ch,
        pages: [page],
      })
    } catch {
      toast({ title: 'Could not create design from image', variant: 'destructive' })
    }
  }

  const doRename = async () => {
    if (!renaming) return
    const { id, value } = renaming
    setRenaming(null)
    if (!value.trim()) return
    try {
      await renameLibraryItem(id, value.trim())
      await refresh()
    } catch {
      toast({ title: 'Could not rename file', variant: 'destructive' })
    }
  }

  const doRemove = async (item: LibraryItem) => {
    try {
      await removeLibraryItem(item.id)
      await refresh()
      toast({ title: 'Removed from library' })
    } catch {
      toast({ title: 'Could not remove file', variant: 'destructive' })
    }
  }

  const filtered = (items ?? []).filter((item) => {
    if (filter === 'all') return true
    return item.mime.startsWith(`${filter}/`)
  })

  const usedRatio = quota && quota.total > 0 ? Math.min(100, Math.round((quota.used / quota.total) * 100)) : 0

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Uploads</h1>
          <p className="text-sm text-white/50 mt-0.5">Your self-hosted media library, available in every design.</p>
        </div>
        <div className="flex items-center gap-3">
          {quota && (
            <div className="hidden sm:flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white/60">
              <span>{formatBytes(quota.used)} / {formatBytes(quota.total)}</span>
              <div className="w-16 h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div className="h-full rounded-full bg-gradient-to-r from-[#02C0CC] to-[#7630D7]" style={{ width: `${usedRatio}%` }} />
              </div>
            </div>
          )}
          <Button
            className="btn-cv h-9 px-4 gap-1.5 text-sm"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
          >
            {uploading ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
            Upload images
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleFiles(e.target.files)
              e.target.value = ''
            }}
          />
        </div>
      </div>

      {/* Filter pills */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {([
          { id: 'all', label: 'All files' },
          { id: 'image', label: 'Images' },
          { id: 'video', label: 'Videos' },
          { id: 'audio', label: 'Audio' },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setFilter(tab.id)}
            className={cn(
              'h-8 px-3.5 rounded-full text-xs font-semibold border transition-colors',
              filter === tab.id
                ? 'bg-[#7630D7] text-white border-transparent'
                : 'border-white/10 bg-white/[0.03] text-white/60 hover:text-white hover:border-white/25'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Dropzone + Grid */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragOver(false)
          void handleFiles(e.dataTransfer.files)
        }}
        className={cn(
          'rounded-2xl border transition-colors',
          dragOver
            ? 'border-[#02C0CC] bg-[#02C0CC]/10 p-4'
            : 'border-transparent'
        )}
      >
        {items === null ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i}>
                <div className="cv-skeleton aspect-[4/3] w-full" />
                <div className="cv-skeleton h-3 w-2/3 mt-2" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.02] p-12 text-center">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-brand-gradient-soft text-[#A78BFA] flex items-center justify-center">
              <ImageIcon size={22} />
            </div>
            <p className="mt-4 font-semibold text-white">No uploads yet</p>
            <p className="mt-1 text-sm text-white/45">
              Drag and drop images here, or click Upload images to store them in your local library.
            </p>
            <Button
              variant="outline"
              className="mt-4 rounded-xl border-white/15 bg-transparent text-white hover:bg-white/10 hover:text-white gap-1.5"
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={14} /> Choose images
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {filtered.map((item) => {
              const isImage = item.mime.startsWith('image/')
              const isVideo = item.mime.startsWith('video/')
              return (
                <div key={item.id} className="group rounded-xl border border-white/[0.08] bg-[#161820] overflow-hidden hover:border-white/20 transition-all">
                  <div className="relative aspect-[4/3] bg-[#0F1015] flex items-center justify-center overflow-hidden">
                    {isImage ? (
                      <img
                        src={`/api/media/${item.id}`}
                        alt={item.name ?? 'Uploaded image'}
                        className="w-full h-full object-contain p-1.5"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-white/40">
                        {isVideo ? <Film size={24} /> : <Music size={24} />}
                        <span className="text-[11px] uppercase font-semibold">{isVideo ? 'Video' : 'Audio'}</span>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5 p-2">
                      {isImage && (
                        <button
                          onClick={() => void openInDesign(item)}
                          className="h-8 px-2.5 rounded-lg bg-[#7630D7] hover:bg-[#8B5CF6] text-white text-xs font-semibold flex items-center gap-1 shadow"
                          title="Start a design with this image"
                        >
                          <Plus size={13} /> Design
                        </button>
                      )}
                      <button
                        onClick={() => setRenaming({ id: item.id, value: item.name ?? '' })}
                        className="h-8 w-8 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
                        title="Rename"
                        aria-label={`Rename ${item.name ?? 'file'}`}
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        onClick={() => void doRemove(item)}
                        className="h-8 w-8 rounded-lg bg-white/15 hover:bg-red-500/80 text-white flex items-center justify-center"
                        title="Remove from library"
                        aria-label={`Remove ${item.name ?? 'file'}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                  <div className="px-2.5 py-2">
                    {renaming?.id === item.id ? (
                      <div className="flex items-center gap-1">
                        <input
                          value={renaming.value}
                          onChange={(e) => setRenaming({ id: item.id, value: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void doRename()
                            if (e.key === 'Escape') setRenaming(null)
                          }}
                          autoFocus
                          className="flex-1 min-w-0 h-6 rounded bg-white/10 px-1.5 text-xs text-white outline-none border border-[#7630D7]"
                        />
                        <button onClick={() => void doRename()} className="text-[#02C0CC]" aria-label="Save name">
                          <Check size={13} />
                        </button>
                        <button onClick={() => setRenaming(null)} className="text-white/50" aria-label="Cancel rename">
                          <X size={13} />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="text-xs font-medium text-white/85 truncate">{item.name || 'Untitled file'}</div>
                        <div className="text-[11px] text-white/40">{formatBytes(item.size)}</div>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
