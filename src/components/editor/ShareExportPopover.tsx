'use client'

import { useState } from 'react'
import {
  Share2,
  Download,
  FileImage,
  FileType2,
  Presentation,
  Link2,
  Copy,
  Check,
  Loader2,
  SlidersHorizontal,
  ChevronDown,
} from 'lucide-react'
import { useEditorStore } from '@/store/editor-store'
import { designShareUrl } from '@/lib/design-url'
import { captureStage, canvasBridge } from './canvas/canvas-bridge'
import { collectPluginElements, primePluginRenders } from '@/lib/plugins/renderer-cache'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { toast } from '@/hooks/use-toast'

function sanitizeFilename(name: string): string {
  return (name || 'canvix-design').trim().toLowerCase().replace(/[^a-z0-9-_ ]/g, '').replace(/\s+/g, '-') || 'canvix-design'
}

function triggerDownload(url: string, filename: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}

interface ShareExportPopoverProps {
  onOpenFullExport: () => void
}

export function ShareExportPopover({ onOpenFullExport }: ShareExportPopoverProps) {
  const designId = useEditorStore((s) => s.designId)
  const designName = useEditorStore((s) => s.designName)
  const pages = useEditorStore((s) => s.pages)
  const currentPage = useEditorStore((s) => s.currentPage)
  const readOnly = useEditorStore((s) => s.readOnly)

  const [open, setOpen] = useState(false)
  const [busyFormat, setBusyFormat] = useState<'png' | 'pdf' | 'pptx' | null>(null)
  const [copied, setCopied] = useState(false)

  const link = designId ? designShareUrl(designId) : ''
  const base = sanitizeFilename(designName)

  const copyLink = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      toast({ title: 'Share link copied' })
      setTimeout(() => setCopied(false), 1800)
    } catch {
      toast({ title: 'Could not copy link', description: link })
    }
  }

  const quickExport = async (format: 'png' | 'pdf' | 'pptx') => {
    if (busyFormat) return
    setBusyFormat(format)
    try {
      if (format === 'png') {
        const url = await captureStage({ pixelScale: 2, mimeType: 'image/png', quality: 0.94 })
        const suffix = pages.length > 1 ? `-page-${currentPage + 1}` : ''
        triggerDownload(url, `${base}${suffix}.png`)
        toast({ title: 'PNG downloaded (2× high-res)' })
        setOpen(false)
        return
      }
      if (format === 'pdf') {
        await primePluginRenders(collectPluginElements(pages), 'export')
        const { inlineMediaImages } = await import('@/lib/svg-export')
        const inlined = await inlineMediaImages(pages)
        const { exportDesignToPdf, downloadPdf } = await import('@/lib/pdf-export')
        const result = await exportDesignToPdf({
          designWidth: canvasBridge.pageWidth || 1080,
          designHeight: canvasBridge.pageHeight || 1080,
          pages: inlined,
          pixelScale: 2,
          title: designName,
        })
        downloadPdf(result, `${base}.pdf`)
        toast({
          title: `PDF downloaded (${result.pages} page${result.pages === 1 ? '' : 's'})`,
          description: 'Vector text with selectable copy.',
        })
        setOpen(false)
        return
      }
      if (format === 'pptx') {
        await primePluginRenders(collectPluginElements(pages), 'export')
        const { inlineMediaImages } = await import('@/lib/svg-export')
        const inlined = await inlineMediaImages(pages)
        const { exportDesignToPptx, downloadPptx } = await import('@/lib/pptx-export')
        const result = await exportDesignToPptx({
          designWidth: canvasBridge.pageWidth || 1080,
          designHeight: canvasBridge.pageHeight || 1080,
          pages: inlined,
          pixelScale: 2,
          title: designName,
        })
        downloadPptx(result, `${base}.pptx`)
        toast({
          title: `PPTX downloaded (${result.pages} slide${result.pages === 1 ? '' : 's'})`,
          description: 'Editable slides for PowerPoint, Keynote and Google Slides.',
        })
        setOpen(false)
      }
    } catch (err) {
      console.error('Quick export failed', err)
      toast({ title: `Could not export ${format.toUpperCase()}`, variant: 'destructive' })
    } finally {
      setBusyFormat(null)
    }
  }

  return (
    <Popover open={open} onOpenChange={(next) => !busyFormat && setOpen(next)}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          className="btn-cv-white h-8 px-3 sm:px-3.5 gap-1.5 text-xs font-semibold rounded-lg shadow-sm"
          aria-label="Share and export"
          data-testid="share-export-trigger"
        >
          <Share2 size={13} />
          <span>Share</span>
          <ChevronDown size={11} className="opacity-65 hidden sm:inline" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-[316px] rounded-2xl bg-[#181A22] border-white/12 text-white p-3.5 shadow-2xl shadow-black/60"
        data-testid="share-export-popover"
      >
        {/* Quick Export */}
        <div className="mb-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-white/45 flex items-center gap-1.5">
              <Download size={11} className="text-[#02C0CC]" /> Quick export
            </span>
            <span className="text-[10.5px] text-white/35 tabular-nums">
              {pages.length} page{pages.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {([
              { id: 'png', label: 'PNG', hint: '2× image', icon: FileImage },
              { id: 'pdf', label: 'PDF', hint: 'All pages', icon: FileType2 },
              { id: 'pptx', label: 'PPTX', hint: 'Slides', icon: Presentation },
            ] as const).map((item) => {
              const isBusy = busyFormat === item.id
              return (
                <button
                  key={item.id}
                  onClick={() => void quickExport(item.id)}
                  disabled={busyFormat !== null}
                  className="flex flex-col items-center justify-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-[#7630D7]/20 hover:border-[#7630D7]/60 py-2.5 px-2 transition-all disabled:opacity-50"
                  aria-label={`Export ${item.label}`}
                >
                  {isBusy ? (
                    <Loader2 size={16} className="animate-spin text-[#02C0CC]" />
                  ) : (
                    <item.icon size={16} className="text-[#C4B5FD]" />
                  )}
                  <span className="text-xs font-semibold text-white">{item.label}</span>
                  <span className="text-[10px] text-white/45 leading-none">{item.hint}</span>
                </button>
              )
            })}
          </div>
          <button
            onClick={() => {
              setOpen(false)
              onOpenFullExport()
            }}
            disabled={busyFormat !== null}
            className="mt-2 w-full h-8 rounded-lg border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] text-xs font-medium text-white/75 hover:text-white flex items-center justify-center gap-1.5 transition-colors"
          >
            <SlidersHorizontal size={12} /> More export options (SVG, JPG, Video, GIF)…
          </button>
        </div>

        {/* Share Link */}
        <div className="pt-3 border-t border-white/[0.08]">
          <div className="text-[11px] font-bold uppercase tracking-wider text-white/45 mb-2 flex items-center gap-1.5">
            <Link2 size={11} className="text-[#A78BFA]" /> Design link
          </div>
          <div className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] pl-2.5 pr-1 py-1">
            <input
              readOnly
              value={link}
              className="flex-1 min-w-0 bg-transparent outline-none text-[11.5px] text-white/75 truncate"
              aria-label="Share link"
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button
              size="sm"
              className="btn-cv h-7 px-2.5 text-[11.5px] rounded-lg gap-1 shrink-0"
              onClick={() => void copyLink()}
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <p className="mt-2 text-[10.5px] text-white/40 leading-relaxed">
            {readOnly
              ? 'Read-only view of another account’s design.'
              : 'Local-first link on this Canvix server. Owned designs open read-only for other accounts.'}
          </p>
        </div>
      </PopoverContent>
    </Popover>
  )
}
