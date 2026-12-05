import type { Profile } from '#lib/look.ts'
import type { LngLat } from './legs.ts'
import { ORS_API_KEY } from '$app/env/private'

export type { LngLat }

// OpenRouteService takes at most 50 waypoints a request, ends included
export const MAX_WAYPOINTS = 50

// Enough to keep a road's bends at the zoom a trip is looked at, few enough that a long drive stays a small row
const MAX_POINTS = 400
const TOLERANCE = 0.0002

export interface RouteOptions {
  fetchFn?: typeof fetch
  key?: string
  // By car along the roads, or on foot along the trails
  profile?: Profile
}

// The way through the points in order, or null without a key or on any failure, so a leg draws straight instead. One
// request per saved leg, well inside the free plan's daily allowance
export async function route(points: readonly LngLat[], { fetchFn = fetch, key = ORS_API_KEY, profile = 'driving-car' }: RouteOptions = {}): Promise<LngLat[] | null> {
  if (!key || points.length < 2 || points.length > MAX_WAYPOINTS)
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

// Douglas-Peucker, loosened until the line fits in MAX_POINTS. The ends always stay
export function simplify(line: readonly LngLat[], tolerance = TOLERANCE): LngLat[] {
  if (line.length <= 2)
    return [...line]

  const keep = Array.from({ length: line.length }).fill(false)
  keep[0] = true
  keep[line.length - 1] = true

  const stack: [number, number][] = [
    [0, line.length - 1],
  ]
  while (stack.length) {
    const [first, last] = stack.pop()!
    let farthest = -1
    let distance = tolerance
    for (let index = first + 1; index < last; index++) {
      const off = offset(line[index], line[first], line[last])
      if (off > distance) {
        distance = off
        farthest = index
      }
    }

    if (farthest !== -1) {
      keep[farthest] = true
      stack.push([first, farthest], [farthest, last])
    }
  }

  const kept = line.filter((_, index) => keep[index])
  return kept.length > MAX_POINTS
    ? simplify(kept, tolerance * 4)
    : kept
}

// How far a point lies from the segment between two others, in degrees. Rough away from the equator, which is fine
// for deciding what a line can lose
function offset([x, y]: LngLat, [x1, y1]: LngLat, [x2, y2]: LngLat) {
  const dx = x2 - x1
  const dy = y2 - y1
  const length = dx * dx + dy * dy
  const t = length === 0
    ? 0
    : Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / length))

  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy))
}
