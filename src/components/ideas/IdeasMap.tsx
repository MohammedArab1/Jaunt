import { useMemo } from 'react'
import { activityMeta } from '@/lib/activityMeta'
import { distanceBetweenIdeas, type LocatedIdea } from '@/lib/areas'
import { MapCanvas, type MapMarker, type MapRoute } from '@/components/map/MapCanvas'

interface IdeasMapProps {
  ideas: LocatedIdea[]
  selectedOrder: Map<string, number>
  onToggleIdea: (id: string) => void
}

export function IdeasMap({ ideas, selectedOrder, onToggleIdea }: IdeasMapProps) {
  const markers = useMemo<MapMarker[]>(
    () =>
      ideas.map((idea) => {
        const order = selectedOrder.get(idea.id)
        return {
          id: idea.id,
          name: idea.name,
          latitude: idea.latitude,
          longitude: idea.longitude,
          color: activityMeta(idea.type).color,
          kind: order === undefined ? 'dot' : 'selected',
          badge: order === undefined ? undefined : String(order),
          ariaLabel: `${order === undefined ? 'Select' : 'Deselect'} ${idea.name} on the map`,
          tooltip: order === undefined ? idea.name : `${order}. ${idea.name}`,
          onClick: () => onToggleIdea(idea.id),
        }
      }),
    [ideas, onToggleIdea, selectedOrder],
  )

  const routes = useMemo<MapRoute[]>(() => {
    const ordered = ideas
      .filter((idea) => selectedOrder.has(idea.id))
      .toSorted((a, b) => (selectedOrder.get(a.id) ?? 0) - (selectedOrder.get(b.id) ?? 0))
    const drawRoute =
      ordered.length > 1 &&
      ordered.every(
        (idea, index) => index === 0 || distanceBetweenIdeas(ordered[index - 1], idea) <= 50_000,
      )
    if (!drawRoute) return []
    return [
      {
        points: ordered.map((idea) => [idea.latitude, idea.longitude] as [number, number]),
      },
    ]
  }, [ideas, selectedOrder])

  return (
    <MapCanvas
      markers={markers}
      routes={routes}
      ariaLabel="Map of unplanned ideas"
      countLabel={`${ideas.length} ${ideas.length === 1 ? 'place' : 'places'}`}
      pannable
    />
  )
}
