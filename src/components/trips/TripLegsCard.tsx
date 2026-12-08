import { CalendarDays, MapPin, Pencil, Route } from 'lucide-react'
import type { Trip } from '@/types'
import { compactDateRange } from '@/lib/dates'
import { hexAlpha, pluralize } from '@/lib/utils'
import {
  explicitTripLegs,
  legDestination,
  legNights,
  missingLegDestinations,
  uncoveredTripDays,
} from '@/lib/tripLegs'
import { tripDestinations } from '@/lib/tripDestinations'

interface TripLegsCardProps {
  trip: Trip
  onEdit: () => void
}

export function TripLegsCard({ trip, onEdit }: TripLegsCardProps) {
  const destinations = tripDestinations(trip)
  const legs = explicitTripLegs(trip)
  if (destinations.length <= 1 && legs.length === 0) return null

  const missing = missingLegDestinations(trip)
  const uncovered = legs.length > 0 ? uncoveredTripDays(trip).length : 0
  const hasDates = legs.length > 0

  return (
    <section className="mt-4 rounded-[26px] border border-fg/[0.09] bg-fg/[0.03] p-4">
      <div className="flex items-center gap-3.5">
        <span
          className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-fg/10"
          style={{ backgroundColor: hexAlpha(trip.color, 0.16), color: trip.color }}
        >
          <Route className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="eyebrow">Where you&apos;ll be</p>
          <p className="mt-0.5 font-display text-base font-extrabold tracking-[-0.02em] text-fg">
            {hasDates
              ? `${pluralize(destinations.length, 'city', 'cities')} · ${pluralize(legs.length, 'stay')}`
              : `${pluralize(destinations.length, 'city', 'cities')}, dates not set`}
          </p>
        </div>
        <button
          type="button"
          onClick={onEdit}
          aria-label="Edit where you'll be"
          className="btn-icon h-10 w-10 shrink-0"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
      </div>

      {hasDates ? (
        <div className="mt-3 space-y-1.5">
          {legs.map((leg) => {
            const destination = legDestination(trip, leg)
            const nights = legNights(leg)
            return (
              <div
                key={leg.id}
                className="flex items-center gap-2.5 rounded-xl border border-fg/[0.06] bg-fg/[0.02] px-3 py-2"
              >
                <MapPin className="h-3.5 w-3.5 shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate text-xs font-extrabold text-fg">
                  {destination?.name ?? 'Unknown city'}
                </span>
                <span className="shrink-0 text-[10px] font-bold text-muted">
                  {compactDateRange(leg.startDate, leg.endDate)}
                </span>
                <span className="w-14 shrink-0 text-right text-[9px] font-extrabold uppercase tracking-[0.06em] text-muted/55">
                  {nights === 0 ? 'Day trip' : pluralize(nights, 'night')}
                </span>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="mt-3 text-[11px] font-medium leading-relaxed text-muted">
          Add rough dates for each city so Jaunt knows where each day belongs. These are plans, not
          bookings.
        </p>
      )}

      {missing.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-bold text-sun">
          <CalendarDays className="h-3 w-3" />
          <span>
            {missing.map((destination) => destination.name).join(', ')}{' '}
            {missing.length === 1 ? 'needs dates' : 'need dates'}.
          </span>
          <button type="button" onClick={onEdit} className="underline underline-offset-2 hover:text-fg">
            Add them
          </button>
        </div>
      ) : null}

      {uncovered > 0 && missing.length === 0 ? (
        <p className="mt-2 text-[10px] font-semibold text-muted/60">
          {pluralize(uncovered, 'day')} not assigned to a city — those can stay free.
        </p>
      ) : null}
    </section>
  )
}
