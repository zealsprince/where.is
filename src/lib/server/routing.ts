import type { Profile } from '#lib/look.ts'
import type { LngLat } from './legs.ts'
import { ORS_API_KEY } from '$app/env/private'
import { simplify } from '#lib/simplify.ts'

export type { LngLat }
export { simplify }

// OpenRouteService takes at most 50 waypoints a request, ends included
export const MAX_WAYPOINTS = 50

export interface RouteOptions {
  fetchFn?: typeof fetch
  key?: string
  // By car along the roads, or on foot along the trails
  profile?: Profile
}

// The way through the points in order, or null without a key or on any failure, so a leg draws straight instead. One
// request per saved leg, well inside the free plan's daily allowance
export async function route(points: readonly LngLat[], { fetchFn = fetch, key = ORS_API_KEY, profile = 'driving-car' }: RouteOptions = {}): Promise<LngLat[] | null> {
  if (points.length < 2 || points.length > MAX_WAYPOINTS)
    return null

  if (profile === 'rail')
    return rail(points, fetchFn)

  if (!key)
    return null

  try {
    // api.openrouteservice.org, still in a lot of ORS docs, answers 410 Gone since 2026-11-24. The same keys work here
    const response = await fetchFn(`https://api.heigit.org/openrouteservice/v2/directions/${profile}/geojson`, {
      method: 'POST',
      headers: {
        'Authorization': key,
        'Content-Type': 'application/json',
        'Accept': 'application/geo+json',
      },
      // Each point snaps to the nearest road or trail however far off it is. ORS only looks 350 m by default, and a bend
      // dropped in the mountains or a town's centre past that made the whole request fail
      body: JSON.stringify({
        coordinates: points,
        radiuses: points.map(() => -1),
        instructions: false,
      }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok)
      return null

    const body = await response.json() as { features?: { geometry?: { coordinates?: unknown } }[] }
    const line = body.features?.[0]?.geometry?.coordinates
    if (!Array.isArray(line) || line.length < 2 || !line.every(isLngLat))
      return null

    return simplify(line.map(([lng, lat]) => [lng, lat]))
  }
  catch {
    return null
  }
}

function isLngLat(value: unknown): value is LngLat {
  return Array.isArray(value)
    && value.length >= 2
    && Number.isFinite(value[0])
    && Number.isFinite(value[1])
}

// Geofabrik's public OpenRailRouting, GraphHopper over the railway lines in OSM. It needs no key and publishes no limits,
// so it gets one request per saved leg like the roads do. A station that snaps onto a siding can't reach the main line
// under all_tracks, which non_tgv gets past, so that goes first. It takes lat,lng and answers lng,lat
const RAIL = 'https://routing.openrailrouting.org/route'
const RAIL_PROFILES = ['non_tgv', 'all_tracks'] as const

async function rail(points: readonly LngLat[], fetchFn: typeof fetch): Promise<LngLat[] | null> {
  for (const profile of RAIL_PROFILES) {
    const query = new URLSearchParams(points.map(([lng, lat]) => ['point', `${lat},${lng}`]))
    query.set('profile', profile)
    query.set('points_encoded', 'false')

    try {
      const response = await fetchFn(`${RAIL}?${query}`, {
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'where.is.zealsprince.com',
        },
        signal: AbortSignal.timeout(10_000),
      })
      if (!response.ok)
        continue

      const body = await response.json() as { paths?: { points?: { coordinates?: unknown } }[] }
      const line = body.paths?.[0]?.points?.coordinates
      if (Array.isArray(line) && line.length >= 2 && line.every(isLngLat))
        return simplify(line.map(([lng, lat]) => [lng, lat]))
    }
    catch {
      // Tried again on the next profile, and drawn straight after the last
    }
  }

  return null
}
