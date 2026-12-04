import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { Ref } from 'react'
import { cn } from '@/lib/utils'

export interface TimeInputHandle {
  /** True when the native control holds a partial time, like an hour with no minute. */
  isIncomplete: () => boolean
  /** Clear both the visible value and any partially entered segments. */
  clear: () => void
}

interface TimeInputProps {
  id: string
  value: string
  onChange: (value: string) => void
  onIncompleteChange?: (incomplete: boolean) => void
  invalid?: boolean
  className?: string
  ref?: Ref<TimeInputHandle>
}

/**
 * A native time input with an honest empty state.
 *
 * WebKit renders an empty time input with a fake, greyed-out "12:30 PM", which
 * reads like a real value. When nothing is set we hide the native placeholder
 * and show our own "Set a time" label. The label hides on pointerdown, not
 * just focus, because WebKit can focus an inner time segment without firing
 * focus/focusin on the input; the label is also non-selectable so it cannot
 * swallow the interaction.
 *
 * A partly entered time keeps `value === ''`, so the form never sees it. The
 * native control reports it through `validity.badInput` instead; we surface
 * that on blur so a half-entered time cannot be saved silently.
 */
export function TimeInput({
  id,
  value,
  onChange,
  onIncompleteChange,
  invalid = false,
  className,
  ref,
}: TimeInputProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [focused, setFocused] = useState(false)

  useImperativeHandle(
    ref,
    () => ({
      isIncomplete: () => Boolean(inputRef.current?.validity.badInput),
      clear: () => {
        resetPartial(inputRef.current)
        onIncompleteChange?.(false)
      },
    }),
    [onIncompleteChange],
  )

  useEffect(() => {
    const input = inputRef.current
    if (input && document.activeElement !== input && input.value !== value) {
      input.value = value
    }
  }, [value])

  const empty = !value

  return (
    <div className="relative">
      <input
        ref={inputRef}
        id={id}
        type="time"
        defaultValue={value}
        aria-invalid={invalid || undefined}
        onChange={(event) => {
          onChange(event.target.value)
          if (event.target.value) onIncompleteChange?.(false)
        }}
        onFocus={() => setFocused(true)}
        onPointerDown={(event) => {
          // WebKit sometimes focuses an inner time segment without firing
          // focus/focusin on the input. Pointerdown always fires, so hide the
          // "Set a time" label here rather than waiting for focus.
          setFocused(true)
          // It can also stay stuck on a half-entered time: clicking back focuses
          // the field without entering its editor, so typing does nothing.
          // Start a clean edit when re-entering the field, but leave clicks
          // between segments alone once the user is already editing.
          if (document.activeElement !== event.currentTarget) resetPartial(event.currentTarget)
        }}
        onBlur={(event) => {
          setFocused(false)
          onIncompleteChange?.(event.currentTarget.validity.badInput)
        }}
        className={cn(
          'peer field min-w-0',
          empty && !focused && 'text-transparent focus:text-fg',
          invalid && 'border-punch/70 focus:border-punch',
          className,
        )}
      />
      {empty && !focused ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-4 flex select-none items-center text-[15px] font-medium text-muted/45 peer-focus:hidden"
        >
          Set a time
        </span>
      ) : null}
    </div>
  )
}

/**
 * WebKit keeps a partially typed time (and its badInput flag) when assigning ''
 * directly. Setting a complete value first resets the native control.
 */
function resetPartial(input: HTMLInputElement | null) {
  if (!input || input.value !== '' || !input.validity.badInput) return
  input.value = '00:00'
  input.value = ''
}
