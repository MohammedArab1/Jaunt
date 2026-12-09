import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarDays, Loader2, MapPin, Plus, X } from 'lucide-react'
import type { Activity, Trip } from '@/types'
import { db } from '@/db'
import { activityMeta } from '@/lib/activityMeta'
import { activityEndDate, eachDayKey, formatDay } from '@/lib/dates'
import {
  distanceBetweenIdeas,
  formatDistance,
  orderIdeasForRoute,
  walkMinutes,
  type LocatedIdea,
} from '@/lib/areas'
import { planIdeasOnDay, deleteActivity } from '@/lib/repo'
import { tripDestinations } from '@/lib/tripDestinations'
import { cn, cssVars, getErrorMessage, hexAlpha, pluralize } from '@/lib/utils'
import { useProfile } from '@/context/ProfileContext'
import { useToast } from '@/context/ToastContext'
import { Sheet } from '@/components/ui/Sheet'

interface PlanIdeasSheetProps {
  trip: Trip
  ideas: LocatedIdea[]
  destinationId?: string
  /** Preselect a day, for example the day currently focused on the trip map. */
  initialDate?: string
  onClose: () => void
  onPlanned?: (date: string) => void
}

interface DayOption {
  date: string
  count: number
}

export function PlanIdeasSheet({
  trip,
  ideas,
  destinationId,
  initialDate,
  onClose,
  onPlanned,
}: PlanIdeasSheetProps) {
  const { profile } = useProfile()
  const { toast } = useToast()
  const activities = useLiveQuery(
    () => db.activities.where('tripId').equals(trip.id).toArray(),
    [trip.id],
    [] as Activity[],
  )
  const [selectedDay, setSelectedDay] = useState('')
  const [dayTouched, setDayTouched] = useState(false)
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const destination = useMemo(
    () => tripDestinations(trip).find((item) => item.id === destinationId),
    [destinationId, trip],
  )

  const days = useMemo<DayOption[]>(() => {
    const tripDays = eachDayKey(trip.startDate, trip.endDate)
    const daySet = new Set(tripDays)
    const counts = new Map<string, number>()
    for (const activity of activities) {
      for (const date of eachDayKey(activity.date, activityEndDate(activity))) {
        if (daySet.has(date)) counts.set(date, (counts.get(date) ?? 0) + 1)
      }
    }
    return tripDays.map((date) => ({
      date,
      count: counts.get(date) ?? 0,
    }))
  }, [activities, trip.endDate, trip.startDate])

  const recommendedDay = useMemo(
    () =>
      days.toSorted(
        (a, b) => a.count - b.count || a.date.localeCompare(b.date),
      )[0]?.date ?? '',
    [days],
  )

  const preferredDay = useMemo(() => {
    if (initialDate && days.some((day) => day.date === initialDate)) return initialDate
    return recommendedDay
  }, [days, initialDate, recommendedDay])

  useEffect(() => {
    if (days.length === 0) {
      setSelectedDay('')
      return
    }
    if (!dayTouched || !days.some((day) => day.date === selectedDay)) {
      setSelectedDay(preferredDay || days[0].date)
    }
  }, [dayTouched, days, preferredDay, selectedDay])

  const selectedIdeas = ideas.filter((idea) => !excluded.has(idea.id))
  const orderedIdeas = orderIdeasForRoute(selectedIdeas)
  const excludedIdeas = ideas.filter((idea) => excluded.has(idea.id))
  const selectedDayOption = days.find((day) => day.date === selectedDay)
  const routeDistance = orderedIdeas.reduce(
    (total, idea, index) =>
      index === 0 ? 0 : total + distanceBetweenIdeas(orderedIdeas[index - 1], idea),
    0,
  )
  const hasLongJump = orderedIdeas.some(
    (idea, index) =>
      index > 0 && distanceBetweenIdeas(orderedIdeas[index - 1], idea) > 50_000,
  )
  const routeLabel =
    orderedIdeas.length <= 1
      ? 'Single stop'
      : hasLongJump
        ? `${pluralize(orderedIdeas.length, 'stop')} · multiple cities`
        : `${pluralize(orderedIdeas.length, 'stop')} · ≈ ${walkMinutes(routeDistance)} min walking`

  const toggleIdea = (id: string) => {
    setExcluded((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const save = async () => {
    if (!profile || !selectedDay || orderedIdeas.length === 0) return
    setBusy(true)
    setError(null)
    try {
      const created = await planIdeasOnDay({
        profileId: profile.id,
        tripId: trip.id,
        date: selectedDay,
        destinationId,
        ideas: orderedIdeas,
      })
      if (created.length === 0) {
        setError('Those ideas already have a day.')
        setBusy(false)
        return
      }

      toast(
        `${created.length} ${created.length === 1 ? 'idea' : 'ideas'} added to ${formatDay(
          selectedDay,
          'EEE, MMM d',
        )}.`,
        'success',
        7000,
        {
          label: 'Undo',
          onClick: () => {
            void Promise.all(created.map((activity) => deleteActivity(activity.id)))
              .then(() => {
                toast('Plans removed. The ideas are back in the pool.', 'default')
              })
              .catch(() => {
                toast('Could not undo those plans.', 'error')
              })
          },
        },
      )
      onPlanned?.(selectedDay)
      onClose()
    } catch (cause) {
      setError(getErrorMessage(cause))
      setBusy(false)
    }
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title="Add selected to a day"
      description={`${pluralize(ideas.length, 'idea')}${
        destination ? ` in ${destination.name}` : ''
      }`}
      footer={
        <div className="flex gap-2.5">
          <button type="button" className="btn btn-secondary px-6" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary min-w-0 flex-1 px-3 text-[11px]"
            onClick={() => void save()}
            disabled={busy || !selectedDay || orderedIdeas.length === 0}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarDays className="h-4 w-4" />}
            {busy
              ? 'Adding…'
              : selectedDay
                ? `Add ${pluralize(orderedIdeas.length, 'plan')} to ${formatDay(
                    selectedDay,
                    'EEE, MMM d',
                  )}`
                : 'Pick a day'}
          </button>
        </div>
      }
    >
      <div className="space-y-5 pb-1">
        {error ? (
          <p
            role="alert"
            className="rounded-xl border border-punch/20 bg-punch/10 px-3 py-2.5 text-xs font-bold leading-relaxed text-punch"
          >
            {error}
          </p>
        ) : null}

        <div className="rounded-2xl border border-fg/[0.08] bg-fg/[0.025] p-3.5">
          <p className="text-xs font-extrabold text-fg">{routeLabel}</p>
          <p className="mt-1 text-[11px] font-medium leading-relaxed text-muted">
            Stops are ordered by walking distance. You can remove any you don’t want; add times
            later.
          </p>
        </div>

        {days.length === 0 ? (
          <p className="rounded-2xl border border-sun/20 bg-sun/[0.06] px-3.5 py-3 text-[11px] font-bold leading-relaxed text-sun">
            This trip has no days to plan. Check its start and end dates on the trip page.
          </p>
        ) : (
          <>
            <div>
              <p className="field-label">Which day?</p>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Day">
                {days.map((day) => {
                  const active = day.date === selectedDay
                  const recommended = day.date === recommendedDay
                  return (
                    <button
                      key={day.date}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        setSelectedDay(day.date)
                        setDayTouched(true)
                      }}
                      className={cn(
                        'relative rounded-2xl border p-3 text-left transition',
                        active
                          ? 'border-coral/45 bg-coral/[0.09]'
                          : 'border-fg/[0.08] bg-fg/[0.025] hover:border-fg/15 hover:bg-fg/[0.05]',
                      )}
                    >
                      <span className="block text-[9px] font-extrabold uppercase tracking-[0.12em] text-muted/60">
                        {formatDay(day.date, 'EEE')}
                      </span>
                      <span className="mt-0.5 block font-display text-lg font-extrabold tracking-[-0.02em] text-fg">
                        {formatDay(day.date, 'MMM d')}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1 text-[9px] font-bold text-muted">
                        {day.count === 0 ? 'Open day' : pluralize(day.count, 'plan')}
                      </span>
                      {recommended ? (
                        <span className="absolute right-2 top-2 rounded-full bg-mint/15 px-1.5 py-0.5 text-[8px] font-extrabold uppercase tracking-[0.06em] text-mint">
                          Best fit
                        </span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="field-label mb-0">Stops</p>
                <span className="text-[10px] font-extrabold text-muted/60">
                  {orderedIdeas.length} of {ideas.length}
                </span>
              </div>

              <div className="space-y-2">
                {orderedIdeas.map((idea, index) => {
                  const meta = activityMeta(idea.type)
                  const Icon = meta.icon
                  const previous = orderedIdeas[index - 1]
                  const distance = previous ? distanceBetweenIdeas(previous, idea) : null
                  return (
                    <div
                      key={idea.id}
                      className="flex items-center gap-2 rounded-2xl border border-fg/[0.07] bg-fg/[0.02] p-2.5"
                    >
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-fg/10 bg-fg/[0.04] text-[10px] font-extrabold text-muted">
                        {index + 1}
                      </span>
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
                          {idea.name}
                        </span>
                        <span className="mt-0.5 block text-[9px] font-bold text-muted/60">
                          {distance === null
                            ? idea.location || 'Start here'
                            : `${formatDistance(distance)} from ${previous.name}`}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleIdea(idea.id)}
                        aria-label={`Remove ${idea.name} from this day`}
                        className="btn-icon h-9 w-9 shrink-0 border-fg/10 text-muted hover:text-punch"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )
                })}
              </div>

              {excludedIdeas.length > 0 ? (
                <div className="mt-3">
                  <p className="mb-1.5 text-[9px] font-extrabold uppercase tracking-[0.12em] text-muted/50">
                    Not this time
                  </p>
                  <div className="space-y-1.5">
                    {excludedIdeas.map((idea) => (
                      <button
                        key={idea.id}
                        type="button"
                        onClick={() => toggleIdea(idea.id)}
                        className="flex w-full items-center gap-2 rounded-xl border border-dashed border-fg/10 px-2.5 py-2 text-left text-xs font-bold text-muted transition hover:border-fg/20 hover:text-fg"
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{idea.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            {selectedDayOption ? (
              <p className="flex items-start gap-1.5 text-[10px] font-medium leading-relaxed text-muted/60">
                <MapPin className="mt-0.5 h-3 w-3 shrink-0" />
                Plans are added without times. {formatDay(selectedDay, 'EEEE')} has{' '}
                {selectedDayOption.count === 0
                  ? 'no plans yet'
                  : pluralize(selectedDayOption.count, 'plan')}
                .
              </p>
            ) : null}
          </>
        )}
      </div>
    </Sheet>
  )
}
