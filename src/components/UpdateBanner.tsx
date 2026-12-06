import { useEffect, useRef } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { RefreshCw, X } from 'lucide-react'

export function UpdateBanner() {
  const registrationRef = useRef<ServiceWorkerRegistration | undefined>(undefined)
  const checkingRef = useRef(false)

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    immediate: true,
    onRegisteredSW: (_url, registration) => {
      registrationRef.current = registration
    },
  })

  useEffect(() => {
    const check = () => {
      if (!navigator.onLine || checkingRef.current || !registrationRef.current) return
      checkingRef.current = true
      void registrationRef.current
        .update()
        .catch(() => undefined)
        .finally(() => {
          checkingRef.current = false
        })
    }
    const checkWhenVisible = () => {
      if (document.visibilityState === 'visible') check()
    }

    const interval = window.setInterval(check, 15 * 60 * 1000)
    const initialCheck = window.setTimeout(check, 3_000)
    window.addEventListener('focus', check)
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', checkWhenVisible)

    return () => {
      window.clearInterval(interval)
      window.clearTimeout(initialCheck)
      window.removeEventListener('focus', check)
      window.removeEventListener('online', check)
      document.removeEventListener('visibilitychange', checkWhenVisible)
    }
  }, [])

  if (!needRefresh) return null

  return (
    <div className="fixed inset-x-4 top-[calc(env(safe-area-inset-top)+0.75rem)] z-[80] mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-fg/15 bg-surface-2/95 p-3 pl-4 shadow-2xl shadow-black/60 backdrop-blur-xl">
      <RefreshCw className="h-4 w-4 shrink-0 text-coral" />
      <p className="flex-1 text-sm font-bold text-fg">A fresh version of Jaunt is ready.</p>
      <button
        type="button"
        onClick={() => void updateServiceWorker(true)}
        className="rounded-full bg-coral px-4 py-2.5 text-xs font-extrabold text-ink"
      >
        Refresh
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:text-fg"
        aria-label="Dismiss update"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
