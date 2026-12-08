import type { Activity, Trip, TripIdea } from '@/types'
import { distanceMeters, type IdeaArea } from './areas'
import { eachDayKey, occursOn } from './dates'
import { TRIP_COLORS } from './palette'
import { transitionForDate, tripLegs } from './tripLegs'
import { tripDestinations } from './tripDestinations'

export type DraftPace = 'relaxed' | 'balanced' | 'packed'

export const DRAFT_PACES: Record<
  DraftPace,
  { label: string; description: string; maxStops: number }
> = {
  relaxed: { label: 'Relaxed', description: 'Up to 3 stops a day', maxStops: 3 },
  balanced: { label: 'Balanced', description: 'Up to 5 stops a day', maxStops: 5 },
  packed: { label: 'Packed', description: 'Up to 7 stops a day', maxStops: 7 },
}

export interface DraftAssignment {
  area: IdeaArea
  date: string
  ideas: TripIdea[]
}

export interface DraftSkip {
  area: IdeaArea
  reason: string
}

export interface TripDraft {
  assignments: DraftAssignment[]
  skipped: DraftSkip[]
  pace: DraftPace
  dayCount: number
  ideaCount: number
  blockedReason?: string
}

interface DayState {
  date: string
  existing: number
  drafted: number
  areas: number
  travel: boolean
}

function activityDistanceFromArea(activity: Activity, area: IdeaArea): number {
  if (typeof activity.latitude !== 'number' || typeof activity.longitude !== 'number') {
    return 0
  }
  return distanceMeters(area.center, {
    latitude: activity.latitude,
    longitude: activity.longitude,
  })
}

/**
 * Assign whole walking areas to days, one area per day where possible.
 * Existing plans are treated as fixed load and never moved.
 */
export function buildDraft(input: {
  trip: Trip
  areas: IdeaArea[]
  activities: Activity[]
  pace: DraftPace
}): TripDraft {
  const { trip, areas, activities, pace } = input
  const paceMeta = DRAFT_PACES[pace]
  const destinations = tripDestinations(trip)
  const tripDays = eachDayKey(trip.startDate, trip.endDate)

  if (destinations.length > 1 && !trip.legs?.length) {
    return {
      assignments: [],
      skipped: areas.map((area) => ({
        area,
        reason: 'Set city dates before drafting so days stay in the right city.',
      })),
      pace,
      dayCount: 0,
      ideaCount: 0,
      blockedReason: 'Add city dates in Where you’ll be before drafting a multi-city trip.',
    }
  }

  const existingCounts = new Map<string, number>()
  for (const date of tripDays) {
    existingCounts.set(
      date,
      activities.filter((activity) => occursOn(activity, date)).length,
    )
  }

  const legs = tripLegs(trip)
  const explicitLegs = Boolean(trip.legs?.length)
  const assignments: DraftAssignment[] = []
  const skipped: DraftSkip[] = []
  const dayStates = new Map<string, DayState>(
    tripDays.map((date) => [
      date,
      {
        date,
        existing: existingCounts.get(date) ?? 0,
        drafted: 0,
        areas: 0,
        travel: transitionForDate(trip, date) !== null,
      },
    ]),
  )

  const orderedAreas = areas.toSorted(
    (a, b) => b.ideas.length - a.ideas.length || a.label.localeCompare(b.label),
  )

  for (const area of orderedAreas) {
    const eligibleDays = (() => {
      if (!explicitLegs) return tripDays
      const cityLegs = legs.filter((leg) => leg.destinationId === area.destinationId)
      if (cityLegs.length === 0) return []
      return [...new Set(cityLegs.flatMap((leg) => eachDayKey(leg.startDate, leg.endDate)))]
    })()

    if (eligibleDays.length === 0) {
      skipped.push({
        area,
        reason: `Add dates for ${area.destinationName} before planning this area.`,
      })
      continue
    }

    const candidates = eligibleDays
      .map((date) => dayStates.get(date))
      .filter((day): day is DayState => Boolean(day))
      .filter((day) => day.existing + day.drafted + area.ideas.length <= paceMeta.maxStops)

    if (candidates.length === 0) {
      skipped.push({
        area,
        reason: `No room at ${paceMeta.label.toLowerCase()} pace.`,
      })
      continue
    }

    const best = candidates.toSorted((a, b) => {
      const score = (day: DayState) => {
        const anchors = activities.filter(
          (activity) =>
            occursOn(activity, day.date) &&
            typeof activity.latitude === 'number' &&
            typeof activity.longitude === 'number',
        )
        const anchorDistance = anchors.length
          ? Math.min(...anchors.map((activity) => activityDistanceFromArea(activity, area)))
          : 0
        return (
          day.areas * 1_000 +
          (day.existing + day.drafted) * 10 +
          (day.travel ? 30 : 0) +
          Math.min(10, anchorDistance / 1_000)
        )
      }
      return score(a) - score(b) || a.date.localeCompare(b.date)
    })[0]

    assignments.push({ area, date: best.date, ideas: area.ideas })
    best.drafted += area.ideas.length
    best.areas += 1
  }

  return {
    assignments,
    skipped,
    pace,
    dayCount: new Set(assignments.map((assignment) => assignment.date)).size,
    ideaCount: assignments.reduce((sum, assignment) => sum + assignment.ideas.length, 0),
  }
}

/** All draft ideas for one day, in a single nearest-neighbour order. */
export function draftIdeasForDate(draft: TripDraft, date: string): TripIdea[] {
  return draft.assignments
    .filter((assignment) => assignment.date === date)
    .flatMap((assignment) => assignment.ideas)
}

export function draftDayColors(draft: TripDraft | null): Map<string, string> {
  const dates = [...new Set((draft?.assignments ?? []).map((assignment) => assignment.date))].toSorted()
  return new Map(dates.map((date, index) => [date, TRIP_COLORS[index % TRIP_COLORS.length]]))
}
