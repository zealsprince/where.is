// A verlet rope in screen space: both ends pinned, gravity pulls toward +y
export interface ScreenPoint {
  x: number
  y: number
}

export interface Rope {
  points: ScreenPoint[]
  previous: ScreenPoint[]
  // Rest length of one segment
  segment: number
  // Set when an anchor or the length changed since the last step
  disturbed: boolean
}

export interface StepOptions {
  gravity?: number
  damping?: number
  iterations?: number
  dt?: number
}

export function distance(a: ScreenPoint, b: ScreenPoint) {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

export function createRope(a: ScreenPoint, b: ScreenPoint, { segments = 14, slack = 0.06 } = {}): Rope {
  const count = Math.max(1, Math.round(segments))
  const points = Array.from({ length: count + 1 }, (_, index) => ({
    x: a.x + (b.x - a.x) * index / count,
    y: a.y + (b.y - a.y) * index / count,
  }))
  return {
    points,
    previous: points.map(point => ({ ...point })),
    segment: distance(a, b) * (1 + slack) / count,
    disturbed: true,
  }
}

export function restLength(rope: Rope) {
  return rope.segment * (rope.points.length - 1)
}

export function ropeLength(rope: Rope) {
  let total = 0
  for (let index = 1; index < rope.points.length; index++)
    total += distance(rope.points[index - 1], rope.points[index])
  return total
}

export function setRestLength(rope: Rope, length: number) {
  const segment = length / (rope.points.length - 1)
  if (Math.abs(segment - rope.segment) > 1e-6) {
    rope.segment = segment
    rope.disturbed = true
  }
}

function pin(rope: Rope, index: number, to: ScreenPoint) {
  const point = rope.points[index]
  if (point.x === to.x && point.y === to.y)
    return
  point.x = to.x
  point.y = to.y
  rope.previous[index] = { ...to }
  rope.disturbed = true
}

export function setAnchors(rope: Rope, a: ScreenPoint, b: ScreenPoint) {
  pin(rope, 0, a)
  pin(rope, rope.points.length - 1, b)
}

// Moves the ends and carries the rest of the rope through the zoom and turn that moved them, so only a pan is left for
// the string to swing to. Without it a zoom out leaves the middle where the old zoom put it, far off the canvas, and
// the whole thread whips back across the map
export function follow(rope: Rope, a: ScreenPoint, b: ScreenPoint, centre: ScreenPoint) {
  const { points, previous } = rope
  const from = points[0]
  const to = points[points.length - 1]
  if (from.x === a.x && from.y === a.y && to.x === b.x && to.y === b.y)
    return

  const ox = to.x - from.x
  const oy = to.y - from.y
  const span = ox * ox + oy * oy
  if (span > 1e-9) {
    // The map's move as a complex scale and turn m, taking the old ends to the new ones: p -> a + m (p - from)
    const nx = b.x - a.x
    const ny = b.y - a.y
    const mr = (nx * ox + ny * oy) / span
    const mi = (ny * ox - nx * oy) / span
    const carry = (point: ScreenPoint) => ({
      x: a.x + mr * (point.x - from.x) - mi * (point.y - from.y),
      y: a.y + mi * (point.x - from.x) + mr * (point.y - from.y),
    })

    // What the move did to the middle of the canvas is the pan, and that part stays with the swing
    const moved = carry(centre)
    const panX = moved.x - centre.x
    const panY = moved.y - centre.y

    for (let index = 1; index < points.length - 1; index++) {
      for (const list of [points, previous]) {
        const next = carry(list[index])
        list[index].x = next.x - panX
        list[index].y = next.y - panY
      }
    }
  }

  setAnchors(rope, a, b)
}

export function step(rope: Rope, { gravity = 300, damping = 0.985, iterations = 3, dt = 1 / 60 }: StepOptions = {}) {
  const { points, previous, segment } = rope
  const last = points.length - 1
  const pull = gravity * dt * dt

  for (let index = 1; index < last; index++) {
    const point = points[index]
    const before = previous[index]
    const vx = (point.x - before.x) * damping
    const vy = (point.y - before.y) * damping
    before.x = point.x
    before.y = point.y
    point.x += vx
    point.y += vy + pull
  }

  // A string only resists being stretched, so slack segments are left alone
  for (let pass = 0; pass < iterations; pass++) {
    for (let index = 0; index < last; index++) {
      const a = points[index]
      const b = points[index + 1]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const length = Math.hypot(dx, dy)
      if (length <= segment || length === 0)
        continue
      const fixedA = index === 0
      const fixedB = index + 1 === last
      if (fixedA && fixedB)
        continue
      const excess = (length - segment) / length
      const shareA = fixedA
        ? 0
        : fixedB ? 1 : 0.5
      const shareB = 1 - shareA
      a.x += dx * excess * shareA
      a.y += dy * excess * shareA
      b.x -= dx * excess * shareB
      b.y -= dy * excess * shareB
    }
  }

  rope.disturbed = false
}

export function speed(rope: Rope) {
  let fastest = 0
  for (let index = 1; index < rope.points.length - 1; index++)
    fastest = Math.max(fastest, distance(rope.points[index], rope.previous[index]))
  return fastest
}

export function isSettled(rope: Rope, epsilon = 0.02) {
  return !rope.disturbed && speed(rope) < epsilon
}

// Steps until the rope comes to rest, or gives up after the given number of steps
export function restingShape(rope: Rope, steps = 2000, options: StepOptions & { epsilon?: number } = {}) {
  const { epsilon, ...stepOptions } = options
  for (let count = 0; count < steps; count++) {
    step(rope, stepOptions)
    if (isSettled(rope, epsilon))
      break
  }
  return rope
}
