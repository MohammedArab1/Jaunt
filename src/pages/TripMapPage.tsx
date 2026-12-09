import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ChevronRight,
  Lightbulb,
  Loader2,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Pencil,
  Route,
  X,
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { db } from '@/db'
import type { Activity, TripIdea } from '@/types'
import { activityMeta } from '@/lib/activityMeta'
import {
  distanceBetweenIdeas,
  distanceMeters,
  hasCoordinates,
  orderIdeasForRoute,
  walkMinutes,
  type LocatedIdea,
} from '@/lib/areas'
import {
  activityForDate,
  activityScheduleLabel,
  eachDayKey,
  formatDay,
  occursOn,
  sortActivities,
} from '@/lib/dates'
import { plannedActivity } from '@/lib/ideas'
import { tripDestinations } from '@/lib/tripDestinations'
import { cn, hexAlpha, pluralize } from '@/lib/utils'
import { useProfile } from '@/context/ProfileContext'
import { useActivityViews } from '@/context/ActivityViews'
import { Page } from '@/components/ui/Page'
import { PageHeader } from '@/components/ui/PageHeader'
import { EmptyState } from '@/components/ui/EmptyState'
import { MapCanvas, type MapMarker, type MapRoute } from '@/components/map/MapCanvas'
import { IdeaSheet } from '@/components/ideas/IdeaSheet'
import { PlanIdeasSheet } from '@/components/ideas/PlanIdeasSheet'

const LONG_JUMP_METERS = 50_000

interface PlanningSelection {
  ideas: LocatedIdea[]
  destinationId?: string
}

