export interface ParsedPinnedPlace {
  latitude: number
  longitude: number
  label: string
}

const NUMBER = String.raw`-?\d{1,3}(?:\.\d+)?`
const PAIR = new RegExp(`(${NUMBER})\\s*,\\s*(${NUMBER})`)
const PLAIN_PAIR = new RegExp(`^\\(?\\s*(${NUMBER})\\s*°?\\s*,\\s*(${NUMBER})\\s*°?\\s*\\)?$`)

export function formatCoordinates(latitude: number, longitude: number): string {
  const tidy = (value: number) => Number(value.toFixed(5)).toString()
  return `${tidy(latitude)}, ${tidy(longitude)}`
}

function toPlace(latitude: number, longitude: number, label?: string): ParsedPinnedPlace | null {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    return null
  }

  const fallback = formatCoordinates(latitude, longitude)
  return {
    latitude,
    longitude,
    label: (label?.trim() || fallback).slice(0, 180),
  }
}

function matchPair(value: string | null | undefined): [number, number] | null {
  if (!value) return null
  const match = value.match(PAIR)
  if (!match) return null
  return [Number(match[1]), Number(match[2])]
}

function decodeLabel(value: string): string {
  const spaced = value.replace(/\+/g, ' ')
  try {
    return decodeURIComponent(spaced)
  } catch {
    return spaced
  }
}

function textLabel(value: string | null | undefined): string {
  if (!value) return ''
  if (matchPair(value)) {
    const parenthetical = value.match(/\(([^)]+)\)/)
    return parenthetical ? decodeLabel(parenthetical[1]) : ''
  }
  return decodeLabel(value)
}

function paramPair(params: URLSearchParams, keys: string[]): [number, number] | null {
  for (const key of keys) {
    const pair = matchPair(params.get(key))
    if (pair) return pair
  }
  return null
}

function isGoogleHost(host: string): boolean {
  return (
    host === 'maps.google.com' ||
    /(^|\.)google\.[a-z]{2,}(\.[a-z]{2,})?$/.test(host)
  )
}

function parseMapUrl(raw: string): ParsedPinnedPlace | null {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null

  const host = url.hostname.toLowerCase()
  const params = url.searchParams
  const full = `${url.pathname}${url.search}${url.hash}`
  let pair: [number, number] | null = null
  let label = ''

  if (isGoogleHost(host)) {
    if (host !== 'maps.google.com' && !url.pathname.startsWith('/maps')) return null

    // Google place links carry the actual marker in !3d/!4d; the @ pair is
    // only the map viewport center.
    const marker = full.match(new RegExp(`!3d(${NUMBER})!4d(${NUMBER})`))
    const viewport = full.match(new RegExp(`@(${NUMBER}),(${NUMBER})`))
    pair = marker
      ? [Number(marker[1]), Number(marker[2])]
      : viewport
        ? [Number(viewport[1]), Number(viewport[2])]
        : paramPair(params, ['query', 'q', 'destination', 'center', 'll'])

    const place = url.pathname.match(/^\/maps\/(?:place|search)\/([^/@]+)/i)
    if (place) {
      label = decodeLabel(place[1])
    } else {
      label = textLabel(params.get('q') ?? params.get('query'))
    }
  } else if (host === 'maps.apple.com') {
    pair =
      paramPair(params, ['coordinate', 'll', 'q', 'sll', 'address']) ??
      paramPair(params, ['center'])
    label = textLabel(params.get('q') ?? params.get('name'))
  } else if (host === 'openstreetmap.org' || host.endsWith('.openstreetmap.org')) {
    const hash = url.hash.match(
      new RegExp(`map=\\d+(?:\\.\\d+)?/(${NUMBER})/(${NUMBER})`),
    )
    if (hash) pair = [Number(hash[1]), Number(hash[2])]

    if (!pair) {
      const latitude = Number(params.get('mlat'))
      const longitude = Number(params.get('mlon'))
      if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
        pair = [latitude, longitude]
      }
    }
  } else {
    return null
  }

  if (!pair) return null
  return toPlace(pair[0], pair[1], label)
}

/**
 * Reads a decimal coordinate pair (`35.0035, 135.764`), a `geo:` URI, or a
 * Google/Apple/OpenStreetMap link. Returns null for anything else so the
 * caller can fall back to normal place search.
 */
export function parsePinnedPlace(input: string): ParsedPinnedPlace | null {
  const text = input.trim()
  if (!text) return null

  const plain = text.match(PLAIN_PAIR)
  if (plain) return toPlace(Number(plain[1]), Number(plain[2]))

  if (/^geo:/i.test(text)) {
    const body = text.slice(4)
    const query = body.match(/[?&]q=([^&]+)/i)
    const pair = matchPair(query ? decodeLabel(query[1]) : body.split(';')[0])
    return pair ? toPlace(pair[0], pair[1]) : null
  }

  const url = text.match(/https?:\/\/\S+/i)
  if (url) return parseMapUrl(url[0])

  const schemeless = text.match(
    /(?:^|\s)((?:www\.|maps\.)?(?:google\.[a-z.]{2,}|maps\.apple\.com|openstreetmap\.org)\/\S*)/i,
  )
  if (schemeless) return parseMapUrl(`https://${schemeless[1]}`)

  return null
}

/** Finds a shortened Google Maps link that needs the server to expand it. */
export function findShortMapLink(input: string): string | null {
  const withScheme = input.match(/https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\/\S+/i)
  if (withScheme) return withScheme[0]

  const schemeless = input.match(
    /(?:^|\s)((?:maps\.app\.goo\.gl|goo\.gl\/maps)\/\S+)/i,
  )
  return schemeless ? `https://${schemeless[1]}` : null
}

