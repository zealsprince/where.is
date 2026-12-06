import { simplify } from '../simplify.ts'

interface Point { lat: number, lng: number }

// How much a path may lose at each level, in degrees, each about four times the last
const LEVELS = [
  0,
  0.0005,
  0.002,
  0.008,
  0.03,
  0.12,
  0.5,
] as const

// What a pixel can hide. Anything smaller than this disappears into the stroke anyway
const PIXEL = 0.75

// A path in as many points as the zoom can show. Zoomed out over a continent, a drive of a few hundred points fits in
// a handful of pixels, and every point is projected and stroked on every frame of a move. Each level is worked out
// the first time it's asked for and kept
export function pathDetail(path: readonly Point[]) {
  const levels: (readonly Point[] | undefined)[] = [path]

  return (degreesPerPixel: number) => {
    const allowed = degreesPerPixel * PIXEL
    let level = 0
    while (level + 1 < LEVELS.length && LEVELS[level + 1] <= allowed)
      level++

    levels[level] ??= simplify(path.map(({ lat, lng }) => [lng, lat]), LEVELS[level])
      .map(([lng, lat]) => ({ lat, lng }))
    return levels[level]!
  }
}
