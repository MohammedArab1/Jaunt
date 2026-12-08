import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  CalendarDays,
  ChevronRight,
  Loader2,
  MapPin,
  Plane,
  Sparkles,
  X,
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { db } from '@/db'
import type { Activity, TripIdea } from '@/types'
import { activityMeta } from '@/lib/activityMeta'
import { groupIdeasByArea, orderIdeasForRoute, type IdeaArea } from '@/lib/areas'
import {
  buildDraft,
  DRAFT_PACES,
  draftDayColors,
  type DraftPace,
  type TripDraft,
} from '@/lib/draft'
import {
  activityForDate,
  activityScheduleLabel,
  eachDayKey,
  formatDay,
  occursOn,
  sortActivities,
} from '@/lib/dates'
import { deleteActivity, planIdeaAssignments } from '@/lib/repo'
import {
  legDestination,
  legForDate,
  missingLegDestinations,
  transitionForDate,
} from '@/lib/tripLegs'
import { tripDestinations } from '@/lib/tripDestinations'
import { cn, cssVars, getErrorMessage, hexAlpha, pluralize } from '@/lib/utils'
import { useToday } from '@/hooks/useToday'
import { useProfile } from '@/context/ProfileContext'
import { useActivityViews } from '@/context/ActivityViews'
import { useToast } from '@/context/ToastContext'
import { Page } from '@/components/ui/Page'
import { PageHeader } from '@/components/ui/PageHeader'
import { EmptyState } from '@/components/ui/EmptyState'
import { PlanMap } from '@/components/plan/PlanMap'
import { PlanAreaSheet } from '@/components/ideas/PlanAreaSheet'
import { TripLegsSheet } from '@/components/trips/TripLegsSheet'

function ExistingPlanRow({
  activity,
  onOpen,
}: {
  activity: Activity
  onOpen: () => void
}) {
  const meta = activityMeta(activity.type)
  const Icon = meta.icon
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-2xl border border-fg/[0.07] bg-fg/[0.025] p-2.5 text-left transition hover:border-fg/15 hover:bg-fg/[0.05]',
        activity.completed && 'opacity-60',
      )}
    >
      <span
        className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-fg/[0.06]"
        style={{
          ...cssVars({ '--type-color': meta.color }),
          backgroundColor: hexAlpha(meta.color, 0.14),
          color: meta.color,
        }}
      >
        <Icon className="h-3.5 w-3.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-xs font-extrabold leading-snug text-fg">
          {activity.name}
        </span>
        <span className="mt-0.5 block text-[9px] font-bold text-muted/60">
          {activityScheduleLabel(activity)}
          {activity.completed ? ' · Done' : ''}
        </span>
      </span>
    </button>
  )
}

