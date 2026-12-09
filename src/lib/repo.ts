import { db } from '@/db'
import type {
  Activity,
  Attachment,
  PackingItem,
  Profile,
  Trip,
  TripDestination,
  TripIdea,
} from '@/types'
import { newId } from './id'
import { PACKING_ESSENTIALS } from './packing'
import {
  activityEndDate,
  activityForDate,
  activityTimeRank,
  eachDayKey,
  occursOn,
  sortActivitiesByTime,
} from './dates'
import { emitLocalChange } from './syncBus'

function insertionIndex(siblings: Activity[], activity: Pick<Activity, 'startTime' | 'timeSlot'>): number {
  const target = activityTimeRank(activity)
  for (let index = 0; index < siblings.length; index += 1) {
    if (activityTimeRank(siblings[index]) > target) return index
  }
  return siblings.length
}

function activityDays(activity: Pick<Activity, 'date' | 'endDate'>): string[] {
  return eachDayKey(activity.date, activityEndDate(activity))
}

function hasTiming(activity: Pick<Activity, 'startTime' | 'timeSlot'>): boolean {
  return Boolean(activity.startTime || activity.timeSlot)
}

async function renumberDay(profileId: string, date: string): Promise<void> {
  const now = Date.now()
  const siblings = await db.activities.where('[profileId+date]').equals([profileId, date]).toArray()
  siblings.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt)
  await db.activities.bulkPut(
    siblings.map((activity, index) => ({ ...activity, sortOrder: index, dirty: true, updatedAt: now })),
  )
}

async function queueDeletion(
  profileId: string,
  entity: 'trip' | 'activity' | 'attachment' | 'packing' | 'idea',
  entityId: string,
): Promise<void> {
  const profile = await db.profiles.get(profileId)
  if (profile?.kind !== 'account') return
  await db.deletions.add({
    profileId,
    entity,
    entityId,
    deletedAt: Date.now(),
  })
}

/** A deleted plan sends its idea back to the pool instead of leaving a dead link. */
async function unlinkIdeasFromActivity(activityId: string): Promise<void> {
  const now = Date.now()
  await db.tripIdeas
    .where('activityId')
    .equals(activityId)
    .modify((idea) => {
      idea.activityId = undefined
      idea.dirty = true
      idea.updatedAt = now
    })
}

export async function createActivity(activity: Activity): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', db.activities, async () => {
    const siblings = await db.activities
      .where('[profileId+date]')
      .equals([activity.profileId, activity.date])
      .toArray()
    siblings.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt)

    const index = insertionIndex(siblings, activity)
    siblings.splice(index, 0, { ...activity, dirty: true, updatedAt: now })
    await db.activities.bulkPut(
      siblings.map((item, order) => ({ ...item, sortOrder: order, dirty: true, updatedAt: now })),
    )
  })

  if (hasTiming(activity)) {
    for (const day of activityDays(activity)) {
      await sortDayByTime(activity.profileId, day)
    }
  }
  emitLocalChange()
}

export async function updateActivity(activity: Activity): Promise<void> {
  const affectedDays = new Set<string>()
  let shouldReorder = false

  await db.transaction('rw', db.activities, async () => {
    const existing = await db.activities.get(activity.id)
    if (!existing) return

    const updated = { ...activity, dirty: true, updatedAt: Date.now() }
    const datesChanged =
      existing.date !== activity.date || (existing.endDate ?? '') !== (activity.endDate ?? '')
    const timingChanged =
      (existing.startTime ?? '') !== (activity.startTime ?? '') ||
      (existing.endTime ?? '') !== (activity.endTime ?? '') ||
      (existing.timeSlot ?? '') !== (activity.timeSlot ?? '')

    if (existing.date === activity.date) {
      await db.activities.put(updated)
    } else {
      await db.activities.delete(activity.id)
      await renumberDay(activity.profileId, existing.date)

      const siblings = await db.activities
        .where('[profileId+date]')
        .equals([activity.profileId, activity.date])
        .toArray()
      siblings.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt)

      const index = insertionIndex(siblings, activity)
      siblings.splice(index, 0, updated)
      await db.activities.bulkPut(
        siblings.map((item, order) => ({
          ...item,
          sortOrder: order,
          dirty: true,
          updatedAt: updated.updatedAt,
        })),
      )
    }

    if (datesChanged || timingChanged) {
      shouldReorder = true
      for (const day of activityDays(existing)) affectedDays.add(day)
      for (const day of activityDays(activity)) affectedDays.add(day)
    }
  })

  if (shouldReorder) {
    for (const day of affectedDays) {
      await sortDayByTime(activity.profileId, day)
    }
  }
  emitLocalChange()
}

