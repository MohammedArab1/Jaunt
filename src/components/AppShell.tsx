import { useEffect, useRef } from 'react'
import { Outlet, useLocation, useNavigationType } from 'react-router-dom'
import { SideNav } from '@/components/nav/SideNav'
import { BottomNav } from '@/components/nav/BottomNav'
import { SyncBanner } from '@/components/sync/SyncBanner'
import { useAuth } from '@/context/AuthContext'
import { useSync } from '@/context/SyncContext'
import { cssVars } from '@/lib/utils'

const SCROLL_PREFIX = 'jaunt.scroll:'

function readScroll(key: string): number | null {
  try {
    const raw = window.sessionStorage.getItem(`${SCROLL_PREFIX}${key}`)
    if (raw === null) return null
    const value = Number(raw)
    return Number.isFinite(value) ? value : null
  } catch {
    return null
  }
}

function writeScroll(key: string, value: number) {
  try {
    window.sessionStorage.setItem(`${SCROLL_PREFIX}${key}`, String(Math.round(value)))
  } catch {
    // Private mode/storage failures should never break navigation.
  }
}

export function AppShell() {
  const { key, pathname } = useLocation()
  const navigationType = useNavigationType()
  const { mode } = useAuth()
  const { status, initialSync } = useSync()
  const restoringRef = useRef(false)
  const previousPathnameRef = useRef(pathname)
  const currentKeyRef = useRef(key)
  currentKeyRef.current = key

  const showSyncBanner =
    mode === 'account' && status !== 'idle' && !(status === 'syncing' && !initialSync)

  useEffect(() => {
    const saveScroll = () => writeScroll(currentKeyRef.current, window.scrollY)
    const saveWhenHidden = () => {
      if (document.visibilityState === 'hidden') saveScroll()
    }

    document.addEventListener('click', saveScroll, true)
    window.addEventListener('popstate', saveScroll)
    window.addEventListener('pagehide', saveScroll)
    document.addEventListener('visibilitychange', saveWhenHidden)

    return () => {
      document.removeEventListener('click', saveScroll, true)
      window.removeEventListener('popstate', saveScroll)
      window.removeEventListener('pagehide', saveScroll)
      document.removeEventListener('visibilitychange', saveWhenHidden)
    }
  }, [])

  useEffect(() => {
    const previousPathname = previousPathnameRef.current
    previousPathnameRef.current = pathname

    if (navigationType !== 'POP') {
      // Replacing search params (for example while picking a calendar day)
      // should not jump the page back to the top.
      if (navigationType === 'REPLACE' && pathname === previousPathname) return
      window.scrollTo({ top: 0, behavior: 'auto' })
      return
    }

    const target = readScroll(key) ?? 0
    restoringRef.current = true
    let attempts = 0
    let frame = 0

    const restore = () => {
      window.scrollTo({ top: target, behavior: 'auto' })
      attempts += 1
      if (attempts < 40 && Math.abs(window.scrollY - target) > 2) {
        frame = requestAnimationFrame(restore)
      } else {
        restoringRef.current = false
      }
    }

    frame = requestAnimationFrame(restore)
    const timeout = window.setTimeout(() => {
      restoringRef.current = false
    }, 700)

    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(timeout)
      restoringRef.current = false
    }
  }, [key, navigationType, pathname])

  return (
    <div className="relative min-h-dvh" style={showSyncBanner ? cssVars({ '--app-page-top': '1.25rem' }) : undefined}>
      <div className="app-ambient" aria-hidden />
      <SideNav />
      <main className="relative z-10 lg:pl-[264px]">
        <SyncBanner />
        <Outlet />
      </main>
      <BottomNav />
    </div>
  )
}
