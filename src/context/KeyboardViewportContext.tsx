import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

interface KeyboardViewportValue {
  keyboardOpen: boolean
}

const KeyboardViewportContext = createContext<KeyboardViewportValue>({
  keyboardOpen: false,
})

/**
 * Tracks the on-screen keyboard through the Visual Viewport API and exposes a
 * single source of truth for the shell, sheets, and toasts.
 *
 * Browsers do not expose a direct "keyboard is open" event, so we treat a
 * meaningful loss of visual-viewport height as the keyboard. The threshold
 * ignores ordinary browser-toolbar changes while still catching phone keyboards
 * in portrait and landscape.
 */
export function KeyboardViewportProvider({ children }: { children: ReactNode }) {
  const [keyboardOpen, setKeyboardOpen] = useState(false)
  const openRef = useRef(false)

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return

    const root = document.documentElement
    let frame = 0

    const apply = () => {
      const inset = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop))
      const height = Math.round(viewport.height)
      const offsetTop = Math.round(viewport.offsetTop)
      const isOpen = inset > 120

      root.style.setProperty('--keyboard-inset', `${inset}px`)
      root.style.setProperty('--app-vv-height', `${height}px`)
      root.style.setProperty('--app-vv-offset', `${offsetTop}px`)
      if (isOpen) root.setAttribute('data-keyboard', 'open')
      else root.removeAttribute('data-keyboard')

      if (openRef.current !== isOpen) {
        openRef.current = isOpen
        setKeyboardOpen(isOpen)
      }
    }

    const schedule = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(apply)
    }

    apply()
    viewport.addEventListener('resize', schedule)
    viewport.addEventListener('scroll', schedule)
    window.addEventListener('resize', schedule)
    window.addEventListener('orientationchange', schedule)
    document.addEventListener('focusin', schedule)
    document.addEventListener('focusout', schedule)

    return () => {
      window.cancelAnimationFrame(frame)
      viewport.removeEventListener('resize', schedule)
      viewport.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('orientationchange', schedule)
      document.removeEventListener('focusin', schedule)
      document.removeEventListener('focusout', schedule)
      root.removeAttribute('data-keyboard')
    }
  }, [])

  const value = useMemo(() => ({ keyboardOpen }), [keyboardOpen])

  return <KeyboardViewportContext.Provider value={value}>{children}</KeyboardViewportContext.Provider>
}

export function useKeyboardViewport(): KeyboardViewportValue {
  return useContext(KeyboardViewportContext)
}
