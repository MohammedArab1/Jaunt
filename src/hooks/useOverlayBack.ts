import { useEffect, useRef } from 'react'
import { registerOverlay } from '@/lib/overlayHistory'

/** Close an open overlay when the browser/Android Back button is pressed. */
export function useOverlayBack(open: boolean, close: () => void) {
  const closeRef = useRef(close)
  closeRef.current = close

  useEffect(() => {
    if (!open) return

    // Deferring avoids a duplicate push/back pair in React StrictMode's
    // development effect cycle while still registering before the next frame.
    let unregister: (() => void) | undefined
    const timer = window.setTimeout(() => {
      unregister = registerOverlay(() => closeRef.current())
    }, 0)

    return () => {
      window.clearTimeout(timer)
      unregister?.()
    }
  }, [open])
}
