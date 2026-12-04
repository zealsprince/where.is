import type { ScreenPoint } from './rope.ts'

// How far off the drawn route a press still grabs it, in pixels. A finger needs about this much
export const GRAB = 12

function segmentDistance(point: ScreenPoint, a: ScreenPoint, b: ScreenPoint) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = dx * dx + dy * dy
  const t = length === 0
    ? 0
    : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length))

  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy))
}

// The stretch of a line closest to a point: it runs from line[index] to line[index + 1]
export function nearestSegment(line: readonly ScreenPoint[], point: ScreenPoint) {
  let index = 0
  let distance = Infinity
  for (let at = 1; at < line.length; at++) {
    const off = segmentDistance(point, line[at - 1], line[at])
    if (off < distance) {
      distance = off
      index = at - 1
    }
  }

  return { index, distance }
}

function nearestVertex(line: readonly ScreenPoint[], point: ScreenPoint) {
  let index = 0
  let distance = Infinity
  for (const [at, vertex] of line.entries()) {
    const off = Math.hypot(point.x - vertex.x, point.y - vertex.y)
    if (off < distance) {
      distance = off
      index = at
    }
  }

  return index
}

// Where a bend grabbed on the route's segment goes among the bends it already has: after every bend the route passes
// through before that spot. The route runs through each bend, so its nearest vertex says how far along it lies
export function bendIndex(line: readonly ScreenPoint[], bends: readonly ScreenPoint[], segment: number) {
  return bends.filter(bend => nearestVertex(line, bend) <= segment).length
}
