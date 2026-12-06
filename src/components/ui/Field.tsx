import { useEffect, useId, useRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface FieldProps {
  label: string
  htmlFor?: string
  error?: string
  hint?: string
  icon?: ReactNode
  children: ReactNode
  className?: string
}

export function Field({ label, htmlFor, error, hint, icon, children, className }: FieldProps) {
  const generatedId = useId()
  const errorId = `${htmlFor ?? generatedId.replace(/:/g, '')}-error`
  const wrapperRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const control = wrapperRef.current?.querySelector<HTMLElement>('input, select, textarea')
    if (!control) return

    if (error) {
      control.setAttribute('aria-invalid', 'true')
      const ids = new Set(
        (control.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean),
      )
      ids.add(errorId)
      control.setAttribute('aria-describedby', [...ids].join(' '))
    } else {
      const previous = control.getAttribute('aria-describedby')
      if (previous) {
        const ids = previous.split(/\s+/).filter((id) => id !== errorId)
        if (ids.length) control.setAttribute('aria-describedby', ids.join(' '))
        else control.removeAttribute('aria-describedby')
      }
      if (control.getAttribute('aria-invalid') === 'true') control.removeAttribute('aria-invalid')
    }
  }, [error, errorId])

  return (
    <div ref={wrapperRef} className={cn('min-w-0', className)}>
      <label className="field-label" htmlFor={htmlFor}>
        {icon}
        {label}
      </label>
      {children}
      {error ? (
        <p id={errorId} aria-live="polite" className="mt-1.5 text-xs font-semibold text-punch">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-xs font-medium text-muted/70">{hint}</p>
      ) : null}
    </div>
  )
}