function DraftAreaCard({
  area,
  color,
  onRemove,
}: {
  area: IdeaArea
  color: string
  onRemove: () => void
}) {
  const ordered = orderIdeasForRoute(area.ideas)
  return (
    <div
      className="rounded-2xl border border-dashed p-3"
      style={{
        borderColor: hexAlpha(color, 0.5),
        backgroundColor: hexAlpha(color, 0.055),
      }}
    >
      <div className="flex items-start gap-2.5">
        <span
          className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: color }}
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <p className="text-[8px] font-extrabold uppercase tracking-[0.14em] text-muted/60">
            Draft · {area.destinationName}
          </p>
          <p className="mt-0.5 break-words text-xs font-extrabold leading-snug text-fg">
            {area.label}
          </p>
          <p className="mt-0.5 text-[9px] font-bold text-muted/60">
            {pluralize(area.ideas.length, 'stop')} · no times yet
          </p>
        </div>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${area.label} from the draft`}
          className="btn-icon h-8 w-8 shrink-0 border-fg/10 text-muted hover:text-punch"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {ordered.map((idea) => (
          <span
            key={idea.id}
            className="max-w-full truncate rounded-full border border-fg/[0.08] bg-fg/[0.03] px-2 py-0.5 text-[9px] font-bold text-muted"
          >
            {idea.name}
          </span>
        ))}
      </div>
    </div>
  )
}

export function TripPlanPage() {
  const { tripId } = useParams<{ tripId: string }>()
  const { profile } = useProfile()
  const { openDetail } = useActivityViews()
  const { toast } = useToast()
  const today = useToday()
  const navigate = useNavigate()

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

  const [draft, setDraft] = useState<TripDraft | null>(null)
  const [pace, setPace] = useState<DraftPace>('balanced')
  const [selectedArea, setSelectedArea] = useState<IdeaArea | null>(null)
  const [legsOpen, setLegsOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setDraft(null)
    setSelectedArea(null)
    setLegsOpen(false)
    setError(null)
    setBusy(false)
  }, [tripId])

  const activitiesById = useMemo(
    () => new Map(activities.map((activity) => [activity.id, activity])),
    [activities],
  )
  const unplannedIdeas = useMemo(
    () =>
      ideas.filter((idea) => !idea.activityId || !activitiesById.has(idea.activityId)),
    [activitiesById, ideas],
  )
  const groups = useMemo(
    () =>
      trip
        ? groupIdeasByArea(trip, unplannedIdeas)
        : { areas: [] as IdeaArea[], needsCity: [] as TripIdea[], unlocated: [] as TripIdea[] },
    [trip, unplannedIdeas],
  )
  const destinations = useMemo(() => (trip ? tripDestinations(trip) : []), [trip])
  const needsLegs = destinations.length > 1 && !trip?.legs?.length
  const missingCityDates = useMemo(
    () => (trip ? missingLegDestinations(trip) : []),
    [trip],
  )
  const showCity = destinations.length > 1 || Boolean(trip?.legs?.length)
  const dayColors = useMemo(() => draftDayColors(draft), [draft])
  const dayGroups = useMemo(() => {
    if (!trip) return []
    return eachDayKey(trip.startDate, trip.endDate).map((date, index) => {
      const existing = sortActivities(
        activities
          .filter((activity) => occursOn(activity, date))
          .map((activity) => activityForDate(activity, date)),
      )
      const assignments = draft?.assignments.filter((assignment) => assignment.date === date) ?? []
      const leg = legForDate(trip, date)
      return {
        date,
        index,
        existing,
        assignments,
        leg,
        destination: legDestination(trip, leg),
        transition: transitionForDate(trip, date),
        color: dayColors.get(date),
      }
    })
  }, [activities, dayColors, draft, trip])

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
          icon={<MapPin className="h-6 w-6" />}
          title="Nothing to see here."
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

  const generateDraft = (nextPace: DraftPace = pace) => {
    const next = buildDraft({ trip, areas: groups.areas, activities, pace: nextPace })
    setPace(nextPace)
    setDraft(next)
    setError(null)
  }

  const removeDraftArea = (areaKey: string) => {
    setDraft((current) => {
      if (!current) return current
      const removed = current.assignments.find((assignment) => assignment.area.key === areaKey)
      if (!removed) return current
      const assignments = current.assignments.filter(
        (assignment) => assignment.area.key !== areaKey,
      )
      return {
        ...current,
        assignments,
        skipped: [
          ...current.skipped,
          { area: removed.area, reason: 'Removed from this draft.' },
        ],
        dayCount: new Set(assignments.map((assignment) => assignment.date)).size,
        ideaCount: assignments.reduce((sum, assignment) => sum + assignment.ideas.length, 0),
      }
    })
  }

  const applyDraft = async () => {
    if (!draft || draft.assignments.length === 0) return
    setBusy(true)
    setError(null)
    try {
      const byDate = new Map<string, typeof draft.assignments>()
      for (const assignment of draft.assignments) {
        const list = byDate.get(assignment.date) ?? []
        list.push(assignment)
        byDate.set(assignment.date, list)
      }
      const assignments = [...byDate.entries()].map(([date, list]) => ({
        date,
        destinationId: list[0]?.area.destinationId,
        ideas: list.flatMap((assignment) => orderIdeasForRoute(assignment.ideas)),
      }))
      const created = await planIdeaAssignments({
        profileId: profile.id,
        tripId: trip.id,
        assignments,
      })
      if (created.length === 0) {
        setError('No ideas were added. They may already have a day.')
        setBusy(false)
        return
      }

      toast(
        `${created.length} ${created.length === 1 ? 'idea' : 'ideas'} added across ${pluralize(
          assignments.length,
          'day',
        )}.`,
        'success',
        8000,
        {
          label: 'Undo',
          onClick: () => {
            void Promise.all(created.map((activity) => deleteActivity(activity.id)))
              .then(() => {
                toast('Draft undone. The ideas are back in the pool.', 'default')
              })
              .catch(() => {
                toast('Could not undo that draft.', 'error')
              })
          },
        },
      )
      setDraft(null)
      setBusy(false)
    } catch (cause) {
      setError(getErrorMessage(cause))
      setBusy(false)
    }
  }

  const unplacedCount = groups.needsCity.length + groups.unlocated.length

  return (
    <Page>
      <PageHeader
        eyebrow={trip.name}
        title="Plan the days"
        description="See your ideas on the map, then let Jaunt draft a balanced day-by-day plan."
        onBack={() => navigate(`/trips/${trip.id}`)}
        backLabel="Back to trip"
        showSearch={false}
      />

      <PlanMap
        trip={trip}
        areas={groups.areas}
        activities={activities}
        draft={draft}
        onSelectArea={setSelectedArea}
      />

      {draft && dayColors.size > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-1">
          {[...dayColors.entries()].map(([date, color]) => (
            <span
              key={date}
              className="inline-flex items-center gap-1.5 text-[9px] font-extrabold text-muted"
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
              {formatDay(date, 'EEE, MMM d')}
            </span>
          ))}
        </div>
      ) : null}

      {needsLegs || missingCityDates.length > 0 ? (
        <section className="mt-4 rounded-[26px] border border-sun/25 bg-sun/[0.06] p-4">
          <p className="text-xs font-extrabold text-fg">
            {needsLegs ? 'Set city dates before drafting.' : 'Some city dates are missing.'}
          </p>
          <p className="mt-1 text-[11px] font-medium leading-relaxed text-muted">
            {needsLegs
              ? 'A multi-city trip needs city dates so Jaunt can keep each area in the right city.'
              : `Add dates for ${missingCityDates
                  .map((destination) => destination.name)
                  .join(', ')} so those areas can be drafted.`}
          </p>
          <button
            type="button"
            className="btn btn-secondary mt-3 h-9 px-3 text-[10px]"
            onClick={() => setLegsOpen(true)}
          >
            <CalendarDays className="h-3.5 w-3.5" />
            Set city dates
          </button>
        </section>
      ) : null}

      {draft ? (
        <section className="mt-4 rounded-[28px] border border-coral/30 bg-[linear-gradient(145deg,rgba(255,107,74,0.12),rgba(255,255,255,0.02))] p-4">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-coral/25 bg-coral/15 text-coral">
              <Sparkles className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="eyebrow">Your draft</p>
              <p className="mt-0.5 font-display text-xl font-extrabold tracking-[-0.03em] text-fg">
                {pluralize(draft.dayCount, 'day')} · {pluralize(draft.ideaCount, 'idea')}
              </p>
              <p className="mt-1 text-[10px] font-bold text-muted">
                {draft.skipped.length > 0
                  ? `${pluralize(draft.skipped.length, 'area')} left out.`
                  : 'Every located area fits.'}
              </p>
            </div>
          </div>

          {draft.blockedReason ? (
            <p className="mt-3 rounded-xl border border-sun/20 bg-sun/[0.07] px-3 py-2 text-[11px] font-bold leading-relaxed text-sun">
              {draft.blockedReason}
            </p>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Draft pace">
            {(Object.entries(DRAFT_PACES) as Array<[DraftPace, (typeof DRAFT_PACES)[DraftPace]]>).map(
              ([key, meta]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={pace === key}
                  onClick={() => generateDraft(key)}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[9px] font-extrabold transition',
                    pace === key
                      ? 'border-coral/40 bg-coral/15 text-coral'
                      : 'border-fg/10 bg-fg/[0.03] text-muted hover:border-fg/20 hover:text-fg',
                  )}
                  title={meta.description}
                >
                  {meta.label}
                </button>
              ),
            )}
          </div>

          {draft.skipped.length > 0 ? (
            <details className="mt-3 rounded-xl border border-fg/[0.08] bg-fg/[0.025] px-3 py-2">
              <summary className="cursor-pointer text-[10px] font-extrabold text-muted">
                Why some areas were left out
              </summary>
              <ul className="mt-2 space-y-1.5">
                {draft.skipped.map((skip) => (
                  <li key={skip.area.key} className="text-[10px] font-medium leading-relaxed text-muted">
                    <span className="font-extrabold text-fg">{skip.area.label}</span> — {skip.reason}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          {error ? (
            <p role="alert" className="mt-3 text-xs font-bold text-punch">
              {error}
            </p>
          ) : null}

          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className="btn btn-secondary px-4 text-[10px]"
              onClick={() => setDraft(null)}
              disabled={busy}
            >
              Discard
            </button>
            <button
              type="button"
              className="btn btn-primary flex-1 text-[10px]"
              onClick={() => void applyDraft()}
              disabled={busy || draft.assignments.length === 0 || Boolean(draft.blockedReason)}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {busy ? 'Applying…' : 'Apply draft'}
            </button>
          </div>
        </section>
      ) : (
        <section className="mt-4 rounded-[28px] border border-fg/[0.09] bg-fg/[0.03] p-4">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-fg/10 bg-fg/[0.04] text-coral">
              <Sparkles className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-lg font-extrabold tracking-[-0.02em] text-fg">
                Let Jaunt draft the days
              </p>
              <p className="mt-1 text-[11px] font-medium leading-relaxed text-muted">
                It keeps each walking area together, avoids full days, and never moves existing
                plans. You review everything before it is saved.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary mt-3 h-10 w-full text-[11px]"
            onClick={() => generateDraft()}
            disabled={groups.areas.length === 0 || needsLegs}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Draft my days
          </button>
          {groups.areas.length === 0 ? (
            <p className="mt-2 text-center text-[10px] font-semibold text-muted/60">
              Pin at least one idea to start a draft.
            </p>
          ) : null}
        </section>
      )}

      {!draft && groups.areas.length > 0 ? (
        <section className="mt-5">
          <div className="mb-2 flex items-end justify-between gap-3">
            <div>
              <p className="eyebrow">Nearby ideas</p>
              <p className="mt-0.5 font-display text-lg font-extrabold tracking-[-0.02em] text-fg">
                Areas to place
              </p>
            </div>
            <span className="text-[10px] font-bold text-muted/50">
              {pluralize(groups.areas.length, 'area')}
            </span>
          </div>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2">
            {groups.areas.map((area) => (
              <button
                key={area.key}
                type="button"
                onClick={() => setSelectedArea(area)}
                className="min-w-[190px] max-w-[240px] shrink-0 rounded-2xl border border-fg/[0.09] bg-fg/[0.025] p-3 text-left transition hover:border-fg/20 hover:bg-fg/[0.05]"
              >
                <span className="flex items-center gap-1.5 text-[9px] font-extrabold uppercase tracking-[0.1em] text-muted/60">
                  <MapPin className="h-3 w-3" />
                  {area.destinationName}
                </span>
                <span className="mt-1 block break-words text-xs font-extrabold leading-snug text-fg">
                  {area.label}
                </span>
                <span className="mt-1 flex items-center justify-between gap-2 text-[9px] font-bold text-muted">
                  {pluralize(area.ideas.length, 'place')}
                  <ChevronRight className="h-3 w-3 shrink-0" />
                </span>
              </button>
            ))}
          </div>
          <p className="mt-1 text-[10px] font-medium text-muted/60">
            Tap an area or a map pin to plan it without drafting the whole trip.
          </p>
        </section>
      ) : null}

      {unplacedCount > 0 ? (
        <p className="mt-4 rounded-2xl border border-fg/[0.08] bg-fg/[0.025] px-3.5 py-3 text-[11px] font-medium leading-relaxed text-muted">
          {pluralize(unplacedCount, 'idea')} still need a location or city.{' '}
          <Link to={`/trips/${trip.id}/ideas`} className="font-extrabold text-coral underline underline-offset-2">
            Fix them in Ideas
          </Link>
        </p>
      ) : null}

      {unplannedIdeas.length === 0 ? (
        <div className="mt-5 rounded-[26px] border border-mint/20 bg-mint/[0.06] p-5 text-center">
          <span className="mx-auto grid h-11 w-11 place-items-center rounded-2xl border border-mint/20 bg-mint/10 text-mint">
            <CalendarDays className="h-5 w-5" />
          </span>
          <h2 className="mt-3 font-display text-lg font-extrabold tracking-[-0.02em] text-fg">
            Every idea has a day.
          </h2>
          <p className="mt-1 text-[11px] font-medium text-muted">
            Switch to Ideas to add more, or head back to the trip.
          </p>
        </div>
      ) : null}

      {dayGroups.length > 0 ? (
        <>
          <div className="mt-7 flex items-end justify-between gap-3">
            <div>
              <p className="eyebrow">The days</p>
              <p className="mt-0.5 font-display text-2xl font-extrabold tracking-[-0.03em] text-fg">
                Day by day
              </p>
            </div>
            <span className="text-[10px] font-bold text-muted/50">
              {pluralize(dayGroups.length, 'day')}
            </span>
          </div>

          <div className="mt-4 space-y-5">
            {dayGroups.map((day) => {
              const draftCount = day.assignments.reduce(
                (sum, assignment) => sum + assignment.ideas.length,
                0,
              )
              const total = day.existing.length + draftCount
              return (
                <section key={day.date} data-day-date={day.date}>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-baseline gap-2.5">
                      <span className="text-[9px] font-extrabold uppercase tracking-[0.16em] text-muted/60">
                        Day {day.index + 1}
                      </span>
                      <h3 className="font-display text-lg font-extrabold tracking-[-0.02em] text-fg">
                        {formatDay(day.date, 'EEE, MMM d')}
                      </h3>
                      {day.date === today ? (
                        <span className="rounded-full bg-coral/15 px-1.5 py-0.5 text-[8px] font-extrabold uppercase tracking-[0.08em] text-coral">
                          Today
                        </span>
                      ) : null}
                    </div>
                    {total > 0 ? (
                      <span className="rounded-full border border-fg/[0.08] bg-fg/[0.03] px-2 py-0.5 text-[9px] font-extrabold text-muted">
                        {total}
                      </span>
                    ) : null}
                  </div>

                  {showCity && day.leg ? (
                    <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-bold text-muted">
                      {day.transition ? (
                        <>
                          <Plane className="h-3.5 w-3.5 shrink-0 text-sky" />
                          <span className="text-sky">Travel day</span>
                          <span className="text-muted/50">·</span>
                          <span className="truncate text-fg">
                            {legDestination(trip, day.transition.from)?.name ?? 'Previous city'} →{' '}
                            {legDestination(trip, day.transition.to)?.name ?? 'Next city'}
                          </span>
                        </>
                      ) : (
                        <>
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate text-fg">
                            {day.destination?.name ?? 'Unknown city'}
                          </span>
                        </>
                      )}
                    </div>
                  ) : null}

                  <div className="space-y-2">
                    {day.existing.map((activity) => (
                      <ExistingPlanRow
                        key={activity.id}
                        activity={activity}
                        onOpen={() => openDetail(activity.id)}
                      />
                    ))}
                    {day.assignments.map((assignment) => (
                      <DraftAreaCard
                        key={assignment.area.key}
                        area={assignment.area}
                        color={day.color ?? '#FF6B4A'}
                        onRemove={() => removeDraftArea(assignment.area.key)}
                      />
                    ))}
                    {total === 0 ? (
                      <p className="rounded-2xl border border-dashed border-fg/10 px-3.5 py-3 text-[11px] font-medium text-muted/60">
                        Open day — nothing planned.
                      </p>
                    ) : null}
                  </div>
                </section>
              )
            })}
          </div>
        </>
      ) : null}

      {selectedArea ? (
        <PlanAreaSheet
          key={selectedArea.key}
          trip={trip}
          area={selectedArea}
          onClose={() => setSelectedArea(null)}
        />
      ) : null}

      {legsOpen ? <TripLegsSheet trip={trip} onClose={() => setLegsOpen(false)} /> : null}
    </Page>
  )
}
