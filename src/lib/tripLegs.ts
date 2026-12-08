import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import type { Trip, TripDestination, TripLeg } from '@/types'
import { eachDayKey } from './dates'
import { newId } from './id'
import { tripDestinations } from './tripDestinations'

/** Editable rows keep their dates as strings, including empty rows. */
export interface TripLegDraft {
  id: string
  destinationId: string
  startDate: string
  endDate: string
}

export interface TripTransition {
  from: TripLeg
  to: TripLeg
}

function isValidDayKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = parseISO(value)
  return !Number.isNaN(date.getTime()) && format(date, 'yyyy-MM-dd') === value
}

function sortLegs(legs: TripLeg[]): TripLeg[] {
  return legs.toSorted(
    (a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate),
  )
}

/**
 * The legs that define the trip. A single-city trip gets an implicit leg over
 * the whole trip, so existing trips need no extra input. Multi-city trips need
 * explicit legs before days can be attributed to a city.
 */
export function tripLegs(trip: Trip): TripLeg[] {
  const destinations = tripDestinations(trip)
  const destinationIds = new Set(destinations.map((destination) => destination.id))
  const explicit = (trip.legs ?? []).filter((leg) => destinationIds.has(leg.destinationId))
  if (explicit.length > 0) return sortLegs(explicit)
  if (destinations.length === 1) {
    return [
      {
        id: `implicit:${destinations[0].id}`,
        destinationId: destinations[0].id,
        startDate: trip.startDate,
        endDate: trip.endDate,
      },
    ]
  }
  return []
}

export function explicitTripLegs(trip: Trip): TripLeg[] {
  const destinations = tripDestinations(trip)
  const destinationIds = new Set(destinations.map((destination) => destination.id))
  return sortLegs((trip.legs ?? []).filter((leg) => destinationIds.has(leg.destinationId)))
}

export function legsForDate(trip: Trip, date: string): TripLeg[] {
  return tripLegs(trip).filter((leg) => leg.startDate <= date && leg.endDate >= date)
}

/** The arrival leg wins when a changeover day belongs to both legs. */
export function legForDate(trip: Trip, date: string): TripLeg | null {
  return legsForDate(trip, date).at(-1) ?? null
}

/**
 * A changeover day is either shared by two legs or is the first day of a later
 * leg. Those days are travel days and should not be filled automatically.
 */
export function transitionForDate(trip: Trip, date: string): TripTransition | null {
  const legs = legsForDate(trip, date)
  if (legs.length > 1) {
    return { from: legs[0], to: legs[legs.length - 1] }
  }

  const leg = legs[0]
  if (!leg) return null
  const all = tripLegs(trip)
  const index = all.findIndex((candidate) => candidate.id === leg.id)
  if (index > 0 && leg.startDate === date) {
    const previous = all[index - 1]
    const gap = differenceInCalendarDays(parseISO(date), parseISO(previous.endDate))
    if (gap === 1) return { from: previous, to: leg }
  }
  return null
}

export function legDestination(
  trip: Trip,
  leg: TripLeg | null | undefined,
): TripDestination | undefined {
  if (!leg) return undefined
  return tripDestinations(trip).find((destination) => destination.id === leg.destinationId)
}

export function legLabel(trip: Trip, leg: TripLeg): string {
  return legDestination(trip, leg)?.name ?? 'Unknown city'
}

export function legNights(leg: TripLeg): number {
  if (!isValidDayKey(leg.startDate) || !isValidDayKey(leg.endDate)) return 0
  return Math.max(0, differenceInCalendarDays(parseISO(leg.endDate), parseISO(leg.startDate)))
}

export function missingLegDestinations(trip: Trip): TripDestination[] {
  const destinations = tripDestinations(trip)
  if (destinations.length <= 1) return []
  const legDestinationIds = new Set(explicitTripLegs(trip).map((leg) => leg.destinationId))
  return destinations.filter((destination) => !legDestinationIds.has(destination.id))
}

/** Days inside the trip that no leg covers. Gaps are allowed, but worth surfacing. */
export function uncoveredTripDays(trip: Trip): string[] {
  const legs = tripLegs(trip)
  if (legs.length === 0) return []
  const covered = new Set(legs.flatMap((leg) => eachDayKey(leg.startDate, leg.endDate)))
  return eachDayKey(trip.startDate, trip.endDate).filter((date) => !covered.has(date))
}

export function legDraftsFromTrip(trip: Trip): TripLegDraft[] {
  const destinations = tripDestinations(trip)
  const destinationIds = new Set(destinations.map((destination) => destination.id))

  const withDrafts: TripLegDraft[] = (trip.legs ?? [])
    .filter((leg) => destinationIds.has(leg.destinationId))
    .map((leg) => ({ ...leg }))

  if (destinations.length > 1) {
    for (const destination of destinations) {
      if (!withDrafts.some((draft) => draft.destinationId === destination.id)) {
        withDrafts.push(emptyLegDraft(destination.id))
      }
    }
  }

  return sortDrafts(withDrafts)
}

/** Keep destination rows in sync while cities are added or removed in the form. */
export function syncLegDrafts(
  destinations: TripDestination[],
  drafts: TripLegDraft[],
): TripLegDraft[] {
  const destinationIds = new Set(destinations.map((destination) => destination.id))
  const next = drafts.filter((draft) => destinationIds.has(draft.destinationId))

  if (destinations.length > 1) {
    for (const destination of destinations) {
      if (!next.some((draft) => draft.destinationId === destination.id)) {
        next.push(emptyLegDraft(destination.id))
      }
    }
  }

  return sortDrafts(next)
}

export function emptyLegDraft(destinationId: string): TripLegDraft {
  return {
    id: newId(),
    destinationId,
    startDate: '',
    endDate: '',
  }
}

export function completeLegDrafts(drafts: TripLegDraft[]): TripLeg[] {
  return sortLegs(
    drafts
      .filter((draft) => draft.startDate && draft.endDate)
      .map((draft) => ({
        id: draft.id,
        destinationId: draft.destinationId,
        startDate: draft.startDate,
        endDate: draft.endDate,
      })),
  )
}

export function validateLegDrafts(
  drafts: TripLegDraft[],
  destinations: TripDestination[],
  tripStart: string,
  tripEnd: string,
): string | null {
  const destinationIds = new Set(destinations.map((destination) => destination.id))
  const complete: TripLegDraft[] = []

  for (const draft of drafts) {
    if (!draft.startDate && !draft.endDate) continue
    if (!destinationIds.has(draft.destinationId)) {
      return 'Choose a city for every stay.'
    }
    if (!draft.startDate || !draft.endDate) {
      return 'Every stay needs a first and last day.'
    }
    if (!isValidDayKey(draft.startDate) || !isValidDayKey(draft.endDate)) {
      return 'Pick valid dates for each stay.'
    }
    if (draft.endDate < draft.startDate) {
      return 'A stay cannot end before it starts.'
    }
    if (draft.startDate < tripStart || draft.endDate > tripEnd) {
      return 'City dates need to stay inside the trip dates.'
    }
    complete.push(draft)
  }

  const sorted = complete.toSorted((a, b) => a.startDate.localeCompare(b.startDate))
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index].startDate < sorted[index - 1].endDate) {
      return 'Two stays overlap. Only a changeover day can be shared.'
    }
  }

  return null
}

function sortDrafts(drafts: TripLegDraft[]): TripLegDraft[] {
  return drafts.toSorted((a, b) => {
    if (!a.startDate && b.startDate) return 1
    if (a.startDate && !b.startDate) return -1
    return a.startDate.localeCompare(b.startDate)
  })
}
