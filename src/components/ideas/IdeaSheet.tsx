import { useState } from 'react'
import { ChevronDown, Link2, Loader2, MapPin, StickyNote, Trash2 } from 'lucide-react'
import type { ActivityType, Trip, TripIdea } from '@/types'
import { ACTIVITY_TYPE_ORDER, activityMeta } from '@/lib/activityMeta'
import { deleteTripIdea, updateTripIdea } from '@/lib/repo'
import { tripDestinations } from '@/lib/tripDestinations'
import { cn, cssVars, getErrorMessage, hexAlpha, isImeComposing, normalizeUrl } from '@/lib/utils'
import { focusField } from '@/lib/forms'
import { useToast } from '@/context/ToastContext'
import { Sheet } from '@/components/ui/Sheet'
import { Field } from '@/components/ui/Field'
import { PlaceCombobox, type PlaceValue } from '@/components/places/PlaceCombobox'

interface IdeaSheetProps {
  idea: TripIdea
  trip: Trip
  onClose: () => void
}

export function IdeaSheet({ idea, trip, onClose }: IdeaSheetProps) {
  const { toast } = useToast()
  const [name, setName] = useState(idea.name)
  const [type, setType] = useState<ActivityType>(idea.type)
  const [place, setPlace] = useState<PlaceValue>({
    location: idea.location ?? '',
    latitude: idea.latitude,
    longitude: idea.longitude,
    placeId: idea.placeId,
  })
  const [destinationId, setDestinationId] = useState(idea.destinationId ?? '')
  const [url, setUrl] = useState(idea.url ?? '')
  const [notes, setNotes] = useState(idea.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [removeArmed, setRemoveArmed] = useState(false)

  const destinationOptions = tripDestinations(trip)
  const validDestinationId = destinationOptions.some((option) => option.id === destinationId)
    ? destinationId
    : ''
  const selectedDestination =
    destinationOptions.find((option) => option.id === validDestinationId) ??
    (destinationOptions.length === 1 ? destinationOptions[0] : undefined)
  const near =
    selectedDestination?.latitude !== undefined && selectedDestination.longitude !== undefined
      ? { latitude: selectedDestination.latitude, longitude: selectedDestination.longitude }
      : undefined

  const save = async () => {
    const trimmed = name.trim()
    if (!trimmed) {
      setError('Give this idea a name.')
      focusField('idea-name')
      return
    }

    const normalizedUrl = url.trim() ? normalizeUrl(url) : {}
    if (normalizedUrl.error) {
      setError(normalizedUrl.error)
      focusField('idea-url')
      return
    }

    setBusy(true)
    setError(null)
    try {
      await updateTripIdea({
        ...idea,
        name: trimmed,
        type,
        location: place.location.trim() || undefined,
        latitude: place.latitude,
        longitude: place.longitude,
        placeId: place.placeId,
        destinationId: validDestinationId || undefined,
        url: normalizedUrl.url,
        notes,
      })
      onClose()
    } catch (cause) {
      setError(getErrorMessage(cause))
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!removeArmed) {
      setRemoveArmed(true)
      return
    }

    setBusy(true)
    setError(null)
    try {
      await deleteTripIdea(idea.id)
      toast('Idea removed.', 'success')
      onClose()
    } catch (cause) {
      setError(getErrorMessage(cause))
      setBusy(false)
    }
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title="Edit idea"
      description="Change the details, or remove it from this trip."
      footer={
        <div className="flex gap-2.5">
          <button type="button" className="btn btn-secondary px-6" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary flex-1" onClick={() => void save()} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {busy ? 'Saving…' : 'Save idea'}
          </button>
        </div>
      }
    >
      <div className="space-y-6 pb-1">
        {error ? (
          <p
            className="rounded-xl border border-punch/20 bg-punch/10 px-3 py-2.5 text-xs font-bold leading-relaxed text-punch"
            role="alert"
          >
            {error}
          </p>
        ) : null}

        <Field label="What is it?" htmlFor="idea-name">
          <input
            id="idea-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || isImeComposing(event)) return
              event.preventDefault()
              void save()
            }}
            placeholder="A restaurant, a shop, a viewpoint…"
            className="field text-base font-bold"
            maxLength={120}
            autoComplete="off"
          />
        </Field>

        <div>
          <p className="field-label">Type</p>
          <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Idea type">
            {ACTIVITY_TYPE_ORDER.map((value) => {
              const meta = activityMeta(value)
              const Icon = meta.icon
              const selected = type === value
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setType(value)}
                  className={cn(
                    'flex min-w-0 flex-col items-center gap-1.5 rounded-2xl border px-1 py-2.5 text-[9px] font-extrabold uppercase tracking-[0.05em] transition-all',
                    selected
                      ? 'type-color-text'
                      : 'border-fg/[0.07] bg-fg/[0.03] text-muted hover:border-fg/15 hover:bg-fg/[0.05]',
                  )}
                  style={
                    selected
                      ? {
                          ...cssVars({ '--type-color': meta.color }),
                          borderColor: hexAlpha(meta.color, 0.65),
                          backgroundColor: hexAlpha(meta.color, 0.14),
                        }
                      : undefined
                  }
                >
                  <Icon className="h-[18px] w-[18px]" strokeWidth={selected ? 2.4 : 2} />
                  <span className="truncate">{meta.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        {destinationOptions.length > 0 ? (
          <Field label="Location" htmlFor="idea-destination">
            <div className="relative">
              <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <select
                id="idea-destination"
                value={validDestinationId}
                onChange={(event) => setDestinationId(event.target.value)}
                className="field appearance-none pl-10 pr-10"
              >
                <option value="">No location</option>
                {destinationOptions.map((destination) => (
                  <option key={destination.id} value={destination.id}>
                    {destination.name}
                    {destination.country ? `, ${destination.country}` : ''}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            </div>
          </Field>
        ) : null}

        <Field label="Address or place" htmlFor="idea-location">
          <PlaceCombobox id="idea-location" value={place} near={near} onChange={setPlace} />
        </Field>

        <Field label="Link" htmlFor="idea-url" icon={<Link2 className="h-3 w-3" />}>
          <input
            id="idea-url"
            type="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://…"
            className="field"
            maxLength={500}
          />
        </Field>

        <Field label="Notes" htmlFor="idea-notes" icon={<StickyNote className="h-3 w-3" />}>
          <textarea
            id="idea-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="What to order, when it is open, who recommended it…"
            className="field min-h-[96px] resize-y leading-relaxed"
            maxLength={2000}
          />
        </Field>

        <div className="rounded-2xl border border-punch/15 bg-punch/[0.04] p-3.5">
          <p className="text-xs font-bold text-fg">Remove this idea</p>
          <button
            type="button"
            onClick={() => void remove()}
            disabled={busy}
            className={cn(
              'mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-extrabold transition',
              removeArmed
                ? 'bg-punch text-ink hover:brightness-110'
                : 'border border-punch/25 text-punch hover:bg-punch/10',
            )}
          >
            <Trash2 className="h-3 w-3" />
            {removeArmed ? 'Tap again to remove' : 'Remove idea'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}
