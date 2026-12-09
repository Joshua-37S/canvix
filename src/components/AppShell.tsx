'use client'

import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'
import { useAppStore } from '@/store/app-store'
import { Landing } from '@/components/landing/Landing'
import { Dashboard } from '@/components/dashboard/Dashboard'
import { ErrorBoundary, DevCrashHook, DevCrashProbe } from '@/components/ErrorBoundary'
import { readDesignIdFromLocation, isDesignPath, replaceUrl } from '@/lib/design-url'

const Editor = dynamic(() => import('@/components/editor/Editor'), {
  ssr: false,
  loading: () => (
    <div className="h-screen w-full flex items-center justify-center bg-[#0F1015] text-white/80">
      <div className="flex flex-col items-center gap-3">
        <div className="h-9 w-9 rounded-full border-[3px] border-[#02C0CC] border-t-transparent animate-spin" />
        <p className="text-sm text-white/60 font-medium">Loading editor…</p>
      </div>
    </div>
  ),
})

/**
 * v0.5: collaboration deep links — /design/<id> (canonical, v0.11.4) or the
 * legacy /?design=<id> / /?d=<id> query forms open the editor directly.
 */
function DeepLinkHandler({ onSettled }: { onSettled?: () => void }) {
  useEffect(() => {
    try {
      const designId = readDesignIdFromLocation()
      if (!designId) {
        onSettled?.()
        return
      }
      const openEditor = useAppStore.getState().openEditor
      void fetch(`/api/designs/${encodeURIComponent(designId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((design) => {
          if (design && Array.isArray(design.pages)) {
            openEditor(design)
          } else if (isDesignPath()) {
            // /design/<unknown-id> — an honest reset to the workspace home
            // instead of a dead URL that renders nothing.
            replaceUrl('/')
            useAppStore.getState().goDashboard()
          }
        })
        .catch(() => {
          if (isDesignPath()) {
            replaceUrl('/')
            useAppStore.getState().goDashboard()
          }
        })
        .finally(() => {
          onSettled?.()
        })
    } catch {
      onSettled?.()
    }
  }, [onSettled])
  return null
}

/**
 * The single-page Canvix shell — shared by / (direct workspace home) and
 * /design/<id> (deep link). The view switch is client-side; the URL is
 * kept in sync by the app store (see src/store/app-store.ts).
 */
export function AppShell() {
  const view = useAppStore((s) => s.view)
  const [resolvingDeepLink, setResolvingDeepLink] = useState(() => {
    if (typeof window === 'undefined') return false
    return Boolean(readDesignIdFromLocation())
  })

  // v0.12.2 (H4): per-surface error boundaries — a render-time crash
  // in the editor (or dashboard) shows the recovery UI instead of a
  // white screen; “Back to dashboard” remounts the crashed surface.
  // The dev-only crash probe lives inside the editor boundary (the
  // e2e target); production builds compile it out entirely.
  if (view === 'editor') {
    return (
      <ErrorBoundary label="editor">
        <Editor />
        <DevCrashProbe />
      </ErrorBoundary>
    )
  }

  if (resolvingDeepLink) {
    return (
      <>
        <DeepLinkHandler onSettled={() => setResolvingDeepLink(false)} />
        <DevCrashHook />
        <div className="h-screen w-full flex items-center justify-center bg-[#0F1015] text-white/80">
          <div className="flex flex-col items-center gap-3">
            <div className="h-9 w-9 rounded-full border-[3px] border-[#02C0CC] border-t-transparent animate-spin" />
            <p className="text-sm text-white/60 font-medium">Opening design…</p>
          </div>
        </div>
      </>
    )
  }

  if (view === 'landing') {
    return (
      <>
        <DeepLinkHandler />
        <DevCrashHook />
        <Landing />
      </>
    )
  }

  return (
    <>
      <DeepLinkHandler />
      <DevCrashHook />
      <ErrorBoundary label="dashboard">
        <Dashboard />
      </ErrorBoundary>
    </>
  )
}