export async function setActivityCompleted(id: string, completed: boolean): Promise<void> {
  await db.activities.update(id, { completed, dirty: true, updatedAt: Date.now() })
  emitLocalChange()
}

export async function deleteActivity(id: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.activities, db.attachments, db.files, db.tripIdeas, db.profiles, db.deletions],
    async () => {
      const activity = await db.activities.get(id)
      if (!activity) return

      const attachments = await db.attachments.where('activityId').equals(id).toArray()
      await db.files.bulkDelete(attachments.map((attachment) => attachment.id))
      await db.attachments.bulkDelete(attachments.map((attachment) => attachment.id))
      await db.activities.delete(id)
      await unlinkIdeasFromActivity(id)
      await queueDeletion(activity.profileId, 'activity', id)
    },
  )
  emitLocalChange()
}

/**
 * Take a plan off the itinerary and return it to the trip's idea pool.
 * An existing linked idea is refreshed from the plan; a plan without one
 * becomes a new idea. The plan record and its ticket files are removed.
 */
export async function returnActivityToIdea(activityId: string): Promise<TripIdea | null> {
  const returned: TripIdea[] = []

  await db.transaction(
    'rw',
    [db.activities, db.attachments, db.files, db.tripIdeas, db.profiles, db.deletions],
    async () => {
      const activity = await db.activities.get(activityId)
      if (!activity || !activity.tripId) return

      const now = Date.now()
      const linkedIdeas = await db.tripIdeas.where('activityId').equals(activityId).toArray()
      const existing = linkedIdeas[0]
      const fields = {
        destinationId: activity.destinationId,
        name: activity.name.trim() || activity.name,
        type: activity.type,
        location: activity.location?.trim() || undefined,
        latitude: activity.latitude,
        longitude: activity.longitude,
        placeId: activity.placeId,
        url: activity.url,
        notes: activity.notes?.trim() || undefined,
      }

      if (existing) {
        let sortOrder = existing.sortOrder
        if (existing.type !== fields.type) {
          const siblings = await db.tripIdeas.where('tripId').equals(activity.tripId).toArray()
          sortOrder = nextIdeaSortOrder(
            siblings.filter((sibling) => sibling.id !== existing.id),
            fields.type,
          )
        }

        const idea: TripIdea = {
          ...existing,
          ...fields,
          sortOrder,
          activityId: undefined,
          dirty: true,
          updatedAt: now,
        }
        await db.tripIdeas.put(idea)
        returned.push(idea)

        for (const duplicate of linkedIdeas.slice(1)) {
          await db.tripIdeas.update(duplicate.id, {
            activityId: undefined,
            dirty: true,
            updatedAt: now,
          })
        }
      } else {
        const siblings = await db.tripIdeas.where('tripId').equals(activity.tripId).toArray()
        const idea: TripIdea = {
          id: newId(),
          profileId: activity.profileId,
          tripId: activity.tripId,
          ...fields,
          sortOrder: nextIdeaSortOrder(siblings, activity.type),
          createdAt: now,
          updatedAt: now,
          dirty: true,
        }
        await db.tripIdeas.add(idea)
        returned.push(idea)
      }

      const attachments = await db.attachments.where('activityId').equals(activityId).toArray()
      await db.files.bulkDelete(attachments.map((attachment) => attachment.id))
      await db.attachments.bulkDelete(attachments.map((attachment) => attachment.id))
      await db.activities.delete(activityId)
      await queueDeletion(activity.profileId, 'activity', activityId)
    },
  )

  if (returned.length > 0) emitLocalChange()
  return returned[0] ?? null
}

