import { OWNER_EMAIL } from '$app/env/private'

export interface Place {
  lat: number
  lng: number
  country: string | null
}

export interface Named {
  place: string
  country: string | null
}

interface Address {
  country?: string
  city?: string
  town?: string
  village?: string
  municipality?: string
  county?: string
  state?: string
}

// Nominatim allows one request per second, fine for a single admin form submit
async function ask<Result>(path: string, params: Record<string, string>, fetchFn: typeof fetch) {
  const url = new URL(`https://nominatim.openstreetmap.org/${path}`)
  url.search = new URLSearchParams({
    format: 'jsonv2',
    addressdetails: '1',
    ...params,
  }).toString()

  const response = await fetchFn(url, {
    headers: {
      'User-Agent': `where.is.zealsprince.com (${OWNER_EMAIL})`,
      'Accept-Language': 'en',
    },
    signal: AbortSignal.timeout(5000),
  })

  return response.ok
    ? await response.json() as Result
    : null
}

export async function geocode(query: string, fetchFn: typeof fetch = fetch): Promise<Place | null> {
  try {
    const [place] = await ask<{ lat?: string, lon?: string, address?: Address }[]>('search', { limit: '1', q: query }, fetchFn) ?? []
    const lat = Number(place?.lat)
    const lng = Number(place?.lon)
    if (!place || !Number.isFinite(lat) || !Number.isFinite(lng))
      return null

    return { lat, lng, country: place.address?.country ?? null }
  }
  catch {
    return null
  }
}

// The other way round, for a spot picked on the map that has coordinates and no name. Zoom 10 asks for the town, never the street
export async function reverseGeocode(lat: number, lng: number, fetchFn: typeof fetch = fetch): Promise<Named | null> {
  try {
    const found = await ask<{ name?: string, address?: Address }>('reverse', {
      lat: String(lat),
      lon: String(lng),
      zoom: '10',
    }, fetchFn)
    const address = found?.address
    const place = address?.city ?? address?.town ?? address?.village ?? address?.municipality ?? address?.county ?? address?.state ?? found?.name
    if (!place)
      return null

    return { place, country: address?.country ?? null }
  }
  catch {
    return null
  }
}
