import { isStandalone } from '@/lib/utils'

const BASE_VIEWPORT = 'width=device-width, initial-scale=1.0, viewport-fit=cover'

/**
 * iOS can restore a page zoom left behind by an earlier focus zoom, or inherit
 * Safari's page-zoom setting for the site. When that happens the layout is wider
 * than the screen and the installed app has no browser chrome to zoom back out.
 *
 * Safari only re-evaluates the viewport when it changes, so briefly capping the
 * scale and then restoring the normal, user-zoomable viewport nudges it back to
 * 1:1. The cap is never left in place: pinch zoom must keep working.
 */
export function resetStandaloneViewportZoom() {
  if (typeof window === 'undefined' || !isStandalone()) return
  document.documentElement.setAttribute('data-standalone', 'true')

  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
  if (!meta) return

  let attempts = 0
  let timer = 0

  const reset = () => {
    window.clearTimeout(timer)
    const scale = window.visualViewport?.scale ?? 1

    if (scale <= 1.01 || attempts >= 3) {
      if (meta.getAttribute('content') !== BASE_VIEWPORT) {
        meta.setAttribute('content', BASE_VIEWPORT)
      }
      return
    }

    attempts += 1
    meta.setAttribute('content', `${BASE_VIEWPORT}, maximum-scale=1.0`)
    void document.documentElement.offsetHeight
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })

    window.requestAnimationFrame(() => {
      meta.setAttribute('content', BASE_VIEWPORT)
      timer = window.setTimeout(reset, 120)
    })
  }

  timer = window.setTimeout(reset, 250)

  const resetWhenVisible = () => {
    if (document.visibilityState === 'visible') timer = window.setTimeout(reset, 200)
  }
  document.addEventListener('visibilitychange', resetWhenVisible)
  window.addEventListener('pageshow', reset)
}