export async function reorderDay(profileId: string, date: string, orderedIds: string[]): Promise<void> {
  await db.transaction('rw', db.activities, async () => {
    const all = await db.activities.where('[profileId+date]').equals([profileId, date]).toArray()
    all.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt)

    const subset = new Set(orderedIds)
    const ordered = orderedIds
      .map((id) => all.find((activity) => activity.id === id))
      .filter((activity): activity is Activity => Boolean(activity))

    if (ordered.length !== orderedIds.length) return

    let cursor = 0
    const merged = all.map((activity) => {
      if (!subset.has(activity.id)) return activity
      const next = ordered[cursor]
      cursor += 1
      return next ?? activity
    })

    const now = Date.now()
    await db.activities.bulkPut(
      merged.map((activity, index) => ({ ...activity, sortOrder: index, dirty: true, updatedAt: now })),
    )
  })
  emitLocalChange()
}

export async function reorderVisibleActivities(
  _profileId: string,
  orderedIds: string[],
): Promise<void> {
  await db.transaction('rw', db.activities, async () => {
    const activities = await db.activities.bulkGet(orderedIds)
    const now = Date.now()
    const updates = activities
      .filter((activity): activity is Activity => Boolean(activity))
      .map((activity, index) => ({ ...activity, sortOrder: index, dirty: true, updatedAt: now }))
    await db.activities.bulkPut(updates)
  })
  emitLocalChange()
}

/**
 * Move a single-day activity to another day and insert it at the dropped
 * position. The target day keeps the custom order instead of immediately
 * snapping back to start-time order.
 */
export async function moveActivityToDay(
  activityId: string,
  targetDate: string,
  targetOrderedIds: string[],
): Promise<void> {
  await db.transaction('rw', db.activities, async () => {
    const activity = await db.activities.get(activityId)
    if (!activity) return
    if (activityEndDate(activity) !== activity.date) {
      throw new Error('Multi-day plans cannot be moved between days.')
    }

    const now = Date.now()
    const applyOrder = async () => {
      const siblings = await db.activities
        .where('[profileId+date]')
        .equals([activity.profileId, targetDate])
        .toArray()
      const byId = new Map(siblings.map((item) => [item.id, item]))
      const ordered = targetOrderedIds
        .map((id) => byId.get(id))
        .filter((item): item is Activity => Boolean(item))
      for (const item of siblings) {
        if (!ordered.some((entry) => entry.id === item.id)) ordered.push(item)
      }
      await db.activities.bulkPut(
        ordered.map((item, index) => ({ ...item, sortOrder: index, dirty: true, updatedAt: now })),
      )
    }

    if (activity.date === targetDate) {
      await applyOrder()
      return
    }

    const sourceDate = activity.date
    const endDate = activity.endDate === activity.date ? targetDate : activity.endDate
    await db.activities.delete(activityId)
    await renumberDay(activity.profileId, sourceDate)
    await db.activities.put({
      ...activity,
      date: targetDate,
      endDate,
      sortOrder: 0,
      dirty: true,
      updatedAt: now,
    })
    await applyOrder()
  })
  emitLocalChange()
}

export async function sortDayByTime(profileId: string, date: string): Promise<void> {
  await db.transaction('rw', db.activities, async () => {
    const all = await db.activities.where('profileId').equals(profileId).toArray()
    const originals = all.filter((activity) => occursOn(activity, date))
    const byId = new Map(originals.map((activity) => [activity.id, activity]))
    const instances = sortActivitiesByTime(
      originals.map((activity) => activityForDate(activity, date)),
    )
    const now = Date.now()
    await db.activities.bulkPut(
      instances.map((instance, index) => {
        const original = byId.get(instance.id)
        if (!original) return instance
        return { ...original, sortOrder: index, dirty: true, updatedAt: now }
      }),
    )
  })
  emitLocalChange()
}

export async function saveAttachment(input: {
  activityId: string
  profileId: string
  blob: Blob
  name: string
  mimeType: string
}): Promise<Attachment> {
  const now = Date.now()
  const attachment: Attachment = {
    id: newId(),
    activityId: input.activityId,
    profileId: input.profileId,
    name: input.name,
    mimeType: input.mimeType,
    size: input.blob.size,
    createdAt: now,
    updatedAt: now,
    dirty: true,
    pendingUpload: true,
  }

  await db.transaction('rw', db.attachments, db.files, async () => {
    await db.attachments.add(attachment)
    await db.files.add({ id: attachment.id, blob: input.blob })
  })

  emitLocalChange()
  return attachment
}

