interface OverlayEntry {
  id: string
  close: () => void
}

const entries: OverlayEntry[] = []
let nextId = 0
let suppressNextPop = 0
let installed = false

function install() {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('popstate', () => {
    if (suppressNextPop > 0) {
      suppressNextPop -= 1
      return
    }
    const top = entries[entries.length - 1]
    if (!top) return
    entries.pop()
    top.close()
  })
}

/**
 * Gives overlays a native-feeling Back behavior: opening one adds a history
 * entry, Back closes the topmost overlay, and closing it programmatically
 * removes that entry again.
 */
export function registerOverlay(close: () => void): () => void {
  install()
  const id = `jaunt-overlay-${nextId}`
  nextId += 1
  entries.push({ id, close })
  window.history.pushState({ ...(window.history.state ?? {}), __jauntOverlay: id }, '')

  return () => {
    const index = entries.findIndex((entry) => entry.id === id)
    if (index === -1) return
    entries.splice(index, 1)

    if (window.history.state?.__jauntOverlay === id) {
      suppressNextPop += 1
      window.history.back()
    }
  }
}
