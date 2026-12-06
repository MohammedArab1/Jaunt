let lastPointerOrigin: HTMLElement | null = null
let lastPointerAt = 0
let installed = false

/**
 * Remember the control that started the current pointer interaction. Some
 * mobile browsers (notably iOS Safari) do not focus buttons when tapped, so
 * `document.activeElement` is not enough to restore focus after closing a
 * sheet.
 */
export function installFocusOriginTracker() {
  if (installed || typeof document === 'undefined') return
  installed = true

  document.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      const trigger = target.closest<HTMLElement>(
        'button, a[href], [role="button"], input, select, textarea',
      )
      if (!trigger) return
      lastPointerOrigin = trigger
      lastPointerAt = Date.now()
    },
    true,
  )
}

/** The element focus should return to when an overlay closes. */
export function getFocusOrigin(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  const active = document.activeElement
  if (
    active instanceof HTMLElement &&
    active !== document.body &&
    active !== document.documentElement &&
    active.isConnected
  ) {
    return active
  }
  if (lastPointerOrigin?.isConnected && Date.now() - lastPointerAt < 5_000) {
    return lastPointerOrigin
  }
  return null
}

export function clearFocusOrigin() {
  lastPointerOrigin = null
}
