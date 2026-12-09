import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { distanceBetweenIdeas, type LocatedIdea } from '@/lib/areas'
import { activityMeta } from '@/lib/activityMeta'

interface IdeasMapProps {
  ideas: LocatedIdea[]
  selectedOrder: Map<string, number>
  onToggleIdea: (id: string) => void
}

function markerIcon(idea: LocatedIdea, order: number | undefined): L.DivIcon {
  const color = activityMeta(idea.type).color
  const inner =
    order === undefined
      ? `<div style="width:18px;height:18px;border-radius:50%;background:${color};border:2px solid rgba(12,10,18,0.65);box-shadow:0 3px 10px rgba(0,0,0,0.35);"></div>`
      : `<div style="width:28px;height:28px;border-radius:50%;background:${color};border:2px solid rgba(12,10,18,0.7);box-shadow:0 0 0 3px rgba(255,107,74,0.35),0 4px 14px rgba(0,0,0,0.35);display:grid;place-items:center;color:#120F18;font-size:11px;font-weight:900;line-height:1;">${order}</div>`
  return L.divIcon({
    className: 'jaunt-map-marker',
    html: `<div style="width:32px;height:32px;display:grid;place-items:center;">${inner}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  })
}

export function IdeasMap({ ideas, selectedOrder, onToggleIdea }: IdeasMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
  const toggleRef = useRef(onToggleIdea)
  const fittedKeyRef = useRef('')

  useEffect(() => {
    toggleRef.current = onToggleIdea
  }, [onToggleIdea])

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
      fittedKeyRef.current = ''
    }
  }, [])

  useEffect(() => {
    const layer = layerRef.current
    if (!layer) return

    layer.clearLayers()

    const ordered = ideas
      .filter((idea) => selectedOrder.has(idea.id))
      .toSorted(
        (a, b) => (selectedOrder.get(a.id) ?? 0) - (selectedOrder.get(b.id) ?? 0),
      )
    const drawRoute =
      ordered.length > 1 &&
      ordered.every(
        (idea, index) => index === 0 || distanceBetweenIdeas(ordered[index - 1], idea) <= 50_000,
      )
    if (drawRoute) {
      L.polyline(
        ordered.map((idea) => [idea.latitude, idea.longitude] as L.LatLngTuple),
        {
          color: '#FF6B4A',
          weight: 3,
          opacity: 0.8,
          dashArray: '6 8',
          lineCap: 'round',
          interactive: false,
        },
      ).addTo(layer)
    }

    for (const idea of ideas) {
      const order = selectedOrder.get(idea.id)
      const marker = L.marker([idea.latitude, idea.longitude], {
        icon: markerIcon(idea, order),
        keyboard: true,
        title: idea.name,
        riseOnHover: true,
      })
      const tooltip = document.createElement('span')
      tooltip.textContent = order === undefined ? idea.name : `${order}. ${idea.name}`
      marker.bindTooltip(tooltip, { direction: 'top', offset: [0, -14] })
      marker.on('click', () => toggleRef.current(idea.id))
      marker.addTo(layer)

      const element = marker.getElement()
      if (element) {
        element.setAttribute('role', 'button')
        element.setAttribute(
          'aria-label',
          `${order === undefined ? 'Select' : 'Deselect'} ${idea.name} on the map`,
        )
      }
    }
  }, [ideas, selectedOrder])

  useEffect(() => {
    const map = mapRef.current
    if (!map || ideas.length === 0) return

    const key = ideas
      .map((idea) => `${idea.id}:${idea.latitude},${idea.longitude}`)
      .join('|')
    if (key === fittedKeyRef.current) return
    fittedKeyRef.current = key

    if (ideas.length === 1) {
      map.setView([ideas[0].latitude, ideas[0].longitude], 14)
      return
    }
    const bounds = L.latLngBounds(
      ideas.map((idea) => [idea.latitude, idea.longitude] as L.LatLngTuple),
    )
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 })
  }, [ideas])

  return (
    <div
      role="region"
      aria-label="Map of unplanned ideas"
      className="relative h-[300px] overflow-hidden rounded-[28px] border border-fg/[0.1] bg-ink-2 sm:h-[380px]"
    >
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute right-3 top-3 z-[500] rounded-full border border-fg/10 bg-ink-2/90 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.12em] text-muted backdrop-blur">
        {ideas.length} {ideas.length === 1 ? 'place' : 'places'}
      </div>
    </div>
  )
}
