import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarPlus, Check, MapPin, Plus, Route, X } from 'lucide-react'
import type { Trip, TripIdea } from '@/types'
import { activityMeta } from '@/lib/activityMeta'
import {
  distanceBetweenIdeas,
  formatDistance,
  isLocatedIdea,
  orderIdeasForRoute,
  walkMinutes,
  type LocatedIdea,
} from '@/lib/areas'
import { tripDestinations } from '@/lib/tripDestinations'
import { cn, cssVars, hexAlpha, pluralize } from '@/lib/utils'
import { IdeasMap } from './IdeasMap'
import { PlanIdeasSheet } from './PlanIdeasSheet'

interface IdeasAreaViewProps {
  trip: Trip
  ideas: TripIdea[]
  onEditIdea: (idea: TripIdea) => void
}

function IdeaPromptRow({
  idea,
  action,
  onEdit,
}: {
  idea: TripIdea
  action: string
  onEdit: () => void
}) {
  const meta = activityMeta(idea.type)
  const Icon = meta.icon
  return (
    <button
      type="button"
      onClick={onEdit}
      className="flex w-full items-center gap-3 p-3 text-left transition hover:bg-fg/[0.03]"
    >
      <span
        className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-fg/[0.06]"
        style={{
          ...cssVars({ '--type-color': meta.color }),
          backgroundColor: hexAlpha(meta.color, 0.12),
          color: meta.color,
        }}
      >
        <Icon className="h-3.5 w-3.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-extrabold text-fg">{idea.name}</span>
        <span className="mt-0.5 block truncate text-[10px] font-semibold text-muted/60">
          {idea.location || 'No place yet'}
        </span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-fg/10 bg-fg/[0.03] px-2.5 py-1 text-[9px] font-extrabold text-muted">
        <Plus className="h-3 w-3" />
        {action}
      </span>
    </button>
  )
}

interface PlanningSelection {
  ideas: LocatedIdea[]
  destinationId?: string
}

