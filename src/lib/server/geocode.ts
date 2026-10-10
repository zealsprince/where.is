import { OWNER_EMAIL } from '$app/env/private'

export interface Place {
  lat: number
  lng: number
  country: string | null
}

// Nominatim allows one request per second, fine for a single admin form submit
export async function geocode(query: string, fetchFn: typeof fetch = fetch): Promise<Place | null> {
  try {
    const url = new URL('https://nominatim.openstreetmap.org/search')
    url.search = new URLSearchParams({
      format: 'jsonv2',
      limit: '1',
      addressdetails: '1',
      q: query,
    }).toString()

    const response = await fetchFn(url, {
      headers: {
        'User-Agent': `where.is.zealsprince.com (${OWNER_EMAIL})`,
        'Accept-Language': 'en',
      },
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok)
      return null

    const [place] = await response.json() as { lat?: string, lon?: string, address?: { country?: string } }[]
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
