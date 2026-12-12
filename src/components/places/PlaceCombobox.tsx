import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { Check, Loader2, MapPin, X } from 'lucide-react'
import type { PlaceOption } from '@/types'
import { api, isNetworkError } from '@/lib/api'
import { findShortMapLink, parsePinnedPlace, type ParsedPinnedPlace } from '@/lib/placeLink'
import { cn, isImeComposing } from '@/lib/utils'

export interface PlaceValue {
  location: string
  latitude?: number
  longitude?: number
  placeId?: string
}

interface PlaceComboboxProps {
  id: string
  value: PlaceValue
  near?: { latitude?: number; longitude?: number }
  onChange: (value: PlaceValue) => void
}

function hasCoordinates(value: PlaceValue): boolean {
  return (
    typeof value.latitude === 'number' &&
    Number.isFinite(value.latitude) &&
    typeof value.longitude === 'number' &&
    Number.isFinite(value.longitude)
  )
}

export function PlaceCombobox({ id, value, near, onChange }: PlaceComboboxProps) {
  const [query, setQuery] = useState(value.location)
  const [options, setOptions] = useState<PlaceOption[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeIndex, setActiveIndex] = useState(-1)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const pinned = hasCoordinates(value)
  const nearLat = near?.latitude
  const nearLng = near?.longitude

  useEffect(() => {
    if (document.activeElement !== inputRef.current && inputRef.current?.value !== value.location) {
      setQuery(value.location)
    }
  }, [value.location])

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [])

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2 || (pinned && trimmed === value.location)) {
      setOptions([])
      setOpen(false)
      setLoading(false)
      setError(null)
      setActiveIndex(-1)
      return
    }

    let cancelled = false
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    setOpen(false)
    setActiveIndex(-1)

    const timer = window.setTimeout(async () => {
      try {
        const response = await api.places(
          trimmed,
          nearLat !== undefined && nearLng !== undefined
            ? { latitude: nearLat, longitude: nearLng }
            : undefined,
          controller.signal,
        )
        if (cancelled) return
        setOptions(response.results)
        setOpen(response.results.length > 0)
        if (response.results.length === 0) {
          setError('No places found. Keep the text as an address, or paste coordinates or a map link.')
        }
      } catch (cause) {
        if (cancelled) return
        setOptions([])
        setOpen(false)
        setError(
          isNetworkError(cause)
            ? 'Place search needs a connection. Keep the text as an address or paste coordinates or a map link.'
            : 'No place suggestions right now. Keep the text as an address or paste coordinates or a map link.',
        )
      } finally {
        if (!cancelled) setLoading(false)
      }
    }, 300)

    return () => {
      cancelled = true
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [nearLat, nearLng, pinned, query, value.location])

  const updateText = (next: string) => {
    setQuery(next)
    onChange({
      location: next,
      latitude: next === value.location ? value.latitude : undefined,
      longitude: next === value.location ? value.longitude : undefined,
      placeId: next === value.location ? value.placeId : undefined,
    })
  }

  const applyPinned = (parsed: ParsedPinnedPlace) => {
    setQuery(parsed.label)
    setOptions([])
    setOpen(false)
    setLoading(false)
    setError(null)
    setActiveIndex(-1)
    onChange({
      location: parsed.label,
      latitude: parsed.latitude,
      longitude: parsed.longitude,
      placeId: undefined,
    })
  }

  const handlePaste = async (event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData('text')
    const parsed = parsePinnedPlace(text)
    if (parsed) {
      event.preventDefault()
      applyPinned(parsed)
      return
    }

    const shortLink = findShortMapLink(text)
    if (!shortLink) return

    event.preventDefault()
    setLoading(true)
    setError(null)
    setOpen(false)
    try {
      const response = await api.resolveMapLink(shortLink)
      const resolved = parsePinnedPlace(response.url)
      if (resolved) {
        applyPinned(resolved)
      } else {
        setError('Could not read that map link. Open it and paste the full URL or coordinates.')
      }
    } catch {
      setError('Could not read that map link. Open it and paste the full URL or coordinates.')
    } finally {
      setLoading(false)
    }
  }

  const choose = (place: PlaceOption) => {
    setQuery(place.name)
    setOpen(false)
    setError(null)
    setActiveIndex(-1)
    onChange({
      location: place.name,
      latitude: place.latitude,
      longitude: place.longitude,
      placeId: place.id,
    })
    inputRef.current?.blur()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (!open) {
        setOpen(options.length > 0)
        return
      }
      if (options.length > 0) {
        setActiveIndex((index) => Math.min(options.length - 1, index + 1))
      }
      return
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => Math.max(-1, index - 1))
      return
    }

    if (event.key === 'Enter') {
      if (isImeComposing(event)) return
      if (open && activeIndex >= 0 && options[activeIndex]) {
        event.preventDefault()
        choose(options[activeIndex])
        return
      }
      const parsed = parsePinnedPlace(query)
      if (parsed) {
        event.preventDefault()
        applyPinned(parsed)
      }
      return
    }

    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        setActiveIndex(-1)
      }
      return
    }

    if (event.key === 'Tab') {
      setOpen(false)
      setActiveIndex(-1)
    }
  }

  return (
    <div ref={containerRef}>
      <div className="relative">
        <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
        <input
          ref={inputRef}
          id={id}
          value={query}
          onChange={(event) => updateText(event.target.value)}
          onPaste={handlePaste}
          onBlur={(event) => {
            const parsed = parsePinnedPlace(event.currentTarget.value)
            if (parsed) applyPinned(parsed)
          }}
          onFocus={() => {
            if (options.length > 0) setOpen(true)
          }}
          onKeyDown={handleKeyDown}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-options`}
          aria-autocomplete="list"
          aria-activedescendant={activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined}
          placeholder="Search a place, venue, or address"
          className="field pl-10 pr-10"
          autoComplete="off"
          spellCheck={false}
          maxLength={180}
        />
        {loading ? (
          <Loader2 className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted" />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('')
              setOptions([])
              setOpen(false)
              onChange({ location: '' })
              inputRef.current?.focus()
            }}
            aria-label="Clear place"
            className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-muted transition hover:bg-fg/[0.06] hover:text-fg"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      <p
        className={cn(
          'mt-1.5 flex items-center gap-1.5 text-[10px] font-semibold leading-relaxed',
          pinned ? 'text-mint' : 'text-muted/60',
        )}
      >
        {pinned ? (
          <>
            <Check className="h-3 w-3" strokeWidth={3} />
            Pinned to the map
          </>
        ) : (
          <>
            <MapPin className="h-3 w-3" />
            Search to pin, keep a rough address, or paste coordinates or a map link.
          </>
        )}
      </p>

      {error ? (
        <p role="status" className="mt-1 text-[10px] font-medium leading-relaxed text-sun">
          {error}
        </p>
      ) : null}

      {open && query.trim().length >= 2 ? (
        <div
          id={`${id}-options`}
          role="listbox"
          className="mt-1 max-h-64 overflow-y-auto rounded-2xl border border-fg/10 bg-ink-2 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.45)]"
        >
          {options.map((option, index) => (
            <button
              key={`${option.id}-${index}`}
              id={`${id}-option-${index}`}
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              onMouseEnter={() => setActiveIndex(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(option)}
              className={cn(
                'flex w-full items-start gap-2 px-3.5 py-2.5 text-left transition',
                index === activeIndex ? 'bg-coral/10' : 'hover:bg-fg/[0.04]',
              )}
            >
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm font-extrabold leading-snug text-fg">
                  {option.name}
                </span>
                {option.address ? (
                  <span className="mt-0.5 block break-words text-[10px] font-semibold leading-relaxed text-muted">
                    {option.address}
                  </span>
                ) : null}
              </span>
            </button>
          ))}

          <p className="border-t border-fg/[0.06] px-3.5 py-2 text-[9px] font-medium leading-relaxed text-muted/50">
            Search by Photon + Nominatim · OpenStreetMap contributors
          </p>
        </div>
      ) : null}
    </div>
  )
}
