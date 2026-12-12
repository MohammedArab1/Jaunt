import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { config } from '../config.js'

const router = Router()

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search'
const PHOTON_RETRY_MS = 60_000
const USER_AGENT = 'Jaunt/1.2 (self-hosted travel planner)'
const SHORT_MAP_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl'])

const limiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many place searches. Wait a moment and try again.' },
})

function isAllowedMapRedirect(host: string): boolean {
  const lower = host.toLowerCase()
  return (
    SHORT_MAP_HOSTS.has(lower) ||
    lower === 'maps.google.com' ||
    lower === 'maps.apple.com' ||
    /(^|\.)google\.[a-z]{2,}(\.[a-z]{2,})?$/.test(lower)
  )
}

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

interface NominatimResult {
  place_id?: number
  osm_type?: string
  osm_id?: number
  lat?: string
  lon?: string
  name?: string
  display_name?: string
  type?: string
  class?: string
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

// The public Nominatim service asks for at most one request per second.
let lastNominatimRequestAt = 0
let nominatimQueue: Promise<unknown> = Promise.resolve()
// When Photon is unavailable, skip it briefly instead of waiting on it for
// every keystroke. The circuit closes again automatically after a minute.
let photonRetryAt = 0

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

function placeFromNominatim(item: NominatimResult, index: number): PlaceResult | null {
  const latitude = Number(item.lat)
  const longitude = Number(item.lon)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null

  const display = clean(item.display_name)
  const name = clean(item.name) || display?.split(',')[0]?.trim() || 'Place'
  const addressParts = display?.split(',').map((part) => part.trim()).filter(Boolean) ?? []
  if (addressParts[0]?.toLowerCase() === name.toLowerCase()) addressParts.shift()

  const id = `${item.osm_type ?? 'n'}${item.osm_id ?? item.place_id ?? index}`

  return {
    id: id.slice(0, 200),
    name: name.slice(0, 200),
    address: addressParts.length > 0 ? addressParts.join(', ').slice(0, 300) : undefined,
    latitude,
    longitude,
    kind: (clean(item.type) ?? clean(item.class))?.slice(0, 80),
  }
}

async function searchPhoton(
  query: string,
  lat: number | undefined,
  lng: number | undefined,
): Promise<PlaceResult[]> {
  const url = new URL(config.placeSearchUrl)
  url.searchParams.set('q', query)
  url.searchParams.set('limit', '8')
  url.searchParams.set('lang', 'en')
  if (lat !== undefined && lng !== undefined) {
    url.searchParams.set('lat', String(lat))
    url.searchParams.set('lon', String(lng))
  }

  const response = await fetch(url, {
    signal: AbortSignal.timeout(2_500),
    headers: {
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
    },
  })
  if (!response.ok) {
    throw new Error(`Photon place search returned ${response.status}`)
  }

  const data = (await response.json()) as { features?: PhotonFeature[] }
  return (data.features ?? [])
    .map((feature, index) => placeFromFeature(feature, index))
    .filter((place): place is PlaceResult => place !== null)
}

function scheduleNominatim<T>(task: () => Promise<T>): Promise<T> {
  const run = nominatimQueue.then(async () => {
    const wait = Math.max(0, lastNominatimRequestAt + 1_100 - Date.now())
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    lastNominatimRequestAt = Date.now()
    return task()
  })
  nominatimQueue = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

async function searchNominatim(
  query: string,
  lat: number | undefined,
  lng: number | undefined,
): Promise<PlaceResult[]> {
  return scheduleNominatim(async () => {
    const url = new URL(NOMINATIM_URL)
    url.searchParams.set('format', 'jsonv2')
    url.searchParams.set('q', query)
    url.searchParams.set('limit', '8')
    url.searchParams.set('addressdetails', '1')
    url.searchParams.set('accept-language', 'en')
    if (lat !== undefined && lng !== undefined) {
      const span = 0.5
      url.searchParams.set(
        'viewbox',
        `${lng - span},${lat + span},${lng + span},${lat - span}`,
      )
      url.searchParams.set('bounded', '0')
    }

    const response = await fetch(url, {
      signal: AbortSignal.timeout(5_000),
      headers: {
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
    })
    if (!response.ok) {
      throw new Error(`Nominatim place search returned ${response.status}`)
    }

    const data = (await response.json()) as unknown
    if (!Array.isArray(data)) throw new Error('Nominatim place search returned an invalid response.')
    return (data as NominatimResult[])
      .map((item, index) => placeFromNominatim(item, index))
      .filter((place): place is PlaceResult => place !== null)
  })
}

async function searchPlaces(
  query: string,
  lat: number | undefined,
  lng: number | undefined,
): Promise<PlaceResult[]> {
  let photonResults: PlaceResult[] | null = null

  if (Date.now() >= photonRetryAt) {
    try {
      photonResults = await searchPhoton(query, lat, lng)
      if (photonResults.length > 0) return photonResults
      // Photon often understands venue names but not full street addresses.
      // When it answers with no matches, ask Nominatim before giving up.
    } catch (error) {
      photonRetryAt = Date.now() + PHOTON_RETRY_MS
      console.error('Photon place search failed, trying Nominatim:', error)
    }
  }

  try {
    return await searchNominatim(query, lat, lng)
  } catch (error) {
    // If Photon already answered successfully, a failed fallback should not
    // turn a valid "no matches" response into an error.
    if (photonResults !== null) {
      console.error('Nominatim place search failed:', error)
      return photonResults
    }
    throw error
  }
}

router.get('/resolve', limiter, async (req, res) => {
  const raw = String(req.query.url ?? '').trim().slice(0, 2_000)
  let current: URL
  try {
    current = new URL(raw)
  } catch {
    res.status(400).json({ error: 'Invalid map link.' })
    return
  }

  const initialHost = current.hostname.toLowerCase()
  if (
    !/^https?:$/.test(current.protocol) ||
    !SHORT_MAP_HOSTS.has(initialHost) ||
    (initialHost === 'goo.gl' && !current.pathname.startsWith('/maps'))
  ) {
    res.status(400).json({ error: 'That is not a short map link.' })
    return
  }

  try {
    for (let hop = 0; hop < 5; hop += 1) {
      const response = await fetch(current, {
        redirect: 'manual',
        signal: AbortSignal.timeout(5_000),
        headers: {
          Accept: 'text/html',
          'User-Agent': USER_AGENT,
        },
      })

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location')
        await response.body?.cancel().catch(() => undefined)
        if (!location) {
          res.status(502).json({ error: 'That map link did not point anywhere.' })
          return
        }

        let next: URL
        try {
          next = new URL(location, current)
        } catch {
          res.status(502).json({ error: 'That map link did not point anywhere.' })
          return
        }
        if (!isAllowedMapRedirect(next.hostname)) {
          res.status(400).json({ error: 'That map link points to an unsupported site.' })
          return
        }
        current = next
        continue
      }

      await response.body?.cancel().catch(() => undefined)
      res.setHeader('Cache-Control', 'no-store')
      res.json({ url: current.toString() })
      return
    }

    res.status(502).json({ error: 'That map link redirected too many times.' })
  } catch (error) {
    console.error('Map link resolution failed:', error)
    res.status(502).json({ error: 'Could not open that map link.' })
  }
})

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
    const results = await searchPlaces(query, lat, lng)

    // Don't cache empty answers: a provider can miss a query once and find it
    // on the next attempt (or after the Photon circuit closes again).
    if (results.length > 0) {
      if (cache.size >= CACHE_MAX_ENTRIES) {
        const oldest = cache.keys().next().value
        if (oldest) cache.delete(oldest)
      }
      cache.set(key, { expires: Date.now() + CACHE_TTL_MS, results })
    }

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
