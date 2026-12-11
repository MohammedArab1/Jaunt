import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDays, Luggage, Plus, Settings2, Sun } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { useActivityViews } from '@/context/ActivityViews'
import { useKeyboardViewport } from '@/context/KeyboardViewportContext'
import { cn } from '@/lib/utils'

const HIDE_AFTER_PX = 28
const TOP_SNAP_PX = 8
const BOTTOM_SNAP_PX = 24
const HIDE_DELAY_MS = 120
const DIRECTION_EPSILON_PX = 0.5

const items = [
  { to: '/', label: 'Today', icon: Sun },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/trips', label: 'Trips', icon: Luggage },
  { to: '/settings', label: 'More', icon: Settings2 },
] as const

function NavItem({ to, label, icon: Icon }: (typeof items)[number]) {
  const { pathname } = useLocation()
  const active = to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`)

  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl transition-colors active:opacity-70',
        active ? 'text-coral' : 'text-muted hover:text-fg',
      )}
    >
      <Icon className={cn('h-[21px] w-[21px]')} strokeWidth={active ? 2.4 : 2} />
      <span className="text-[10px] font-extrabold uppercase tracking-[0.08em]">{label}</span>
    </Link>
  )
}

export function BottomNav() {
  const { openCreate } = useActivityViews()
  const { keyboardOpen } = useKeyboardViewport()
  const { pathname } = useLocation()
  const [hidden, setHidden] = useState(false)
  const hiddenRef = useRef(false)
  const anchorYRef = useRef(0)
  const lastYRef = useRef(0)
  const hideTimerRef = useRef<number | null>(null)
  const keyboardWasOpenRef = useRef(false)

  const setNavHidden = useCallback((next: boolean) => {
    if (hiddenRef.current === next) return
    hiddenRef.current = next
    setHidden(next)
  }, [])

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
  }, [])

  const showNav = useCallback(() => {
    clearHideTimer()
    setNavHidden(false)
  }, [clearHideTimer, setNavHidden])

  const scheduleHide = useCallback(() => {
    if (hideTimerRef.current !== null) return
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null
      anchorYRef.current = window.scrollY
      setNavHidden(true)
    }, HIDE_DELAY_MS)
  }, [setNavHidden])

  useEffect(() => {
    if (keyboardOpen) {
      clearHideTimer()
    } else if (keyboardWasOpenRef.current) {
      showNav()
      anchorYRef.current = window.scrollY
    }
    keyboardWasOpenRef.current = keyboardOpen
  }, [clearHideTimer, keyboardOpen, showNav])

  useEffect(() => {
    showNav()
    anchorYRef.current = window.scrollY
    lastYRef.current = window.scrollY
  }, [pathname, showNav])

  useEffect(() => {
    lastYRef.current = window.scrollY
    let frame = 0

    const update = () => {
      frame = 0
      const y = window.scrollY
      const step = y - lastYRef.current
      lastYRef.current = y

      if (y <= TOP_SNAP_PX) {
        anchorYRef.current = y
        showNav()
        return
      }

      const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
      if (y >= maxY - BOTTOM_SNAP_PX) {
        anchorYRef.current = y
        showNav()
        return
      }

      if (step > DIRECTION_EPSILON_PX) {
        // Any downward movement cancels a pending hide, so a fast scroll
        // settling or bouncing cannot flicker the bar. If the bar is already
        // hidden, bring it straight back instead of waiting for another full
        // threshold from the point where it disappeared.
        clearHideTimer()
        const delta = y - anchorYRef.current
        if (hiddenRef.current || delta >= HIDE_AFTER_PX) {
          anchorYRef.current = y
          showNav()
        }
        return
      }

      if (step < -DIRECTION_EPSILON_PX && !hiddenRef.current) {
        const delta = y - anchorYRef.current
        if (delta <= -HIDE_AFTER_PX) {
          scheduleHide()
        }
      }
    }

    const onScroll = () => {
      if (frame) return
      frame = window.requestAnimationFrame(update)
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (frame) window.cancelAnimationFrame(frame)
      clearHideTimer()
    }
  }, [clearHideTimer, scheduleHide, setNavHidden, showNav])

  const concealed = keyboardOpen || hidden

  return (
    <nav
      aria-label="Main navigation"
      aria-hidden={concealed || undefined}
      inert={concealed}
      className={cn(
        'fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.65rem)] z-40 transition-[transform,opacity] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] lg:hidden',
        concealed && 'pointer-events-none translate-y-[calc(100%+1.5rem)] opacity-0',
      )}
    >
      <div className="relative flex h-[68px] items-center gap-0.5 rounded-[27px] border border-fg/10 bg-surface/95 px-1.5 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.9)] backdrop-blur-xl">
        <NavItem {...items[0]} />
        <NavItem {...items[1]} />

        <div className="relative flex h-full w-[68px] shrink-0 items-center justify-center">
          <button
            type="button"
            onClick={() => openCreate()}
            aria-label="Add a plan"
            className="absolute -top-5 grid h-[58px] w-[58px] place-items-center rounded-full border-[5px] border-page bg-gradient-to-br from-coral to-violet text-ink shadow-[0_14px_30px_-8px_rgba(0,0,0,0.45)] transition active:scale-95"
          >
            <Plus className="h-6 w-6" strokeWidth={3} />
          </button>
        </div>

        <NavItem {...items[2]} />
        <NavItem {...items[3]} />
      </div>
    </nav>
  )
}
