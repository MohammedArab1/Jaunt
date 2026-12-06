import { isStandalone } from '@/lib/utils'

const STANDALONE_VIEWPORT =
  'width=device-width, initial-scale=1.0, viewport-fit=cover, maximum-scale=1.0, user-scalable=no'

/**
 * Installed PWAs can inherit a page zoom left behind by an earlier focus zoom
 * or a per-site zoom setting. Browser zoom is still preserved; the installed
 * app should always launch at 1:1 like a native app.
 *
 * The inline boot script in public/theme-init.js normally applies this before
 * first layout. This is the runtime fallback for browsers that skip it.
 */
export function lockStandaloneViewportZoom() {
  if (typeof window === 'undefined' || !isStandalone()) return
  document.documentElement.setAttribute('data-standalone', 'true')

  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
  if (!meta) return
  if (meta.getAttribute('content') !== STANDALONE_VIEWPORT) {
    meta.setAttribute('content', STANDALONE_VIEWPORT)
  }
}
