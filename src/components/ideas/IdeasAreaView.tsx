import { useMemo } from 'react'
import { CalendarPlus, ChevronRight, MapPin, Plus, Sparkles } from 'lucide-react'
import type { Trip, TripIdea } from '@/types'
import { activityMeta } from '@/lib/activityMeta'
import { areaWalkLabel, groupIdeasByArea, type IdeaArea } from '@/lib/areas'
import { cssVars, hexAlpha, pluralize } from '@/lib/utils'

interface IdeasAreaViewProps {
  trip: Trip
  ideas: TripIdea[]
  onEditIdea: (idea: TripIdea) => void
  onPlanArea: (area: IdeaArea) => void
  onOpenPlan: () => void
}

function TypeIcons({ ideas }: { ideas: TripIdea[] }) {
  const types = [...new Set(ideas.map((idea) => idea.type))]
  return (
    <span className="flex shrink-0 items-center gap-1">
      {types.slice(0, 4).map((type) => {
        const meta = activityMeta(type)
        const Icon = meta.icon
        return (
          <span
            key={type}
            className="grid h-6 w-6 place-items-center rounded-lg border border-fg/[0.06]"
            style={{
              ...cssVars({ '--type-color': meta.color }),
              backgroundColor: hexAlpha(meta.color, 0.12),
              color: meta.color,
            }}
            title={meta.label}
          >
            <Icon className="h-3 w-3" />
          </span>
        )
      })}
    </span>
  )
}

function AreaCard({
  trip,
  area,
  onPlan,
}: {
  trip: Trip
  area: IdeaArea
  onPlan: () => void
}) {
  return (
    <section className="rounded-[26px] border border-fg/[0.09] bg-fg/[0.03] p-4">
      <div className="flex items-start gap-3">
        <span
          className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-fg/10"
          style={{ backgroundColor: hexAlpha(trip.color, 0.16), color: trip.color }}
        >
          <MapPin className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="eyebrow">{area.destinationName}</p>
          <h3 className="mt-0.5 break-words font-display text-lg font-extrabold leading-tight tracking-[-0.02em] text-fg">
            {area.label}
          </h3>
          <p className="mt-1 text-[10px] font-bold text-muted">
            {pluralize(area.ideas.length, 'place')} · {areaWalkLabel(area)}
          </p>
        </div>
        <TypeIcons ideas={area.ideas} />
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {area.ideas.slice(0, 4).map((idea) => (
          <span
            key={idea.id}
            className="max-w-full truncate rounded-full border border-fg/[0.08] bg-fg/[0.03] px-2.5 py-1 text-[10px] font-bold text-muted"
          >
            {idea.name}
          </span>
        ))}
        {area.ideas.length > 4 ? (
          <span className="rounded-full px-2 py-1 text-[10px] font-extrabold text-muted/50">
            +{area.ideas.length - 4} more
          </span>
        ) : null}
      </div>

      <button
        type="button"
        onClick={onPlan}
        aria-label={`Make ${area.label} a day`}
        className="btn btn-primary mt-3 h-10 w-full text-[11px]"
      >
        <CalendarPlus className="h-3.5 w-3.5" />
        Make this a day
      </button>
    </section>
  )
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

export function IdeasAreaView({
  trip,
  ideas,
  onEditIdea,
  onPlanArea,
  onOpenPlan,
}: IdeasAreaViewProps) {
  const groups = useMemo(() => groupIdeasByArea(trip, ideas), [ideas, trip])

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
      <button
        type="button"
        onClick={onOpenPlan}
        className="group flex w-full items-center gap-3 rounded-[24px] border border-coral/20 bg-[linear-gradient(135deg,rgba(255,107,74,0.1),rgba(255,255,255,0.015))] p-4 text-left transition hover:border-coral/35 hover:bg-coral/[0.07]"
      >
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-coral/20 bg-coral/10 text-coral">
          <Sparkles className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-base font-extrabold tracking-[-0.02em] text-fg">
            Open the plan board
          </span>
          <span className="mt-0.5 block text-[10px] font-semibold leading-relaxed text-muted">
            See your areas on a map and let Jaunt draft the days.
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-fg" />
      </button>

      {groups.areas.length === 0 ? (
        <div className="rounded-[26px] border border-dashed border-fg/12 p-5 text-center">
          <span className="mx-auto grid h-11 w-11 place-items-center rounded-2xl border border-fg/10 bg-fg/[0.03] text-muted">
            <MapPin className="h-5 w-5" />
          </span>
          <h2 className="mt-3 font-display text-lg font-extrabold tracking-[-0.02em] text-fg">
            Add a location to group by area.
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-[11px] font-medium leading-relaxed text-muted">
            Search for the place on an idea and Jaunt will cluster nearby ideas so you can plan them
            together.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {groups.areas.map((area) => (
            <AreaCard
              key={area.key}
              trip={trip}
              area={area}
              onPlan={() => onPlanArea(area)}
            />
          ))}
        </div>
      )}

      {groups.needsCity.length > 0 ? (
        <section>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="font-display text-base font-extrabold tracking-[-0.02em] text-fg">
              Choose a city
            </h2>
            <span className="text-[10px] font-extrabold text-muted/60">
              {groups.needsCity.length}
            </span>
          </div>
          <div className="divide-y divide-fg/[0.06] overflow-hidden rounded-[22px] border border-fg/[0.08] bg-fg/[0.025]">
            {groups.needsCity.map((idea) => (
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

      {groups.unlocated.length > 0 ? (
        <section>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="font-display text-base font-extrabold tracking-[-0.02em] text-fg">
              Add a location
            </h2>
            <span className="text-[10px] font-extrabold text-muted/60">
              {groups.unlocated.length}
            </span>
          </div>
          <div className="divide-y divide-fg/[0.06] overflow-hidden rounded-[22px] border border-fg/[0.08] bg-fg/[0.025]">
            {groups.unlocated.map((idea) => (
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

      {groups.areas.length > 0 && groups.unlocated.length > 0 ? (
        <p className="px-1 text-[10px] font-medium leading-relaxed text-muted/60">
          Only located ideas can be grouped by area. You can still add the others to a day from the
          type view.
        </p>
      ) : null}
    </div>
  )
}
