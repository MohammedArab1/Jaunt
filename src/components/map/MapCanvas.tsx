import { useEffect, useRef, type ReactNode } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

export interface MapMarker {
  id: string
  name: string
  latitude: number
  longitude: number
  /** Marker fill or ring color. Callers pass the plan type color. */
  color: string
  /** plan: filled badge; dot: filled pool idea; idea: hollow ring; selected: numbered. */
  kind: 'plan' | 'dot' | 'idea' | 'selected'
  /** Small label inside the marker: a trip day, stop number, or selection order. */
  badge?: string
  /** Faded when another day is focused. */
  dimmed?: boolean
  completed?: boolean
  ariaLabel: string
  tooltip: string
  onClick: () => void
}

export interface MapRoute {
  points: Array<[number, number]>
  color?: string
}

interface MapCanvasProps {
  markers: MapMarker[]
  routes?: MapRoute[]
  ariaLabel: string
  countLabel?: string
  /** Used to frame the map when nothing is pinned. */
  fallbackPoints?: Array<[number, number]>
  className?: string
  emptyOverlay?: ReactNode
  /** Allow touch panning and pinch zoom. Off for maps embedded in scrollable forms. */
  pannable?: boolean
  /** Increment to recenter the map on the current markers. */
  fitRequest?: number
}

const DEFAULT_ROUTE_COLOR = '#FF6B4A'
const DIM_OPACITY = '0.28'

function markerIcon(marker: MapMarker): L.DivIcon {
  const badge = marker.badge ?? ''
  const completed = marker.completed
    ? '<span style="position:absolute;right:-3px;bottom:-3px;width:13px;height:13px;border-radius:50%;background:#4ADE97;border:2px solid #120F18;display:grid;place-items:center;color:#120F18;font-size:8px;font-weight:900;">✓</span>'
    : ''

  let inner: string
  if (marker.kind === 'dot') {
    inner = `<div style="width:18px;height:18px;border-radius:50%;background:${marker.color};border:2px solid rgba(12,10,18,0.65);box-shadow:0 3px 10px rgba(0,0,0,0.35);"></div>`
  } else if (marker.kind === 'idea') {
    inner = `<div style="width:20px;height:20px;border-radius:50%;background:var(--color-surface-2,#201c2b);border:3px solid ${marker.color};box-shadow:0 3px 10px rgba(0,0,0,0.35);"></div>`
  } else if (marker.kind === 'selected') {
    inner = `<div style="position:relative;width:28px;height:28px;border-radius:50%;background:${marker.color};border:2px solid rgba(12,10,18,0.7);box-shadow:0 0 0 3px rgba(255,107,74,0.35),0 4px 14px rgba(0,0,0,0.35);display:grid;place-items:center;color:#120F18;font-size:11px;font-weight:900;line-height:1;">${badge}${completed}</div>`
  } else {
    const badgeContent = badge
      ? badge
      : '<span style="display:block;width:6px;height:6px;border-radius:50%;background:rgba(18,15,24,0.55);"></span>'
    inner = `<div style="position:relative;width:26px;height:26px;border-radius:50%;background:${marker.color};border:2px solid rgba(12,10,18,0.7);box-shadow:0 4px 12px rgba(0,0,0,0.35);display:grid;place-items:center;color:#120F18;font-size:10px;font-weight:900;line-height:1;">${badgeContent}${completed}</div>`
  }

  return L.divIcon({
    className: 'jaunt-map-marker',
    html: `<div style="width:32px;height:32px;display:grid;place-items:center;">${inner}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  })
}

function fitKey(markers: MapMarker[], fallbackPoints: Array<[number, number]>): string {
  const active = markers.filter((marker) => !marker.dimmed)
  const points = active.length > 0 ? active : markers
  const markerKey = points.map((marker) => `${marker.id}:${marker.latitude},${marker.longitude}`)
  return [...markerKey, ...fallbackPoints.map(([lat, lng]) => `f:${lat},${lng}`)].join('|')
}

export function MapCanvas({
  markers,
  routes = [],
  ariaLabel,
  countLabel,
  fallbackPoints = [],
  className,
  emptyOverlay,
  pannable = false,
  fitRequest = 0,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
  const fittedKeyRef = useRef('')

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches
    const map = L.map(container, {
      zoomControl: true,
      attributionControl: true,
      scrollWheelZoom: false,
      dragging: pannable || !coarsePointer,
      touchZoom: pannable || !coarsePointer,
      worldCopyJump: true,
    })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map)
    layerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map

    // Load a view before markers are added so Leaflet creates their elements
    // synchronously and the accessibility attributes below stick.
    map.setView([20, 0], 2)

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
  }, [pannable])

  useEffect(() => {
    const layer = layerRef.current
    if (!layer) return

    layer.clearLayers()

    for (const route of routes) {
      if (route.points.length < 2) continue
      L.polyline(route.points, {
        color: route.color ?? DEFAULT_ROUTE_COLOR,
        weight: 3,
        opacity: 0.8,
        dashArray: '6 8',
        lineCap: 'round',
        interactive: false,
      }).addTo(layer)
    }

    for (const marker of markers) {
      const handle = L.marker([marker.latitude, marker.longitude], {
        icon: markerIcon(marker),
        keyboard: true,
        title: marker.name,
        riseOnHover: true,
      })
      handle.setZIndexOffset(marker.dimmed ? -1000 : 1000)

      const tooltip = document.createElement('span')
      tooltip.textContent = marker.tooltip
      handle.bindTooltip(tooltip, { direction: 'top', offset: [0, -14] })
      handle.on('click', marker.onClick)
      handle.addTo(layer)

      const element = handle.getElement()
      if (element) {
        element.setAttribute('role', 'button')
        element.setAttribute('aria-label', marker.ariaLabel)
        if (marker.dimmed) element.style.opacity = DIM_OPACITY
      }
    }
  }, [markers, routes, pannable])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    const active = markers.filter((marker) => !marker.dimmed)
    const framed = active.length > 0 ? active : markers
    const points: Array<[number, number]> =
      framed.length > 0
        ? framed.map((marker) => [marker.latitude, marker.longitude])
        : fallbackPoints

    const key = `${fitKey(markers, fallbackPoints)}|${fitRequest}`
    if (key === fittedKeyRef.current) return
    fittedKeyRef.current = key

    if (points.length === 0) {
      map.setView([20, 0], 2)
    } else if (points.length === 1) {
      map.setView(points[0], 14)
    } else {
      map.fitBounds(L.latLngBounds(points), { padding: [36, 36], maxZoom: 15 })
    }
  }, [fallbackPoints, fitRequest, markers, pannable])

  return (
    <div
      role="region"
      aria-label={ariaLabel}
      className={
        className ??
        'relative h-[300px] overflow-hidden rounded-[28px] border border-fg/[0.1] bg-ink-2 sm:h-[380px]'
      }
    >
      <div ref={containerRef} className="h-full w-full" />
      {countLabel ? (
        <div className="pointer-events-none absolute right-3 top-3 z-[500] rounded-full border border-fg/10 bg-ink-2/90 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.12em] text-muted backdrop-blur">
          {countLabel}
        </div>
      ) : null}
      {emptyOverlay ? (
        <div className="pointer-events-none absolute inset-0 z-[500] grid place-items-center p-6">
          {emptyOverlay}
        </div>
      ) : null}
    </div>
  )
}