export async function deleteAttachment(id: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.attachments, db.files, db.profiles, db.deletions],
    async () => {
      const attachment = await db.attachments.get(id)
      if (!attachment) return

      await db.attachments.delete(id)
      await db.files.delete(id)
      await queueDeletion(attachment.profileId, 'attachment', id)
    },
  )
  emitLocalChange()
}

function nextPackingSortOrder(items: PackingItem[], category: PackingItem['category']): number {
  const orders = items
    .filter((item) => item.category === category)
    .map((item) => item.sortOrder)
  return (orders.length ? Math.max(...orders) : -1) + 1
}

export async function createPackingItem(input: {
  profileId: string
  tripId: string
  ownerUserId: string
  name: string
  category: PackingItem['category']
  quantity?: number
}): Promise<PackingItem> {
  const now = Date.now()
  const item: PackingItem = {
    id: newId(),
    profileId: input.profileId,
    tripId: input.tripId,
    ownerUserId: input.ownerUserId,
    name: input.name.trim(),
    category: input.category,
    quantity: Math.min(99, Math.max(1, Math.round(input.quantity ?? 1))),
    packed: false,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
    dirty: true,
  }

  await db.transaction('rw', db.packingItems, async () => {
    const siblings = await db.packingItems.where('tripId').equals(input.tripId).toArray()
    item.sortOrder = nextPackingSortOrder(siblings, item.category)
    await db.packingItems.add(item)
  })

  emitLocalChange()
  return item
}

export async function updatePackingItem(item: PackingItem): Promise<void> {
  await db.transaction('rw', db.packingItems, async () => {
    const existing = await db.packingItems.get(item.id)
    if (!existing) return

    let sortOrder = existing.sortOrder
    if (existing.category !== item.category) {
      const siblings = await db.packingItems.where('tripId').equals(existing.tripId).toArray()
      sortOrder = nextPackingSortOrder(
        siblings.filter((sibling) => sibling.id !== item.id),
        item.category,
      )
    }

    await db.packingItems.put({
      ...item,
      profileId: existing.profileId,
      tripId: existing.tripId,
      ownerUserId: existing.ownerUserId,
      name: item.name.trim(),
      quantity: Math.min(99, Math.max(1, Math.round(item.quantity))),
      sortOrder,
      dirty: true,
      updatedAt: Date.now(),
    })
  })

  emitLocalChange()
}

export async function setPackingItemPacked(id: string, packed: boolean): Promise<void> {
  await db.packingItems.update(id, { packed, dirty: true, updatedAt: Date.now() })
  emitLocalChange()
}

export async function deletePackingItem(id: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.packingItems, db.profiles, db.deletions],
    async () => {
      const item = await db.packingItems.get(id)
      if (!item) return
      await db.packingItems.delete(id)
      await queueDeletion(item.profileId, 'packing', id)
    },
  )
  emitLocalChange()
}

export async function seedPackingEssentials(
  profileId: string,
  tripId: string,
  ownerUserId: string,
): Promise<number> {
  const now = Date.now()
  let added = 0

  await db.transaction('rw', db.packingItems, async () => {
    const existing = await db.packingItems.where('tripId').equals(tripId).toArray()
    const names = new Set(existing.map((item) => item.name.trim().toLowerCase()))

    for (const essential of PACKING_ESSENTIALS) {
      const key = essential.name.trim().toLowerCase()
      if (names.has(key)) continue

      const item: PackingItem = {
        id: newId(),
        profileId,
        tripId,
        ownerUserId,
        name: essential.name,
        category: essential.category,
        quantity: essential.quantity,
        packed: false,
        sortOrder: nextPackingSortOrder(existing, essential.category),
        createdAt: now,
        updatedAt: now,
        dirty: true,
      }

      existing.push(item)
      names.add(key)
      await db.packingItems.add(item)
      added += 1
    }
  })

  if (added > 0) emitLocalChange()
  return added
}

function nextIdeaSortOrder(ideas: TripIdea[], type: TripIdea['type']): number {
  const orders = ideas.filter((idea) => idea.type === type).map((idea) => idea.sortOrder)
  return (orders.length ? Math.max(...orders) : -1) + 1
}

