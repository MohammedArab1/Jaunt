import type { TripIdea } from '@/types'

export interface Coordinates {
  latitude: number
  longitude: number
}

export type LocatedIdea = TripIdea & Coordinates

export function hasCoordinates<T extends { latitude?: number; longitude?: number }>(
  value: T,
): value is T & Coordinates {
  return (
    typeof value.latitude === 'number' &&
    Number.isFinite(value.latitude) &&
    typeof value.longitude === 'number' &&
    Number.isFinite(value.longitude)
  )
}

export function isLocatedIdea(idea: TripIdea): idea is LocatedIdea {
  return hasCoordinates(idea)
}

export function ideaCoordinates(idea: TripIdea): Coordinates | null {
  if (!isLocatedIdea(idea)) return null
  return { latitude: idea.latitude, longitude: idea.longitude }
}

/** Great-circle distance in metres. Good enough for grouping, not routing. */
export function distanceMeters(a: Coordinates, b: Coordinates): number {
  const earthRadius = 6_371_000
  const toRadians = (value: number) => (value * Math.PI) / 180
  const lat1 = toRadians(a.latitude)
  const lat2 = toRadians(b.latitude)
  const deltaLat = toRadians(b.latitude - a.latitude)
  const deltaLng = toRadians(b.longitude - a.longitude)
  const sinLat = Math.sin(deltaLat / 2)
  const sinLng = Math.sin(deltaLng / 2)
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng
  return 2 * earthRadius * Math.asin(Math.min(1, Math.sqrt(h)))
}

function ideaDistance(a: TripIdea, b: TripIdea): number {
  const first = ideaCoordinates(a)
  const second = ideaCoordinates(b)
  if (!first || !second) return Number.POSITIVE_INFINITY
  return distanceMeters(first, second)
}

function centralIdea<T extends TripIdea>(ideas: T[]): T {
  if (ideas.length <= 1) return ideas[0]
  let best = ideas[0]
  let bestScore = Number.POSITIVE_INFINITY
  for (const candidate of ideas) {
    let score = 0
    for (const other of ideas) {
      if (other.id === candidate.id) continue
      score += ideaDistance(candidate, other)
    }
    if (score < bestScore) {
      bestScore = score
      best = candidate
    }
  }
  return best
}

/** Nearest-neighbour order from the centre of the selection. */
export function orderIdeasForRoute<T extends TripIdea>(ideas: T[]): T[] {
  if (ideas.length <= 1) return [...ideas]
  const remaining = [...ideas]
  const start = centralIdea(ideas)
  const startIndex = remaining.findIndex((idea) => idea.id === start.id)
  if (startIndex >= 0) remaining.splice(startIndex, 1)

  const ordered = [start]
  while (remaining.length > 0) {
    const last = ordered[ordered.length - 1]
    let bestIndex = 0
    let bestDistance = Number.POSITIVE_INFINITY
    for (let index = 0; index < remaining.length; index += 1) {
      const distance = ideaDistance(last, remaining[index])
      if (distance < bestDistance) {
        bestDistance = distance
        bestIndex = index
      }
    }
    const [next] = remaining.splice(bestIndex, 1)
    ordered.push(next)
  }

  return ordered
}

export function distanceBetweenIdeas(a: TripIdea, b: TripIdea): number {
  return ideaDistance(a, b)
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters)) return ''
  if (meters < 100) return 'a few steps'
  if (meters < 1_000) return `${Math.round(meters / 10) * 10} m`
  return `${(meters / 1_000).toFixed(1)} km`
}

export function walkMinutes(meters: number): number {
  if (meters <= 0) return 0
  return Math.max(1, Math.round((meters * 1.25) / 80))
}
