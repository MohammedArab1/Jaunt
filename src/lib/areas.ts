import type { Trip, TripIdea } from '@/types'
import { tripDestinations } from './tripDestinations'

/** A comfortable walking area: every stop is within this distance of every other. */
const CLUSTER_RADIUS_METERS = 1_200

export interface IdeaArea {
  key: string
  destinationId: string
  destinationName: string
  ideas: TripIdea[]
  label: string
  centralIdea: TripIdea
  center: { latitude: number; longitude: number }
  diameterMeters: number
}

export interface IdeaAreaGroups {
  areas: IdeaArea[]
  /** Located ideas that need a city before they can become a day. */
  needsCity: TripIdea[]
  /** Ideas without coordinates. */
  unlocated: TripIdea[]
}

interface Coordinates {
  latitude: number
  longitude: number
}

function ideaCoordinates(idea: TripIdea): Coordinates | null {
  if (
    typeof idea.latitude !== 'number' ||
    !Number.isFinite(idea.latitude) ||
    typeof idea.longitude !== 'number' ||
    !Number.isFinite(idea.longitude)
  ) {
    return null
  }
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

function clusterIdeas(ideas: TripIdea[]): TripIdea[][] {
  const remaining = ideas.toSorted((a, b) => a.createdAt - b.createdAt)
  const clusters: TripIdea[][] = []

  while (remaining.length > 0) {
    const seed = remaining.shift()
    if (!seed) break
    const cluster = [seed]
    let added = true

    while (added) {
      added = false
      let bestIndex = -1
      let bestSpread = Number.POSITIVE_INFINITY

      for (let index = 0; index < remaining.length; index += 1) {
        const candidate = remaining[index]
        let spread = 0
        for (const member of cluster) {
          spread = Math.max(spread, ideaDistance(candidate, member))
        }
        if (spread <= CLUSTER_RADIUS_METERS && spread < bestSpread) {
          bestSpread = spread
          bestIndex = index
        }
      }

      if (bestIndex >= 0) {
        const [candidate] = remaining.splice(bestIndex, 1)
        cluster.push(candidate)
        added = true
      }
    }

    clusters.push(cluster)
  }

  return clusters
}

function centralIdea(ideas: TripIdea[]): TripIdea {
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

function diameter(ideas: TripIdea[]): number {
  let longest = 0
  for (let first = 0; first < ideas.length; first += 1) {
    for (let second = first + 1; second < ideas.length; second += 1) {
      longest = Math.max(longest, ideaDistance(ideas[first], ideas[second]))
    }
  }
  return longest
}

function centerOf(ideas: TripIdea[]): Coordinates {
  const coordinates = ideas.map(ideaCoordinates).filter((value): value is Coordinates => value !== null)
  const count = Math.max(1, coordinates.length)
  return {
    latitude: coordinates.reduce((sum, value) => sum + value.latitude, 0) / count,
    longitude: coordinates.reduce((sum, value) => sum + value.longitude, 0) / count,
  }
}

/**
 * Group unplanned ideas into compact walking areas. The city is part of the
 * grouping key, so two places near each other across a border still stay in
 * their own trip legs.
 */
export function groupIdeasByArea(trip: Trip, ideas: TripIdea[]): IdeaAreaGroups {
  const destinations = tripDestinations(trip)
  const destinationById = new Map(destinations.map((destination) => [destination.id, destination]))
  const onlyDestination = destinations.length === 1 ? destinations[0] : undefined
  const byDestination = new Map<string, TripIdea[]>()
  const needsCity: TripIdea[] = []
  const unlocated: TripIdea[] = []

  for (const idea of ideas) {
    if (!ideaCoordinates(idea)) {
      unlocated.push(idea)
      continue
    }

    const destinationId =
      idea.destinationId && destinationById.has(idea.destinationId)
        ? idea.destinationId
        : onlyDestination?.id
    if (!destinationId) {
      needsCity.push(idea)
      continue
    }

    const list = byDestination.get(destinationId) ?? []
    list.push(idea)
    byDestination.set(destinationId, list)
  }

  const areas: IdeaArea[] = []
  for (const [destinationId, destinationIdeas] of byDestination) {
    const destination = destinationById.get(destinationId)
    if (!destination) continue
    for (const cluster of clusterIdeas(destinationIdeas)) {
      const central = centralIdea(cluster)
      const sorted = cluster.toSorted((a, b) => a.createdAt - b.createdAt)
      areas.push({
        key: `area:${destinationId}:${central.id}`,
        destinationId,
        destinationName: destination.name,
        ideas: sorted,
        label:
          sorted.length === 1
            ? central.name
            : `${central.name} + ${sorted.length - 1} nearby`,
        centralIdea: central,
        center: centerOf(cluster),
        diameterMeters: diameter(cluster),
      })
    }
  }

  areas.sort((a, b) => b.ideas.length - a.ideas.length || a.label.localeCompare(b.label))

  return { areas, needsCity, unlocated }
}

/** Nearest-neighbour order from the centre of an area. */
export function orderIdeasForRoute(ideas: TripIdea[]): TripIdea[] {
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

export function areaWalkLabel(area: IdeaArea): string {
  if (area.ideas.length === 1) return 'Single stop'
  const minutes = walkMinutes(area.diameterMeters)
  if (minutes === 0) return 'All in the same spot'
  return `All within ~${minutes} min walk`
}