export async function createTripIdea(input: {
  profileId: string
  tripId: string
  name: string
  type: TripIdea['type']
  location?: string
  latitude?: number
  longitude?: number
  placeId?: string
  url?: string
  notes?: string
  destinationId?: string
}): Promise<TripIdea> {
  const now = Date.now()
  const idea: TripIdea = {
    id: newId(),
    profileId: input.profileId,
    tripId: input.tripId,
    destinationId: input.destinationId,
    name: input.name.trim(),
    type: input.type,
    location: input.location?.trim() || undefined,
    latitude: input.latitude,
    longitude: input.longitude,
    placeId: input.placeId,
    url: input.url,
    notes: input.notes?.trim() || undefined,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
    dirty: true,
  }

  await db.transaction('rw', db.tripIdeas, async () => {
    const siblings = await db.tripIdeas.where('tripId').equals(input.tripId).toArray()
    idea.sortOrder = nextIdeaSortOrder(siblings, idea.type)
    await db.tripIdeas.add(idea)
  })

  emitLocalChange()
  return idea
}

export async function updateTripIdea(idea: TripIdea): Promise<void> {
  await db.transaction('rw', db.tripIdeas, async () => {
    const existing = await db.tripIdeas.get(idea.id)
    if (!existing) return

    let sortOrder = existing.sortOrder
    if (existing.type !== idea.type) {
      const siblings = await db.tripIdeas.where('tripId').equals(existing.tripId).toArray()
      sortOrder = nextIdeaSortOrder(
        siblings.filter((sibling) => sibling.id !== idea.id),
        idea.type,
      )
    }

    await db.tripIdeas.put({
      ...idea,
      profileId: existing.profileId,
      tripId: existing.tripId,
      activityId: existing.activityId,
      name: idea.name.trim(),
      location: idea.location?.trim() || undefined,
      notes: idea.notes?.trim() || undefined,
      sortOrder,
      dirty: true,
      updatedAt: Date.now(),
    })
  })

  emitLocalChange()
}

export async function linkIdeaToActivity(ideaId: string, activityId: string): Promise<void> {
  await db.tripIdeas.update(ideaId, { activityId, dirty: true, updatedAt: Date.now() })
  emitLocalChange()
}

export async function planIdeasOnDay(input: {
  profileId: string
  tripId: string
  date: string
  destinationId?: string
  ideas: TripIdea[]
}): Promise<Activity[]> {
  const now = Date.now()
  const created: Activity[] = []

  await db.transaction('rw', [db.activities, db.tripIdeas], async () => {
    const siblings = await db.activities
      .where('[profileId+date]')
      .equals([input.profileId, input.date])
      .toArray()
    let sortOrder = siblings.reduce((highest, activity) => Math.max(highest, activity.sortOrder), -1) + 1

    for (const idea of input.ideas) {
      const current = await db.tripIdeas.get(idea.id)
      if (!current || current.activityId || current.tripId !== input.tripId) continue
      const destinationId = current.destinationId ?? input.destinationId

      const activity: Activity = {
        id: newId(),
        profileId: input.profileId,
        tripId: input.tripId,
        destinationId,
        name: current.name,
        date: input.date,
        location: current.location,
        latitude: current.latitude,
        longitude: current.longitude,
        placeId: current.placeId,
        type: current.type,
        notes: current.notes,
        url: current.url,
        completed: false,
        sortOrder,
        createdAt: now,
        updatedAt: now,
        dirty: true,
      }

      await db.activities.add(activity)
      await db.tripIdeas.update(current.id, {
        activityId: activity.id,
        destinationId,
        dirty: true,
        updatedAt: now,
      })
      created.push(activity)
      sortOrder += 1
    }
  })

  if (created.length > 0) emitLocalChange()
  return created
}

export async function deleteTripIdea(id: string): Promise<void> {
  await db.transaction('rw', [db.tripIdeas, db.profiles, db.deletions], async () => {
    const idea = await db.tripIdeas.get(id)
    if (!idea) return

    await db.tripIdeas.delete(id)
    await queueDeletion(idea.profileId, 'idea', id)
  })
  emitLocalChange()
}