export function IdeasAreaView({ trip, ideas, onEditIdea }: IdeasAreaViewProps) {
  const destinations = useMemo(() => tripDestinations(trip), [trip])
  const destinationIds = useMemo(
    () => new Set(destinations.map((destination) => destination.id)),
    [destinations],
  )
  const locatedIdeas = useMemo(() => ideas.filter(isLocatedIdea), [ideas])
  const unlocated = useMemo(() => ideas.filter((idea) => !isLocatedIdea(idea)), [ideas])
  const needsCity = useMemo(() => {
    if (destinations.length === 1) return []
    return locatedIdeas.filter(
      (idea) => !idea.destinationId || !destinationIds.has(idea.destinationId),
    )
  }, [destinationIds, destinations.length, locatedIdeas])

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [planning, setPlanning] = useState<PlanningSelection | null>(null)

  useEffect(() => {
    setSelectedIds((current) => {
      if (current.size === 0) return current
      const available = new Set(ideas.map((idea) => idea.id))
      const next = new Set([...current].filter((id) => available.has(id)))
      return next.size === current.size ? current : next
    })
  }, [ideas])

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
  const routeSegments = useMemo(
    () =>
      orderedSelected.map((idea, index) =>
        index === 0 ? null : distanceBetweenIdeas(orderedSelected[index - 1], idea),
      ),
    [orderedSelected],
  )
  const routeDistance = routeSegments.reduce<number>(
    (total, distance) => total + (distance ?? 0),
    0,
  )
  const hasLongJump = routeSegments.some((distance) => distance !== null && distance > 50_000)
  const routeLabel =
    orderedSelected.length <= 1
      ? 'Single stop'
      : hasLongJump
        ? 'Multiple cities'
        : `≈ ${walkMinutes(routeDistance)} min walking`

  const commonDestinationId = useMemo(() => {
    if (orderedSelected.length === 0) return undefined
    if (destinations.length === 1) return destinations[0].id
    const ids = new Set(orderedSelected.map((idea) => idea.destinationId ?? ''))
    if (ids.size !== 1) return undefined
    const [id] = ids
    return id || undefined
  }, [destinations, orderedSelected])

  if (ideas.length === 0) {
    return (
      <div className="mt-6 rounded-[26px] border border-mint/20 bg-mint/[0.06] p-6 text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-mint/20 bg-mint/10 text-mint">
          <MapPin className="h-5 w-5" />
        </span>
        <h2 className="mt-3 font-display text-xl font-extrabold tracking-[-0.02em] text-fg">
          Every idea has a day.
        </h2>
        <p className="mt-1 text-xs font-medium text-muted">
          Switch back to type view to see what is already planned.
        </p>
      </div>
    )
  }

  return (
    <div className="mt-6 space-y-5">
      {locatedIdeas.length === 0 ? (
        <div className="rounded-[26px] border border-dashed border-fg/12 p-5 text-center">
          <span className="mx-auto grid h-11 w-11 place-items-center rounded-2xl border border-fg/10 bg-fg/[0.03] text-muted">
            <MapPin className="h-5 w-5" />
          </span>
          <h2 className="mt-3 font-display text-lg font-extrabold tracking-[-0.02em] text-fg">
            Pin a place to see it on the map.
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-[11px] font-medium leading-relaxed text-muted">
            Search for the place on an idea and its pin will appear here so you can group it with
            nearby stops.
          </p>
        </div>
      ) : (
        <>
          <IdeasMap
            ideas={locatedIdeas}
            selectedOrder={selectedOrder}
            onToggleIdea={toggleIdea}
          />
          <p className="mt-1 px-1 text-[10px] font-medium leading-relaxed text-muted/60">
            Drag to move and pinch to zoom.
          </p>

          {orderedSelected.length > 0 ? (
            <section className="rounded-[26px] border border-coral/25 bg-[linear-gradient(145deg,rgba(255,107,74,0.12),rgba(255,255,255,0.02))] p-4">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-coral/25 bg-coral/15 text-coral">
                  <Route className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="eyebrow">Your day</p>
                  <p className="mt-0.5 font-display text-xl font-extrabold tracking-[-0.03em] text-fg">
                    {pluralize(orderedSelected.length, 'idea')} selected
                  </p>
                  <p className="mt-1 text-[10px] font-bold text-muted">{routeLabel}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="shrink-0 rounded-full px-2 py-1 text-[10px] font-extrabold text-muted transition hover:text-fg"
                >
                  Clear
                </button>
              </div>

              <ol className="mt-3 space-y-2">
                {orderedSelected.map((idea, index) => {
                  const meta = activityMeta(idea.type)
                  const Icon = meta.icon
                  const distance = routeSegments[index]
                  return (
                    <li
                      key={idea.id}
                      className="flex items-center gap-2 rounded-2xl border border-fg/[0.07] bg-fg/[0.025] p-2.5"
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
                            : `${formatDistance(distance)} from ${orderedSelected[index - 1].name}`}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleIdea(idea.id)}
                        aria-label={`Remove ${idea.name} from selection`}
                        className="btn-icon h-9 w-9 shrink-0 border-fg/10 text-muted hover:text-punch"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  )
                })}
              </ol>

              <button
                type="button"
                onClick={() =>
                  setPlanning({ ideas: orderedSelected, destinationId: commonDestinationId })
                }
                className="btn btn-primary mt-3 h-10 w-full text-[11px]"
              >
                <CalendarPlus className="h-3.5 w-3.5" />
                Add {pluralize(orderedSelected.length, 'idea')} to a day
              </button>
            </section>
          ) : null}

          <section className="rounded-[24px] border border-fg/[0.08] bg-fg/[0.025] p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="field-label mb-0">Select ideas</p>
                <p className="mt-1 text-[11px] font-medium leading-relaxed text-muted/70">
                  Tap pins on the map, or names here, to build a day. Nearby places make an easy
                  walking route.
                </p>
              </div>
              <span className="shrink-0 rounded-full border border-fg/10 bg-fg/[0.03] px-2 py-1 text-[9px] font-extrabold text-muted">
                {pluralize(locatedIdeas.length, 'place')}
              </span>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {locatedIdeas.map((idea) => {
                const meta = activityMeta(idea.type)
                const Icon = meta.icon
                const active = selectedIds.has(idea.id)
                return (
                  <button
                    key={idea.id}
                    type="button"
                    aria-pressed={active}
                    aria-label={`${active ? 'Remove' : 'Add'} ${idea.name} ${
                      active ? 'from' : 'to'
                    } your selection`}
                    onClick={() => toggleIdea(idea.id)}
                    className={cn(
                      'inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[10px] font-extrabold transition',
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
                    <Icon className="h-3 w-3 shrink-0" />
                    <span className="max-w-[170px] truncate">{idea.name}</span>
                    {active ? (
                      <Check className="h-3 w-3 shrink-0" strokeWidth={3} />
                    ) : (
                      <Plus className="h-3 w-3 shrink-0 opacity-60" />
                    )}
                  </button>
                )
              })}
            </div>
          </section>
        </>
      )}

      {needsCity.length > 0 ? (
        <section>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="font-display text-base font-extrabold tracking-[-0.02em] text-fg">
              Choose a city
            </h2>
            <span className="text-[10px] font-extrabold text-muted/60">{needsCity.length}</span>
          </div>
          <div className="divide-y divide-fg/[0.06] overflow-hidden rounded-[22px] border border-fg/[0.08] bg-fg/[0.025]">
            {needsCity.map((idea) => (
              <IdeaPromptRow
                key={idea.id}
                idea={idea}
                action="Choose city"
                onEdit={() => onEditIdea(idea)}
              />
            ))}
          </div>
        </section>
      ) : null}

      {unlocated.length > 0 ? (
        <section>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="font-display text-base font-extrabold tracking-[-0.02em] text-fg">
              Add a location
            </h2>
            <span className="text-[10px] font-extrabold text-muted/60">{unlocated.length}</span>
          </div>
          <div className="divide-y divide-fg/[0.06] overflow-hidden rounded-[22px] border border-fg/[0.08] bg-fg/[0.025]">
            {unlocated.map((idea) => (
              <IdeaPromptRow
                key={idea.id}
                idea={idea}
                action="Add location"
                onEdit={() => onEditIdea(idea)}
              />
            ))}
          </div>
        </section>
      ) : null}

      {locatedIdeas.length > 0 && unlocated.length > 0 ? (
        <p className="px-1 text-[10px] font-medium leading-relaxed text-muted/60">
          Only ideas with a pinned place appear on the map. You can still add the others to a day from
          the type view.
        </p>
      ) : null}

      {planning ? (
        <PlanIdeasSheet
          key={planning.ideas.map((idea) => idea.id).join('|')}
          trip={trip}
          ideas={planning.ideas}
          destinationId={planning.destinationId}
          onClose={() => setPlanning(null)}
          onPlanned={() => setSelectedIds(new Set())}
        />
      ) : null}
    </div>
  )
}
