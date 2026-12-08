import { useEffect, useMemo, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Activity, Trip } from '@/types'
import type { IdeaArea } from '@/lib/areas'
import { draftDayColors, type TripDraft } from '@/lib/draft'
import { tripDestinations } from '@/lib/tripDestinations'

interface PlanMapProps {
  trip: Trip
  areas: IdeaArea[]
  activities: Activity[]
  draft: TripDraft | null
  onSelectArea: (area: IdeaArea) => void
}

function markerIcon(count: number, color: string): L.DivIcon {
  return L.divIcon({
    className: 'jaunt-map-marker',
    html: `<div style="width:32px;height:32px;border-radius:50%;background:${color};border:2px solid rgba(12,10,18,0.65);box-shadow:0 4px 14px rgba(0,0,0,0.35);display:grid;place-items:center;color:#120F18;font-size:11px;font-weight:900;line-height:1;">${count}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  })
}

export function PlanMap({ trip, areas, activities, draft, onSelectArea }: PlanMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
  const selectRef = useRef(onSelectArea)

  useEffect(() => {
    selectRef.current = onSelectArea
  }, [onSelectArea])

  const destinations = useMemo(() => tripDestinations(trip), [trip])
  const dayColors = useMemo(() => draftDayColors(draft), [draft])
  const assignmentByArea = useMemo(
    () =>
      new Map(
        (draft?.assignments ?? []).map((assignment) => [assignment.area.key, assignment.date]),
      ),
    [draft],
  )

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches
    const map = L.map(container, {
      zoomControl: true,
      attributionControl: true,
      scrollWheelZoom: false,
      dragging: !coarsePointer,
      touchZoom: !coarsePointer,
      worldCopyJump: true,
    })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map)
    layerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map

    const resizeObserver = new ResizeObserver(() => map.invalidateSize())
    resizeObserver.observe(container)
    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 0)

    return () => {
      window.clearTimeout(resizeTimer)
      resizeObserver.disconnect()
      map.remove()
      mapRef.current = null
      layerRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const layer = layerRef.current
    if (!map || !layer) return

    layer.clearLayers()
    const bounds: L.LatLngExpression[] = []

    for (const activity of activities) {
      if (
        typeof activity.latitude !== 'number' ||
        typeof activity.longitude !== 'number' ||
        !Number.isFinite(activity.latitude) ||
        !Number.isFinite(activity.longitude)
      ) {
        continue
      }
      const point = L.circleMarker([activity.latitude, activity.longitude], {
        radius: 4,
        color: '#A79FB6',
        weight: 1.5,
        fillColor: '#0F0D15',
        fillOpacity: 0.9,
      })
      const tooltip = document.createElement('span')
      tooltip.textContent = activity.name
      point.bindTooltip(tooltip, { direction: 'top', offset: [0, -6] })
      point.addTo(layer)
    }

    for (const area of areas) {
      const assignedDate = assignmentByArea.get(area.key)
      const color = assignedDate ? (dayColors.get(assignedDate) ?? '#A79FB6') : '#FF6B4A'
      const marker = L.marker([area.center.latitude, area.center.longitude], {
        icon: markerIcon(area.ideas.length, color),
        keyboard: true,
        title: `${area.label}, ${area.destinationName}`,
        interactive: !draft,
      })
      const tooltip = document.createElement('span')
      tooltip.textContent = assignedDate
        ? `${area.label} · ${area.destinationName} · draft`
        : `${area.label} · ${area.destinationName}`
      marker.bindTooltip(tooltip, { direction: 'top', offset: [0, -14] })
      if (!draft) {
        marker.on('click', () => selectRef.current(area))
      }
      marker.addTo(layer)
      bounds.push([area.center.latitude, area.center.longitude])
    }

    if (bounds.length === 0) {
      for (const destination of destinations) {
        if (destination.latitude === undefined || destination.longitude === undefined) continue
        bounds.push([destination.latitude, destination.longitude])
      }
    }

    if (bounds.length === 0) {
      for (const activity of activities) {
        if (
          typeof activity.latitude !== 'number' ||
          typeof activity.longitude !== 'number' ||
          !Number.isFinite(activity.latitude) ||
          !Number.isFinite(activity.longitude)
        ) {
          continue
        }
        bounds.push([activity.latitude, activity.longitude])
      }
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], 14)
    } else if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 15 })
    } else {
      map.setView([20, 0], 2)
    }
  }, [activities, areas, assignmentByArea, dayColors, destinations, draft])

  const hasAreas = areas.length > 0
  const hasDestinations = destinations.some(
    (destination) => destination.latitude !== undefined && destination.longitude !== undefined,
  )

  return (
    <div
      role="region"
      aria-label="Map of unplanned areas"
      className="relative h-[280px] overflow-hidden rounded-[28px] border border-fg/[0.1] bg-ink-2 sm:h-[360px]"
    >
      <div ref={containerRef} className="h-full w-full" />
      {!hasAreas ? (
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-[500] w-[min(280px,80%)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-fg/10 bg-ink-2/90 px-3.5 py-2.5 text-center text-[11px] font-semibold leading-relaxed text-muted backdrop-blur">
          {hasDestinations
            ? 'Pin ideas to see walking areas on the map.'
            : 'Add a destination and pin ideas to see them on the map.'}
        </div>
      ) : null}
      <div className="pointer-events-none absolute right-3 top-3 z-[500] rounded-full border border-fg/10 bg-ink-2/90 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.12em] text-muted backdrop-blur">
        {hasAreas ? `${areas.length} areas` : 'Map'}
      </div>
    </div>
  )
}
