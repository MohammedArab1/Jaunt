import type { Activity, ActivityType, TripIdea } from '@/types'
import { ACTIVITY_TYPE_ORDER } from './activityMeta'

export interface IdeaGroup {
  type: ActivityType
  ideas: TripIdea[]
}

/** Ideas keep a stable order inside their type group, oldest first as a tiebreak. */
export function sortIdeas(ideas: TripIdea[]): TripIdea[] {
  return ideas.toSorted((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt)
}

/** Group by plan type so restaurants, shops, and sights each get their own list. */
export function groupIdeasByType(ideas: TripIdea[]): IdeaGroup[] {
  return ACTIVITY_TYPE_ORDER.map((type) => ({
    type,
    ideas: sortIdeas(ideas.filter((idea) => idea.type === type)),
  })).filter((group) => group.ideas.length > 0)
}

/** An idea counts as planned only while its plan still exists. */
export function plannedActivity(idea: TripIdea, activitiesById: Map<string, Activity>): Activity | null {
  if (!idea.activityId) return null
  return activitiesById.get(idea.activityId) ?? null
}
