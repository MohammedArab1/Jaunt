import { useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  CalendarPlus,
  Check,
  Eye,
  EyeOff,
  Lightbulb,
  List,
  Loader2,
  MapPin,
  Pencil,
  Plus,
} from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { db } from '@/db'
import type { Activity, ActivityType, TripIdea } from '@/types'
import { ACTIVITY_TYPE_ORDER, activityMeta } from '@/lib/activityMeta'
import { formatDay } from '@/lib/dates'
import { groupIdeasByType, plannedActivity } from '@/lib/ideas'
import { createTripIdea, linkIdeaToActivity } from '@/lib/repo'
import {
  cn,
  cssVars,
  getErrorMessage,
  hexAlpha,
  pluralize,
  safeExternalUrl,
  safeHostname,
} from '@/lib/utils'
import { getFocusOrigin } from '@/lib/focusOrigin'
import { useOverlayBack } from '@/hooks/useOverlayBack'
import { useToday } from '@/hooks/useToday'
import { useProfile } from '@/context/ProfileContext'
import { useActivityViews } from '@/context/ActivityViews'
import { useToast } from '@/context/ToastContext'
import { Page } from '@/components/ui/Page'
import { PageHeader } from '@/components/ui/PageHeader'
import { EmptyState } from '@/components/ui/EmptyState'
import { ActivityEditor } from '@/components/plan/ActivityEditor'
import { IdeaSheet } from '@/components/ideas/IdeaSheet'
import { IdeasAreaView } from '@/components/ideas/IdeasAreaView'
import { PlanAreaSheet } from '@/components/ideas/PlanAreaSheet'
import type { IdeaArea } from '@/lib/areas'

function IdeaRow({
  idea,
  activity,
  onEdit,
  onPromote,
  onOpenPlan,
}: {
  idea: TripIdea
  activity: Activity | null
  onEdit: (idea: TripIdea) => void
  onPromote: (idea: TripIdea) => void
  onOpenPlan: (activityId: string) => void
}) {
  const meta = activityMeta(idea.type)
  const Icon = meta.icon
  const url = safeExternalUrl(idea.url)

  return (
    <div className="flex items-center gap-1.5 p-2.5 pl-3.5">
      <button
        type="button"
        onClick={() => onEdit(idea)}
        aria-label={`Edit ${idea.name}`}
        className="flex min-w-0 flex-1 items-start gap-3 py-1 text-left"
      >
        <span
          className="type-color-text mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-fg/[0.08]"
          style={{
            ...cssVars({ '--type-color': meta.color }),
            backgroundColor: hexAlpha(meta.color, 0.14),
          }}
        >
          <Icon className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-extrabold leading-snug text-fg">
            {idea.name}
          </span>
          {idea.location || url ? (
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-bold text-muted/60">
              {idea.location ? (
                <span className="inline-flex min-w-0 items-center gap-1">
                  <MapPin className="h-3 w-3 shrink-0" />
                  <span className="break-words">{idea.location}</span>
                </span>
              ) : null}
              {url ? <span>{safeHostname(url)}</span> : null}
            </span>
          ) : null}
          {idea.notes ? (
            <span className="mt-1 line-clamp-2 block text-[11px] font-medium leading-relaxed text-muted/70">
              {idea.notes}
            </span>
          ) : null}
        </span>
        <Pencil className="mt-1 h-3.5 w-3.5 shrink-0 text-muted/40" />
      </button>

      {activity ? (
        <button
          type="button"
          onClick={() => onOpenPlan(activity.id)}
          aria-label={`Open plan ${activity.name}`}
          className={cn(
            'shrink-0 rounded-full border px-2.5 py-1.5 text-[10px] font-extrabold transition',
            activity.completed
              ? 'border-mint/25 bg-mint/10 text-mint'
              : 'border-fg/10 bg-fg/[0.04] text-muted hover:border-fg/20 hover:text-fg',
          )}
        >
          {activity.completed ? (
            <span className="inline-flex items-center gap-1">
              <Check className="h-3 w-3" strokeWidth={3} /> Done
            </span>
          ) : (
            `Planned · ${formatDay(activity.date, 'EEE, MMM d')}`
          )}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => onPromote(idea)}
          aria-label={`Add ${idea.name} to a day`}
          className="btn btn-secondary tap-target h-9 shrink-0 px-3 text-[10px]"
        >
          <CalendarPlus className="h-3.5 w-3.5" />
          Add to a day
        </button>
      )}
    </div>
  )
}

