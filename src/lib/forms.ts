/** Focus and reveal a form control after a validation error. */
export function focusField(id: string) {
  if (typeof window === 'undefined') return
  window.requestAnimationFrame(() => {
    const element = document.getElementById(id)
    if (!(element instanceof HTMLElement)) return
    element.scrollIntoView({ block: 'center', behavior: 'smooth' })
    element.focus({ preventScroll: true })
  })
}