export async function createTrip(input: {
  profileId: string
  name: string
  destination?: string
  destinations?: TripDestination[]
  startDate: string
  endDate: string
  color: string
  emoji: string
  notes?: string
}): Promise<Trip> {
  const now = Date.now()
  const trip: Trip = {
    id: newId(),
    profileId: input.profileId,
    name: input.name,
    destination: input.destination,
    destinations: input.destinations,
    startDate: input.startDate,
    endDate: input.endDate,
    color: input.color,
    emoji: input.emoji,
    notes: input.notes,
    role: 'owner',
    memberCount: 0,
    createdAt: now,
    updatedAt: now,
    dirty: true,
  }
  await db.trips.add(trip)
  emitLocalChange()
  return trip
}

export async function updateTrip(trip: Trip): Promise<void> {
  await db.trips.put({ ...trip, dirty: true, updatedAt: Date.now() })
  emitLocalChange()
}

export async function deleteTrip(tripId: string, deletePlans: boolean): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.trips,
      db.activities,
      db.packingItems,
      db.tripIdeas,
      db.attachments,
      db.files,
      db.weatherCache,
      db.profiles,
      db.deletions,
    ],
    async () => {
      const trip = await db.trips.get(tripId)
      if (!trip) return

      const activities = await db.activities.where('tripId').equals(tripId).toArray()
      const activityIds = activities.map((activity) => activity.id)
      const now = Date.now()

      if (deletePlans) {
        const attachments = activityIds.length
          ? await db.attachments.where('activityId').anyOf(activityIds).toArray()
          : []
        await db.files.bulkDelete(attachments.map((attachment) => attachment.id))
        await db.attachments.bulkDelete(attachments.map((attachment) => attachment.id))
        await db.activities.bulkDelete(activityIds)

        for (const id of activityIds) {
          await queueDeletion(trip.profileId, 'activity', id)
        }
      } else {
        await db.activities
          .where('tripId')
          .equals(tripId)
          .modify((activity) => {
            activity.tripId = undefined
            activity.dirty = true
            activity.updatedAt = now
          })
      }

      await db.packingItems.where('tripId').equals(tripId).delete()
      await db.tripIdeas.where('tripId').equals(tripId).delete()
      await db.weatherCache.where('tripId').equals(tripId).delete()
      await db.trips.delete(tripId)
      await queueDeletion(trip.profileId, 'trip', tripId)
    },
  )
  emitLocalChange()
}

export async function createProfileRecord(name: string, color: string): Promise<Profile> {
  const profile: Profile = {
    id: newId(),
    name: name.trim(),
    color,
    createdAt: Date.now(),
    kind: 'guest',
  }
  await db.profiles.add(profile)
  return profile
}

export async function updateProfileRecord(id: string, patch: Pick<Profile, 'name' | 'color'>): Promise<void> {
  await db.profiles.update(id, { name: patch.name.trim(), color: patch.color })
}

export async function deleteProfileData(profileId: string): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.profiles,
      db.trips,
      db.activities,
      db.packingItems,
      db.tripIdeas,
      db.attachments,
      db.files,
      db.weatherCache,
      db.deletions,
      db.syncMeta,
    ],
    async () => {
      const activities = await db.activities.where('profileId').equals(profileId).toArray()
      const activityIds = activities.map((activity) => activity.id)
      const attachments = activityIds.length
        ? await db.attachments.where('activityId').anyOf(activityIds).toArray()
        : []

      await db.files.bulkDelete(attachments.map((attachment) => attachment.id))
      await db.attachments.bulkDelete(attachments.map((attachment) => attachment.id))
      await db.activities.where('profileId').equals(profileId).delete()
      await db.packingItems.where('profileId').equals(profileId).delete()
      await db.tripIdeas.where('profileId').equals(profileId).delete()
      await db.weatherCache.where('profileId').equals(profileId).delete()
      await db.trips.where('profileId').equals(profileId).delete()
      await db.deletions.where('profileId').equals(profileId).delete()
      await db.syncMeta.where('key').startsWith(`sync:${profileId}`).delete()
      await db.profiles.delete(profileId)
    },
  )
}

export async function requestPersistentStorage(): Promise<void> {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      await navigator.storage.persist()
    }
  } catch {
    // Storage persistence is best effort.
  }
}