export function TripIdeasPage() {
  const { tripId } = useParams<{ tripId: string }>()
  const { profile } = useProfile()
  const { toast } = useToast()
  const navigate = useNavigate()
  const today = useToday()
  const { openDetail } = useActivityViews()
  const inputRef = useRef<HTMLInputElement>(null)
  const promoteOriginRef = useRef<HTMLElement | null>(null)

  const [name, setName] = useState('')
  const [type, setType] = useState<ActivityType>('food')
  const [adding, setAdding] = useState(false)
  const [hidePlanned, setHidePlanned] = useState(false)
  const [view, setView] = useState<'type' | 'area'>('type')
  const [editing, setEditing] = useState<TripIdea | null>(null)
  const [promoting, setPromoting] = useState<TripIdea | null>(null)
  const [planningArea, setPlanningArea] = useState<IdeaArea | null>(null)

  const trip = useLiveQuery(async () => {
    if (!tripId) return null
    return (await db.trips.get(tripId)) ?? null
  }, [tripId])

  const ideas = useLiveQuery(
    () =>
      tripId
        ? db.tripIdeas.where('tripId').equals(tripId).toArray()
        : Promise.resolve([] as TripIdea[]),
    [tripId],
    [] as TripIdea[],
  )

  const activityIds = useMemo(
    () => [...new Set(ideas.map((idea) => idea.activityId).filter((id): id is string => Boolean(id)))],
    [ideas],
  )
  const activityIdsKey = activityIds.join('|')

  const activitiesById = useLiveQuery(
    async () => {
      const map = new Map<string, Activity>()
      if (activityIds.length === 0) return map
      for (const activity of await db.activities.bulkGet(activityIds)) {
        if (activity) map.set(activity.id, activity)
      }
      return map
    },
    [activityIdsKey],
    new Map<string, Activity>(),
  )

  // The plan editor manages its own sheet, so this page owns the Back entry.
  useOverlayBack(Boolean(promoting), () => setPromoting(null))

  const groups = useMemo(() => {
    const visible = hidePlanned
      ? ideas.filter((idea) => !plannedActivity(idea, activitiesById))
      : ideas
    return groupIdeasByType(visible)
  }, [activitiesById, hidePlanned, ideas])

  const unplannedIdeas = useMemo(
    () => ideas.filter((idea) => !plannedActivity(idea, activitiesById)),
    [activitiesById, ideas],
  )
  const locatedCount = unplannedIdeas.filter(
    (idea) =>
      typeof idea.latitude === 'number' &&
      Number.isFinite(idea.latitude) &&
      typeof idea.longitude === 'number' &&
      Number.isFinite(idea.longitude),
  ).length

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
          icon={<Lightbulb className="h-6 w-6" />}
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

  const total = ideas.length
  const planned = ideas.filter((idea) => plannedActivity(idea, activitiesById)).length
  const done = ideas.filter((idea) => plannedActivity(idea, activitiesById)?.completed).length
  const toTry = total - planned
  const plannedShare = total === 0 ? 0 : Math.round((planned / total) * 100)
  const allPlanned = total > 0 && toTry === 0
  const SelectedIcon = activityMeta(type).icon
  const addDate = today >= trip.startDate && today <= trip.endDate ? today : trip.startDate

  const addIdea = async () => {
    const value = name.trim()
    if (!value) return

    setAdding(true)
    try {
      await createTripIdea({ profileId: profile.id, tripId: trip.id, name: value, type })
      setName('')
      inputRef.current?.focus()
    } catch (cause) {
      toast(getErrorMessage(cause), 'error', 5000)
    } finally {
      setAdding(false)
    }
  }

  const startPromote = (idea: TripIdea) => {
    promoteOriginRef.current = getFocusOrigin()
    setEditing(null)
    setPromoting(idea)
  }

  return (
    <Page>
      <PageHeader
        eyebrow={trip.name}
        title="Ideas"
        description="Places and notes that don't have a day yet."
        onBack={() => navigate(`/trips/${trip.id}`)}
        backLabel="Back to trip"
        showSearch={false}
      />

      <section
        className="relative overflow-hidden rounded-[30px] border p-5"
        style={{
          borderColor: hexAlpha(trip.color, 0.26),
          background: `radial-gradient(130% 150% at 0% 0%, ${hexAlpha(trip.color, 0.32)}, transparent 58%), linear-gradient(160deg, rgba(255,255,255,0.055), rgba(255,255,255,0.018))`,
        }}
      >
        <div className="flex items-center gap-4">
          <span
            className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-fg/15"
            style={{ backgroundColor: hexAlpha(trip.color, 0.2), color: trip.color }}
          >
            <Lightbulb className="h-6 w-6" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="eyebrow">Still to try</p>
            <p className="mt-1 font-display text-3xl font-extrabold leading-none tracking-[-0.04em] text-fg">
              {toTry}
              <span className="text-lg text-muted"> of {total}</span>
            </p>
            <p className="mt-1.5 text-[11px] font-bold text-muted">
              {total === 0
                ? 'Nothing saved yet.'
                : allPlanned
                  ? 'Every idea has a day.'
                  : `${pluralize(planned, 'idea')} with a day${done > 0 ? ` · ${done} done` : ''}`}
            </p>
          </div>
          {total > 0 ? (
            <span className="hidden shrink-0 rounded-full border border-fg/10 bg-fg/[0.05] px-2.5 py-1 text-[10px] font-extrabold text-fg sm:inline">
              {plannedShare}%
            </span>
          ) : null}
        </div>

        {total > 0 ? (
          <>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-fg/10">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{ width: `${plannedShare}%`, backgroundColor: trip.color }}
              />
            </div>
            {planned > 0 ? (
              <div className="mt-3 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setHidePlanned((value) => !value)}
                  aria-pressed={hidePlanned}
                  className="inline-flex items-center gap-1.5 rounded-full px-1 py-0.5 text-[10px] font-extrabold text-muted transition hover:text-fg"
                >
                  {hidePlanned ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  {hidePlanned ? 'Show planned' : 'Hide planned'}
                </button>
                <span className="text-[10px] font-extrabold text-muted/60">
                  {pluralize(toTry, 'idea')} left
                </span>
              </div>
            ) : null}
          </>
        ) : null}
      </section>

      <section className="mt-6 rounded-[26px] border border-fg/[0.08] bg-fg/[0.025] p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="field-label mb-0">Add an idea</p>
            <p className="mt-1 text-[11px] font-semibold text-muted/70">
              Pick a type, then type what you want to remember.
            </p>
          </div>
          <span
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border"
            style={{
              backgroundColor: hexAlpha(activityMeta(type).color, 0.14),
              borderColor: hexAlpha(activityMeta(type).color, 0.3),
              color: activityMeta(type).color,
            }}
          >
            <SelectedIcon className="h-4 w-4" />
          </span>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {ACTIVITY_TYPE_ORDER.map((value) => {
            const meta = activityMeta(value)
            const Icon = meta.icon
            const active = type === value
            return (
              <button
                key={value}
                type="button"
                onClick={() => setType(value)}
                aria-pressed={active}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[10px] font-extrabold transition',
                  active
                    ? 'type-color-text'
                    : 'border-fg/10 bg-fg/[0.03] text-muted hover:border-fg/20 hover:bg-fg/[0.06]',
                )}
                style={
                  active
                    ? {
                        ...cssVars({ '--type-color': meta.color }),
                        borderColor: hexAlpha(meta.color, 0.5),
                        backgroundColor: hexAlpha(meta.color, 0.14),
                      }
                    : undefined
                }
              >
                <Icon className="h-3 w-3" />
                {meta.label}
              </button>
            )
          })}
        </div>

        <form
          className="mt-2 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void addIdea()
          }}
        >
          <input
            ref={inputRef}
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-label="Idea"
            placeholder="Ramen spot, vintage market, sunset viewpoint…"
            className="field h-11 min-w-0 flex-1 text-sm"
            maxLength={200}
            autoComplete="off"
            enterKeyHint="done"
          />
          <button
            type="submit"
            className="btn btn-primary h-11 shrink-0 px-4 text-xs"
            disabled={adding || !name.trim()}
          >
            {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Add
          </button>
        </form>
      </section>

      {total > 0 ? (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Group by"
            className="inline-flex rounded-full border border-fg/[0.09] bg-fg/[0.03] p-0.5"
          >
            <button
              type="button"
              aria-pressed={view === 'type'}
              onClick={() => setView('type')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10px] font-extrabold transition',
                view === 'type' ? 'bg-fg/10 text-fg' : 'text-muted hover:text-fg',
              )}
            >
              <List className="h-3 w-3" />
              By type
            </button>
            <button
              type="button"
              aria-pressed={view === 'area'}
              onClick={() => setView('area')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10px] font-extrabold transition',
                view === 'area' ? 'bg-fg/10 text-fg' : 'text-muted hover:text-fg',
              )}
            >
              <MapPin className="h-3 w-3" />
              By area
            </button>
          </div>
          <span className="text-[10px] font-extrabold text-muted/60">
            {view === 'area'
              ? `${locatedCount} of ${toTry} located`
              : `${toTry} still to try`}
          </span>
        </div>
      ) : null}

      {total === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={<Lightbulb className="h-6 w-6" />}
            title="No ideas yet."
            description="Save the restaurants, shops, and sights you want to get to. Give one a day when you know when."
          />
        </div>
      ) : view === 'area' ? (
        <IdeasAreaView
          trip={trip}
          ideas={unplannedIdeas}
          onEditIdea={setEditing}
          onPlanArea={setPlanningArea}
          onOpenPlan={() => navigate(`/trips/${trip.id}/plan`)}
        />
      ) : groups.length === 0 ? (
        <div className="mt-6 rounded-[26px] border border-fg/[0.08] bg-fg/[0.025] p-6 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-mint/20 bg-mint/10 text-mint">
            <Check className="h-5 w-5" strokeWidth={3} />
          </span>
          <h2 className="mt-3 font-display text-xl font-extrabold tracking-[-0.02em] text-fg">
            Every idea has a day.
          </h2>
          <p className="mt-1 text-xs font-medium text-muted">
            {pluralize(planned, 'idea')} planned. Show them to change anything.
          </p>
          <button
            type="button"
            className="btn btn-secondary mt-4"
            onClick={() => setHidePlanned(false)}
          >
            <Eye className="h-4 w-4" />
            Show planned ideas
          </button>
        </div>
      ) : (
        <div className="mt-7 space-y-6">
          {groups.map((group) => {
            const meta = activityMeta(group.type)
            const Icon = meta.icon
            return (
              <section key={group.type}>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span
                      className="type-color-text grid h-7 w-7 place-items-center rounded-xl border border-fg/[0.08]"
                      style={{
                        ...cssVars({ '--type-color': meta.color }),
                        backgroundColor: hexAlpha(meta.color, 0.14),
                      }}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <h2 className="font-display text-lg font-extrabold tracking-[-0.02em] text-fg">
                      {meta.label}
                    </h2>
                  </div>
                  <span className="text-[10px] font-extrabold text-muted/60">
                    {group.ideas.length}
                  </span>
                </div>

                <div className="divide-y divide-fg/[0.06] overflow-hidden rounded-[24px] border border-fg/[0.08] bg-fg/[0.025]">
                  {group.ideas.map((idea) => (
                    <IdeaRow
                      key={idea.id}
                      idea={idea}
                      activity={plannedActivity(idea, activitiesById)}
                      onEdit={setEditing}
                      onPromote={startPromote}
                      onOpenPlan={openDetail}
                    />
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      )}

      {editing ? (
        <IdeaSheet key={editing.id} idea={editing} trip={trip} onClose={() => setEditing(null)} />
      ) : null}

      {promoting ? (
        <ActivityEditor
          key={`promote-${promoting.id}`}
          defaults={{
            tripId: trip.id,
            destinationId: promoting.destinationId,
            date: addDate,
            type: promoting.type,
            name: promoting.name,
            location: promoting.location,
            latitude: promoting.latitude,
            longitude: promoting.longitude,
            placeId: promoting.placeId,
            url: promoting.url,
            notes: promoting.notes,
          }}
          returnFocusTo={promoteOriginRef.current}
          onClose={() => setPromoting(null)}
          onSaved={(activity) => {
            const ideaId = promoting.id
            void linkIdeaToActivity(ideaId, activity.id).catch((cause) =>
              toast(getErrorMessage(cause), 'error', 5000),
            )
          }}
        />
      ) : null}

      {planningArea ? (
        <PlanAreaSheet
          key={planningArea.key}
          trip={trip}
          area={planningArea}
          onClose={() => setPlanningArea(null)}
        />
      ) : null}
    </Page>
  )
}
