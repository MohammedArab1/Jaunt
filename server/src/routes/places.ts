import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { config } from '../config.js'

const router = Router()

const limiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many place searches. Wait a moment and try again.' },
})

interface PhotonProperties {
  name?: string
  street?: string
  housenumber?: string
  locality?: string
  district?: string
  city?: string
  county?: string
  state?: string
  country?: string
  postcode?: string
  osm_type?: string
  osm_id?: number
  osm_value?: string
  type?: string
}

interface PhotonFeature {
  properties?: PhotonProperties
  geometry?: {
    coordinates?: [number, number]
  }
}

interface PlaceResult {
  id: string
  name: string
  address?: string
  latitude: number
  longitude: number
  kind?: string
}

interface CacheEntry {
  expires: number
  results: PlaceResult[]
}

const CACHE_TTL_MS = 10 * 60 * 1000
const CACHE_MAX_ENTRIES = 250
const cache = new Map<string, CacheEntry>()

function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed || undefined
}

function uniqueParts(parts: Array<string | undefined>): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of parts) {
    const value = clean(part)
    if (!value) continue
    const key = value.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(value)
  }
  return result
}

function placeFromFeature(feature: PhotonFeature, index: number): PlaceResult | null {
  const coordinates = feature.geometry?.coordinates
  if (!coordinates || coordinates.length < 2) return null
  const [longitude, latitude] = coordinates
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null

  const properties = feature.properties ?? {}
  const street = uniqueParts([properties.housenumber, properties.street]).join(' ')
  const name =
    clean(properties.name) ||
    street ||
    clean(properties.city) ||
    clean(properties.district) ||
    clean(properties.country) ||
    'Place'

  const address = uniqueParts([
    street !== name ? street : undefined,
    properties.locality,
    properties.district,
    properties.city,
    properties.county,
    properties.state,
    properties.country,
  ]).join(', ')

  const id = `${properties.osm_type ?? 'p'}${properties.osm_id ?? index}`

  return {
    id: id.slice(0, 200),
    name: name.slice(0, 200),
    address: address ? address.slice(0, 300) : undefined,
    latitude,
    longitude,
    kind: (clean(properties.osm_value) ?? clean(properties.type))?.slice(0, 80),
  }
}

router.get('/', limiter, async (req, res) => {
  const query = String(req.query.q ?? '').trim().slice(0, 120)
  if (query.length < 2) {
    res.json({ results: [] })
    return
  }

  const rawLat =
    typeof req.query.lat === 'string' && req.query.lat.trim() ? Number(req.query.lat) : Number.NaN
  const rawLng =
    typeof req.query.lng === 'string' && req.query.lng.trim() ? Number(req.query.lng) : Number.NaN
  const hasBias =
    Number.isFinite(rawLat) &&
    Number.isFinite(rawLng) &&
    rawLat >= -90 &&
    rawLat <= 90 &&
    rawLng >= -180 &&
    rawLng <= 180
  const lat = hasBias ? rawLat : undefined
  const lng = hasBias ? rawLng : undefined
  const key = `${query.toLowerCase()}|${lat?.toFixed(2) ?? ''}|${lng?.toFixed(2) ?? ''}`

  const cached = cache.get(key)
  if (cached && cached.expires > Date.now()) {
    res.setHeader('Cache-Control', 'public, max-age=600')
    res.json({ results: cached.results })
    return
  }

  try {
    const url = new URL(config.placeSearchUrl)
    url.searchParams.set('q', query)
    url.searchParams.set('limit', '8')
    url.searchParams.set('lang', 'en')
    if (lat !== undefined && lng !== undefined) {
      url.searchParams.set('lat', String(lat))
      url.searchParams.set('lon', String(lng))
    }

    const response = await fetch(url, {
      signal: AbortSignal.timeout(8_000),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Jaunt/1.2 (self-hosted travel planner)',
      },
    })
    if (!response.ok) {
      throw new Error(`Place search returned ${response.status}`)
    }

    const data = (await response.json()) as { features?: PhotonFeature[] }
    const results = (data.features ?? [])
      .map((feature, index) => placeFromFeature(feature, index))
      .filter((place): place is PlaceResult => place !== null)

    if (cache.size >= CACHE_MAX_ENTRIES) {
      const oldest = cache.keys().next().value
      if (oldest) cache.delete(oldest)
    }
    cache.set(key, { expires: Date.now() + CACHE_TTL_MS, results })

    res.setHeader('Cache-Control', 'public, max-age=600')
    res.json({ results })
  } catch (error) {
    console.error('Place search failed:', error)
    res.status(502).json({
      error: 'Place search is unavailable right now.',
      results: [],
    })
  }
})

export default router
