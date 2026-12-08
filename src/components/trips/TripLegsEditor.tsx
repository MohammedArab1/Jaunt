import { CalendarDays, ChevronDown, MapPin, Plus, X } from 'lucide-react'
import type { TripDestination } from '@/types'
import { compactDateRange, formatDay } from '@/lib/dates'
import { emptyLegDraft, legNights, type TripLegDraft } from '@/lib/tripLegs'
import { pluralize } from '@/lib/utils'
import { DateInput } from '@/components/ui/DateInput'

interface TripLegsEditorProps {
  idPrefix: string
  destinations: TripDestination[]
  tripStart: string
  tripEnd: string
  drafts: TripLegDraft[]
  onChange: (drafts: TripLegDraft[]) => void
}

export function TripLegsEditor({
  idPrefix,
  destinations,
  tripStart,
  tripEnd,
  drafts,
  onChange,
}: TripLegsEditorProps) {
  const update = (id: string, patch: Partial<TripLegDraft>) => {
    onChange(
      drafts.map((draft) => {
        if (draft.id !== id) return draft
        const next = { ...draft, ...patch }
        if (next.startDate && next.endDate && next.endDate < next.startDate) {
          next.endDate = next.startDate
        }
        return next
      }),
    )
  }

  const addStay = () => {
    const used = new Set(drafts.map((draft) => draft.destinationId))
    const destinationId = destinations.find((destination) => !used.has(destination.id))?.id ?? destinations[0]?.id
    if (!destinationId) return
    onChange([...drafts, emptyLegDraft(destinationId)])
  }

  if (destinations.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-fg/10 px-3.5 py-3 text-xs font-medium text-muted">
        Add a city first, then choose which days you&apos;ll be there.
      </p>
    )
  }

  return (
    <div className="space-y-3">
      {drafts.map((draft, index) => {
        const destination = destinations.find((item) => item.id === draft.destinationId)
        const complete = Boolean(draft.startDate && draft.endDate)
        const nights = complete ? legNights(draft) : 0
        const rangeLabel =
          complete && draft.endDate >= draft.startDate
            ? compactDateRange(draft.startDate, draft.endDate)
            : null
        return (
          <div
            key={draft.id}
            className="rounded-[22px] border border-fg/[0.09] bg-fg/[0.025] p-3.5"
          >
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <MapPin className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                <select
                  aria-label={`City for stay ${index + 1}`}
                  value={draft.destinationId}
                  onChange={(event) => update(draft.id, { destinationId: event.target.value })}
                  className="field h-10 appearance-none pl-9 pr-9 text-sm font-extrabold"
                >
                  {destinations.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                      {option.country ? `, ${option.country}` : ''}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              </div>
              <button
                type="button"
                onClick={() => onChange(drafts.filter((item) => item.id !== draft.id))}
                aria-label={`Remove ${destination?.name ?? 'city'} stay ${index + 1}`}
                className="btn-icon h-10 w-10 shrink-0 border-fg/10 text-muted hover:text-punch"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <label className="min-w-0">
                <span className="mb-1 block text-[9px] font-extrabold uppercase tracking-[0.12em] text-muted/60">
                  First day
                </span>
                <DateInput
                  id={`${idPrefix}-leg-${draft.id}-start`}
                  ariaLabel={`${destination?.name ?? 'City'} first day`}
                  value={draft.startDate}
                  min={tripStart}
                  max={tripEnd}
                  onChange={(value) => update(draft.id, { startDate: value })}
                />
              </label>
              <label className="min-w-0">
                <span className="mb-1 block text-[9px] font-extrabold uppercase tracking-[0.12em] text-muted/60">
                  Last day
                </span>
                <DateInput
                  id={`${idPrefix}-leg-${draft.id}-end`}
                  ariaLabel={`${destination?.name ?? 'City'} last day`}
                  value={draft.endDate}
                  min={draft.startDate || tripStart}
                  max={tripEnd}
                  onChange={(value) => update(draft.id, { endDate: value })}
                />
              </label>
            </div>

            <div className="mt-2 flex min-h-4 items-center gap-1.5 text-[10px] font-bold text-muted/60">
              {rangeLabel ? (
                <>
                  <CalendarDays className="h-3 w-3" />
                  <span>
                    {rangeLabel} · {nights === 0 ? 'day trip' : pluralize(nights, 'night')}
                  </span>
                </>
              ) : draft.startDate ? (
                <span>Pick the last day in {destination?.name ?? 'this city'}.</span>
              ) : (
                <span>Add dates when you know them — this is not a booking.</span>
              )}
            </div>
          </div>
        )
      })}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" onClick={addStay} className="btn btn-secondary h-10 px-3.5 text-[11px]">
          <Plus className="h-3.5 w-3.5" />
          Add a stay
        </button>
        <p className="text-[10px] font-medium leading-relaxed text-muted/60">
          A shared changeover day is treated as a travel day.
        </p>
      </div>

      {drafts.every((draft) => !draft.startDate || !draft.endDate) ? (
        <p className="text-[10px] font-medium leading-relaxed text-muted/60">
          {tripStart && tripEnd
            ? `City dates must stay between ${formatDay(tripStart, 'MMM d')} and ${formatDay(tripEnd, 'MMM d')}.`
            : 'Set the trip dates first.'}
        </p>
      ) : null}
    </div>
  )
}
