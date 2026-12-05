type LngLat = [number, number]

// Enough to keep a road's bends at the zoom a trip is looked at, few enough that a long drive stays a small row
const MAX_POINTS = 400
const TOLERANCE = 0.0002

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
