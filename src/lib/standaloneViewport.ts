import { isStandalone } from '@/lib/utils'

/**
 * Installed PWAs can inherit a page zoom left behind by an earlier focus zoom
 * or a per-site zoom setting. Browser zoom is still preserved; the installed
 * app should always launch at 1:1 like a native app.
 */
export function lockStandaloneViewportZoom() {
  if (typeof window === 'undefined' || !isStandalone()) return
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
  if (!meta) return

  const content = meta.getAttribute('content') ?? ''
  if (/maximum-scale/i.test(content)) return
  meta.setAttribute('content', `${content}, maximum-scale=1.0`)
}