export function TripMapPage() {
  const { tripId } = useParams<{ tripId: string }>()
  const { profile } = useProfile()
  const navigate = useNavigate()
  const { openDetail } = useActivityViews()

  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [editingIdea, setEditingIdea] = useState<TripIdea | null>(null)
  const [planning, setPlanning] = useState<PlanningSelection | null>(null)
  const [fitRequest, setFitRequest] = useState(0)

  const trip = useLiveQuery(async () => {
    if (!tripId) return null
    return (await db.trips.get(tripId)) ?? null
  }, [tripId])

  const activities = useLiveQuery(
    () =>
      tripId
        ? db.activities.where('tripId').equals(tripId).toArray()
        : Promise.resolve([] as Activity[]),
    [tripId],
    [] as Activity[],
  )

  const ideas = useLiveQuery(
    () =>
      tripId
        ? db.tripIdeas.where('tripId').equals(tripId).toArray()
        : Promise.resolve([] as TripIdea[]),
    [tripId],
    [] as TripIdea[],
  )

  const activitiesById = useMemo(
    () => new Map(activities.map((activity) => [activity.id, activity])),
    [activities],
  )
  const days = useMemo(
    () => (trip ? eachDayKey(trip.startDate, trip.endDate) : []),
    [trip],
  )
  const dayNumbers = useMemo(
    () => new Map(days.map((date, index) => [date, index + 1])),
    [days],
  )

  useEffect(() => {
    if (selectedDay && !days.includes(selectedDay)) setSelectedDay(null)
  }, [days, selectedDay])

  const unplannedIdeas = useMemo(
    () => ideas.filter((idea) => !plannedActivity(idea, activitiesById)),
    [activitiesById, ideas],
  )
  const locatedPlans = useMemo(() => activities.filter(hasCoordinates), [activities])
  const locatedIdeas = useMemo(
    () => unplannedIdeas.filter(hasCoordinates),
    [unplannedIdeas],
  )

  useEffect(() => {
    setSelectedIds((current) => {
      if (current.size === 0) return current
      const available = new Set(locatedIdeas.map((idea) => idea.id))
      const next = new Set([...current].filter((id) => available.has(id)))
      return next.size === current.size ? current : next
    })
  }, [locatedIdeas])

  const toggleIdea = useCallback((id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const selectedIdeas = useMemo(
    () => locatedIdeas.filter((idea) => selectedIds.has(idea.id)),
    [locatedIdeas, selectedIds],
  )
  const orderedSelected = useMemo(() => orderIdeasForRoute(selectedIdeas), [selectedIdeas])
  const selectedOrder = useMemo(
    () => new Map(orderedSelected.map((idea, index) => [idea.id, index + 1])),
    [orderedSelected],
  )
  const selectionSegments = useMemo(
    () =>
      orderedSelected.map((idea, index) =>
        index === 0 ? null : distanceBetweenIdeas(orderedSelected[index - 1], idea),
      ),
    [orderedSelected],
  )
  const selectionDistance = selectionSegments.reduce<number>(
    (total, distance) => total + (distance ?? 0),
    0,
  )
  const selectionHasLongJump = selectionSegments.some(
    (distance) => distance !== null && distance > LONG_JUMP_METERS,
  )
  const selectionLabel =
    orderedSelected.length <= 1
      ? 'Single stop'
      : selectionHasLongJump
        ? 'Multiple cities'
        : `≈ ${walkMinutes(selectionDistance)} min walking`
  const selectionDestinationId = useMemo(() => {
    if (!trip || orderedSelected.length === 0) return undefined
    const destinations = tripDestinations(trip)
    if (destinations.length === 1) return destinations[0].id
    const ids = new Set(orderedSelected.map((idea) => idea.destinationId ?? ''))
    if (ids.size !== 1) return undefined
    const [id] = ids
    return id || undefined
  }, [orderedSelected, trip])

  const unpinnedPlans = useMemo(
    () =>
      activities
        .filter((activity) => !hasCoordinates(activity))
        .toSorted(
          (a, b) => a.date.localeCompare(b.date) || a.sortOrder - b.sortOrder || a.createdAt - b.createdAt,
        ),
    [activities],
  )
  const unpinnedIdeas = useMemo(
    () => unplannedIdeas.filter((idea) => !hasCoordinates(idea)),
    [unplannedIdeas],
  )

  const dayCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const date of days) {
      counts.set(date, activities.filter((activity) => occursOn(activity, date)).length)
    }
    return counts
  }, [activities, days])

  const selectedDayPlans = useMemo(
    () => (selectedDay ? sortActivities(activities.filter((activity) => occursOn(activity, selectedDay))) : []),
    [activities, selectedDay],
  )
  const stopOrder = useMemo(
    () => new Map(selectedDayPlans.map((activity, index) => [activity.id, index + 1])),
    [selectedDayPlans],
  )

  const fallbackPoints = useMemo<Array<[number, number]>>(
    () =>
      trip
        ? tripDestinations(trip).flatMap((destination) =>
            destination.latitude !== undefined && destination.longitude !== undefined
              ? [[destination.latitude, destination.longitude] as [number, number]]
              : [],
          )
        : [],
    [trip],
  )

  const markers = useMemo<MapMarker[]>(() => {
    const selectionActive = orderedSelected.length > 0
    const planMarkers: MapMarker[] = locatedPlans.map((activity) => {
      const meta = activityMeta(activity.type)
      const dayNumber = dayNumbers.get(activity.date)
      const onSelectedDay = selectedDay ? occursOn(activity, selectedDay) : true
      const stop = selectedDay ? stopOrder.get(activity.id) : undefined
      const schedule = activityScheduleLabel(
        selectedDay ? activityForDate(activity, selectedDay) : activity,
      )
      const label = selectedDay
        ? stop
          ? `Stop ${stop}`
          : 'Plan'
        : dayNumber
          ? `Day ${dayNumber}`
          : 'Plan'
      const parts = [
        activity.completed ? 'Done' : null,
        label,
        meta.label,
        schedule === 'Any time' ? null : schedule,
        activity.name,
      ].filter(Boolean)

      return {
        id: activity.id,
        name: activity.name,
        latitude: activity.latitude,
        longitude: activity.longitude,
        color: meta.color,
        kind: 'plan',
        badge: selectionActive
          ? undefined
          : selectedDay
            ? stop
              ? String(stop)
              : undefined
            : dayNumber
              ? String(dayNumber)
              : undefined,
        dimmed: Boolean(selectedDay) && !onSelectedDay,
        completed: activity.completed,
        ariaLabel: `Open plan ${activity.name}`,
        tooltip: parts.join(' · '),
        onClick: () => openDetail(activity.id),
      }
    })

    const ideaMarkers: MapMarker[] = locatedIdeas.map((idea) => {
      const meta = activityMeta(idea.type)
      const order = selectedOrder.get(idea.id)
      return {
        id: idea.id,
        name: idea.name,
        latitude: idea.latitude,
        longitude: idea.longitude,
        color: meta.color,
        kind: order ? 'selected' : 'idea',
        badge: order ? String(order) : undefined,
        dimmed: order ? false : Boolean(selectedDay),
        ariaLabel: order
          ? `Remove ${idea.name} from selection`
          : `Select ${idea.name} for a day`,
        tooltip: order
          ? `${order}. ${meta.label} · ${idea.name}`
          : `To plan · ${meta.label} · ${idea.name}`,
        onClick: () => toggleIdea(idea.id),
      }
    })

    return [...planMarkers, ...ideaMarkers]
  }, [
    dayNumbers,
    locatedIdeas,
    locatedPlans,
    openDetail,
    orderedSelected.length,
    selectedDay,
    selectedOrder,
    stopOrder,
    toggleIdea,
  ])

  const selectionRoutes = useMemo<MapRoute[]>(() => {
    if (orderedSelected.length <= 1) return []
    const draw = orderedSelected.every(
      (idea, index) =>
        index === 0 ||
        distanceBetweenIdeas(orderedSelected[index - 1], idea) <= LONG_JUMP_METERS,
    )
    if (!draw) return []
    return [
      {
        points: orderedSelected.map(
          (idea) => [idea.latitude, idea.longitude] as [number, number],
        ),
      },
    ]
  }, [orderedSelected])

  const dayRoutes = useMemo<MapRoute[]>(() => {
    if (!selectedDay) return []
    const located = selectedDayPlans.filter(hasCoordinates)
    const segments: MapRoute[] = []
    let current: Array<[number, number]> = []

    for (let index = 0; index < located.length; index += 1) {
      const activity = located[index]
      if (index > 0 && distanceMeters(located[index - 1], activity) > LONG_JUMP_METERS) {
        if (current.length > 1) segments.push({ points: current })
        current = []
      }
      current.push([activity.latitude, activity.longitude])
    }

    if (current.length > 1) segments.push({ points: current })
    return segments
  }, [selectedDay, selectedDayPlans])

  const routes = orderedSelected.length > 0 ? selectionRoutes : dayRoutes

  if (!profile) return null

  if (trip === undefined) {
    return (
      <Page>
        <div className="flex min-h-[60vh] items-center justify-center">
          <Loader2 className="h-7 w-7 animate-spin text-coral" />
        </div>
      </Page>
    )
  }

  if (trip === null || trip.profileId !== profile.id) {
    return (
      <Page>
        <PageHeader
          title="Trip not found"
          description="This trip might have been deleted, or it belongs to another profile on this device."
          onBack={() => navigate('/trips')}
          backLabel="All trips"
          showSearch={false}
        />
        <EmptyState
          icon={<MapIcon className="h-6 w-6" />}
          title="Nothing to map."
          description="Head back to your trips and pick another adventure."
          action={
            <button type="button" className="btn btn-primary" onClick={() => navigate('/trips')}>
              Back to trips
            </button>
          }
        />
      </Page>
    )
  }

  const mappedPlaces = locatedPlans.length + locatedIdeas.length
  const unpinnedCount = unpinnedPlans.length + unpinnedIdeas.length
  const selectedLabel = selectedDay
    ? formatDay(selectedDay, 'EEEE, MMM d')
    : `${pluralize(mappedPlaces, 'place')} pinned`

  return (
    <Page>
      <PageHeader
        eyebrow={trip.name}
        title="Map"
        description="Every pinned place in the trip, laid out by day."
        onBack={() => navigate(`/trips/${trip.id}`)}
        backLabel="Back to trip"
        showSearch={false}
        actions={
          <Link
            to={`/trips/${trip.id}/ideas`}
            aria-label="Manage ideas"
            title="Manage ideas"
            className="btn btn-secondary h-9 px-3 text-[10px]"
          >
            <Lightbulb className="h-3.5 w-3.5" />
            Ideas
          </Link>
        }
      />

      <div className="mt-5 flex items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Days</p>
          <p className="mt-1 text-[11px] font-bold text-muted">{selectedLabel}</p>
        </div>
        <span className="text-[10px] font-extrabold text-muted/60">
          {pluralize(locatedIdeas.length, 'idea')} to plan
        </span>
      </div>

      <div className="no-scrollbar -mx-1 mt-2.5 flex gap-2 overflow-x-auto px-1 pb-1">
        <button
          type="button"
          aria-pressed={selectedDay === null}
          onClick={() => setSelectedDay(null)}
          className={cn(
            'flex shrink-0 items-center rounded-2xl border px-3 py-2 text-[10px] font-extrabold transition',
            selectedDay === null
              ? 'border-coral/45 bg-coral/[0.1] text-coral'
              : 'border-fg/10 bg-fg/[0.03] text-muted hover:border-fg/20 hover:bg-fg/[0.06] hover:text-fg',
          )}
        >
          All days
        </button>
        {days.map((date, index) => {
          const active = selectedDay === date
          const count = dayCounts.get(date) ?? 0
          return (
            <button
              key={date}
              type="button"
              aria-pressed={active}
              onClick={() => setSelectedDay(active ? null : date)}
              className={cn(
                'shrink-0 rounded-2xl border px-3 py-2 text-left transition',
                active
                  ? 'border-coral/45 bg-coral/[0.1]'
                  : 'border-fg/10 bg-fg/[0.03] hover:border-fg/20 hover:bg-fg/[0.06]',
              )}
            >
              <span
                className={cn(
                  'block text-[8px] font-extrabold uppercase tracking-[0.14em]',
                  active ? 'text-coral' : 'text-muted/60',
                )}
              >
                Day {index + 1}
              </span>
              <span
                className={cn(
                  'mt-0.5 block text-[11px] font-extrabold',
                  active ? 'text-fg' : 'text-muted',
                )}
              >
                {formatDay(date, 'EEE, MMM d')}
                {count > 0 ? <span className="ml-1 text-muted/60">· {count}</span> : null}
              </span>
            </button>
          )
        })}
      </div>

      <div className="relative mt-4">
        <MapCanvas
          markers={markers}
          routes={routes}
          ariaLabel="Map of trip places"
          countLabel={`${mappedPlaces} ${mappedPlaces === 1 ? 'place' : 'places'}`}
          fallbackPoints={fallbackPoints}
          pannable
          fitRequest={fitRequest}
          className="relative h-[430px] overflow-hidden rounded-[28px] border border-fg/[0.1] bg-ink-2 sm:h-[560px]"
          emptyOverlay={
            mappedPlaces === 0 ? (
              <div
                role="status"
                className="max-w-[280px] rounded-2xl border border-fg/10 bg-ink-2/92 px-4 py-3 text-center backdrop-blur"
              >
                <span className="mx-auto grid h-10 w-10 place-items-center rounded-xl border border-fg/10 bg-fg/[0.04] text-coral">
                  <MapPin className="h-4 w-4" />
                </span>
                <p className="mt-2 font-display text-base font-extrabold tracking-[-0.02em] text-fg">
                  Nothing pinned yet.
                </p>
                <p className="mt-1 text-[11px] font-medium leading-relaxed text-muted">
                  Search for a place on a plan or idea and it will appear here.
                </p>
              </div>
            ) : null
          }
        />

        <button
          type="button"
          onClick={() => setFitRequest((value) => value + 1)}
          aria-label="Fit all places on the map"
          title="Fit all places"
          className="absolute right-3 top-11 z-[500] grid h-8 w-8 place-items-center rounded-xl border border-fg/10 bg-ink-2/90 text-muted backdrop-blur transition hover:text-fg"
        >
          <LocateFixed className="h-3.5 w-3.5" />
        </button>

        {orderedSelected.length > 0 ? (
          <div className="absolute inset-x-2 bottom-7 z-[500] flex items-center gap-2 rounded-2xl border border-coral/30 bg-ink-2/95 p-2 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.65)] backdrop-blur">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-coral/25 bg-coral/15 text-coral">
              <Route className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-extrabold text-fg">
                {pluralize(orderedSelected.length, 'idea')} selected
              </p>
              <p className="truncate text-[9px] font-bold text-muted">{selectionLabel}</p>
            </div>
            <button
              type="button"
              onClick={() =>
                setPlanning({
                  ideas: orderedSelected,
                  destinationId: selectionDestinationId,
                })
              }
              className="btn btn-primary h-9 shrink-0 px-3 text-[10px]"
            >
              Add to a day
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              aria-label="Clear selected ideas"
              className="btn-icon h-9 w-9 shrink-0 border-fg/10 text-muted hover:text-fg"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-[10px] font-bold text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full border border-fg/20 bg-fg/50" />
          Planned
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full border-2 border-fg/40" />
          To plan
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="grid h-4 w-4 place-items-center rounded-full bg-fg/15 text-[8px] font-black text-fg">
            3
          </span>
          Day or stop
        </span>
      </div>
      <p className="mt-1 px-1 text-[10px] font-medium leading-relaxed text-muted/60">
        Colors follow plan types. Numbers show the trip day, or the stop order for the selected day.
        Selected rings are numbered in visit order.
      </p>
      <p className="mt-0.5 px-1 text-[10px] font-medium leading-relaxed text-muted/60">
        Drag to move and pinch to zoom. Tap an unplanned ring to select it for a day.
      </p>

      {unpinnedCount > 0 ? (
        <section className="mt-7">
          <div className="mb-2 flex items-end justify-between gap-3">
            <div>
              <p className="eyebrow">Off the map</p>
              <h2 className="mt-1 font-display text-xl font-extrabold tracking-[-0.03em] text-fg">
                No pinned place
              </h2>
            </div>
            <span className="text-[10px] font-extrabold text-muted/60">{unpinnedCount}</span>
          </div>

          <div className="divide-y divide-fg/[0.06] overflow-hidden rounded-[24px] border border-fg/[0.08] bg-fg/[0.025]">
            {unpinnedPlans.map((activity) => {
              const meta = activityMeta(activity.type)
              const Icon = meta.icon
              return (
                <button
                  key={activity.id}
                  type="button"
                  onClick={() => openDetail(activity.id)}
                  aria-label={`Open plan ${activity.name}`}
                  className="flex w-full items-center gap-3 p-3.5 text-left transition hover:bg-fg/[0.03]"
                >
                  <span
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-fg/[0.08]"
                    style={{ backgroundColor: hexAlpha(meta.color, 0.14), color: meta.color }}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-extrabold text-fg">
                      {activity.name}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] font-semibold text-muted/60">
                      Plan · {formatDay(activity.date, 'EEE, MMM d')} ·{' '}
                      {activity.location || 'No place pinned'}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
                </button>
              )
            })}

            {unpinnedIdeas.map((idea) => {
              const meta = activityMeta(idea.type)
              const Icon = meta.icon
              return (
                <button
                  key={idea.id}
                  type="button"
                  onClick={() => setEditingIdea(idea)}
                  aria-label={`Edit ${idea.name}`}
                  className="flex w-full items-center gap-3 p-3.5 text-left transition hover:bg-fg/[0.03]"
                >
                  <span
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-fg/[0.08]"
                    style={{ backgroundColor: hexAlpha(meta.color, 0.14), color: meta.color }}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-extrabold text-fg">{idea.name}</span>
                    <span className="mt-0.5 block truncate text-[10px] font-semibold text-muted/60">
                      Idea · {idea.location || 'No place pinned'}
                    </span>
                  </span>
                  <Pencil className="h-3.5 w-3.5 shrink-0 text-muted/50" />
                </button>
              )
            })}
          </div>

          <p className="mt-2 flex items-start gap-1.5 px-1 text-[10px] font-medium leading-relaxed text-muted/60">
            <MapPin className="mt-0.5 h-3 w-3 shrink-0" />
            Open an item, edit it, and search for its place to put it on the map.
          </p>
        </section>
      ) : null}

      {editingIdea ? (
        <IdeaSheet
          key={editingIdea.id}
          idea={editingIdea}
          trip={trip}
          onClose={() => setEditingIdea(null)}
        />
      ) : null}

      {planning ? (
        <PlanIdeasSheet
          key={planning.ideas.map((idea) => idea.id).join('|')}
          trip={trip}
          ideas={planning.ideas}
          destinationId={planning.destinationId}
          initialDate={selectedDay ?? undefined}
          onClose={() => setPlanning(null)}
          onPlanned={(date) => {
            setSelectedIds(new Set())
            setSelectedDay(date)
          }}
        />
      ) : null}
    </Page>
  )
}
