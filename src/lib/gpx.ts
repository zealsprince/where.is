// A track I recorded, read out of a GPX file: one line per day, the way a watch or an app saves a multi-day hike
import { simplify } from './simplify.ts'

type LngLat = [number, number]

export interface TrackPoint {
  lng: number
  lat: number
  ele: number | null
}

// One stretch of a cut track: the line to draw and how far I climbed along it
export interface TrackPiece {
  line: LngLat[]
  ascent: number | null
}

// A climb has to come to this many metres before it counts, so GPS jitter on the flat doesn't add up to a mountain
const CLIMB = 5

function number(text: string | undefined) {
  const value = Number.parseFloat(text ?? '')
  return Number.isFinite(value)
    ? value
    : null
}

function pointsIn(block: string, tag: 'trkpt' | 'rtept'): TrackPoint[] {
  const points: TrackPoint[] = []
  const pattern = new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g')
  for (const [, attributes, body] of block.matchAll(pattern)) {
    const lat = number(/\blat\s*=\s*["']([^"']+)["']/.exec(attributes)?.[1])
    const lng = number(/\blon\s*=\s*["']([^"']+)["']/.exec(attributes)?.[1])
    if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180)
      continue

    points.push({
      lng,
      lat,
      ele: number(/<ele>([^<]*)<\/ele>/.exec(body ?? '')?.[1]),
    })
  }
  return points
}

// Every track segment with points in it, in the file's order. A file with only a planned route gives that instead
export function parseGpx(text: string): TrackPoint[][] {
  const segments = [
    ...text.matchAll(/<trkseg\b[^>]*>([\s\S]*?)<\/trkseg>/g),
  ]
    .map(([, block]) => pointsIn(block, 'trkpt'))
    .filter(points => points.length > 1)
  if (segments.length)
    return segments

  return [
    ...text.matchAll(/<rte\b[^>]*>([\s\S]*?)<\/rte>/g),
  ]
    .map(([, block]) => pointsIn(block, 'rtept'))
    .filter(points => points.length > 1)
}

// Metres along the line, over the curve of the earth
export function distanceOf(line: readonly { lat: number, lng: number }[]) {
  let total = 0
  for (let index = 1; index < line.length; index++) {
    const a = line[index - 1]
    const b = line[index]
    const dLat = (b.lat - a.lat) * Math.PI / 180
    const dLng = (b.lng - a.lng) * Math.PI / 180
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2
    total += 2 * 6_371_000 * Math.asin(Math.sqrt(h))
  }
  return total
}

// Metres climbed, or null when the track has no heights
export function ascentOf(points: readonly TrackPoint[]) {
  const heights = points.flatMap(point => point.ele ?? [])
  if (heights.length < 2)
    return null

  let total = 0
  let low = heights[0]
  for (const height of heights) {
    if (height - low >= CLIMB) {
      total += height - low
      low = height
    }
    else if (height < low) {
      low = height
    }
  }
  return Math.round(total)
}

// The track cut where it comes closest to each place, in order. Each cut point ends one piece and starts the next, and
// leaves room after it for the places still to come, so no piece is a single point
function cutAt(points: readonly TrackPoint[], places: readonly { lat: number, lng: number }[]): TrackPoint[][] {
  const pieces: TrackPoint[][] = []
  let from = 0
  for (const [count, place] of places.entries()) {
    const room = points.length - 1 - (places.length - count)
    let nearest = Math.min(from + 1, room)
    let best = Infinity
    for (let index = from + 1; index <= room; index++) {
      const far = (points[index].lat - place.lat) ** 2 + ((points[index].lng - place.lng) * Math.cos(place.lat * Math.PI / 180)) ** 2
      if (far < best) {
        best = far
        nearest = index
      }
    }
    pieces.push(points.slice(from, nearest + 1))
    from = nearest
  }
  pieces.push(points.slice(from))
  return pieces
}

function pieceOf(points: readonly TrackPoint[]): TrackPiece {
  return {
    line: simplify(points.map(({ lng, lat }) => [lng, lat])),
    ascent: ascentOf(points),
  }
}

// How a recorded track lays over a stretch. With places already between its ends it's cut at each of them. Without,
// each day the file recorded becomes a leg, and a new place goes where every day but the last ended
export function layTrack(segments: readonly TrackPoint[][], between: readonly { lat: number, lng: number }[]): { stops: LngLat[], pieces: TrackPiece[] } {
  const all = segments.flat()
  if (between.length || segments.length < 2) {
    return {
      stops: [],
      pieces: cutAt(all, between).map(pieceOf),
    }
  }

  return {
    stops: segments.slice(0, -1).map((day) => {
      const end = day.at(-1)!
      return [end.lng, end.lat]
    }),
    pieces: segments.map(pieceOf),
  }
}
