import type { Strengths } from './emphasis.ts'
import type { Rope, ScreenPoint } from './rope.ts'
import type { Thread, ThreadKind, ThreadPalette } from './threads.ts'
import { strengthOf } from './emphasis.ts'
import { createRope, distance, follow, isSettled, restingShape, setRestLength, step } from './rope.ts'
import { DAMPING, drawThreads, ITERATIONS, STEP_DT, SUBSTEPS, threadPhysics } from './threads.ts'

export interface OverlayOptions {
  // The element whose size the canvas covers
  target: HTMLElement
  // Puts the canvas in the page, under the pins
  insert: (canvas: HTMLCanvasElement) => void
  threads: readonly Thread[]
  project: (point: { lat: number, lng: number }, width: number, height: number) => ScreenPoint
  palette: ThreadPalette
  reducedMotion: boolean
  // What the page already asked for, so the trips that start faded never get a rope to settle
  strengths?: Strengths
}

interface Strand {
  kind: ThreadKind
  thread: Thread
  // Only a trip shown in full swings. The rest hang still in the shape a rope would settle to, and an exact leg lies
  // straight
  rope?: Rope
  still?: ScreenPoint[]
  physics: ReturnType<typeof threadPhysics>
}

// Keeps swinging this long after the map stops, so the last frames of a move are never skipped
const TAIL = 250
// How long a picked trip takes to draw itself out along the way I went
const TRACE = 1600

const near = (a: { lat: number, lng: number }, b: { lat: number, lng: number }) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6

// A trip's threads in the order I travelled them: from the one nothing leads into, each to the one that starts where it
// ended. Whatever doesn't chain goes on the end
function travelled<T extends { thread: Thread }>(strands: readonly T[]): T[] {
  const left = [...strands]
  const order: T[] = []
  while (left.length) {
    const last = order.at(-1)
    let index = last
      ? left.findIndex(strand => near(strand.thread.from, last.thread.to))
      : left.findIndex(strand => !left.some(other => other !== strand && near(other.thread.to, strand.thread.from)))
    if (index < 0)
      index = 0
    order.push(...left.splice(index, 1))
  }
  return order
}

// The first stretch of a line, so much of its length along
function cut(points: readonly ScreenPoint[], length: number): ScreenPoint[] {
  const kept = points.slice(0, 1)
  let left = length
  for (let index = 1; index < points.length && left > 0; index++) {
    const a = points[index - 1]
    const b = points[index]
    const span = distance(a, b)
    if (span <= left) {
      kept.push(b)
      left -= span
      continue
    }

    const share = left / span
    kept.push({ x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share })
    left = 0
  }
  return kept
}

const lengthOf = (points: readonly ScreenPoint[]) => points.slice(1).reduce((sum, point, index) => sum + distance(points[index], point), 0)
// The settling run uses heavy damping: it only needs the resting shape, not the swing on the way there
const SETTLE = { damping: 0.8, iterations: ITERATIONS, dt: STEP_DT }

// How far a rope of a given chord sags at rest, settled once for every 5% step in length and kept
const sags = new Map<number, number>()

function sagFor(chord: number) {
  const key = Math.round(Math.log(Math.max(chord, 1)) * 20)
  let sag = sags.get(key)
  if (sag === undefined) {
    const length = Math.exp(key / 20)
    const physics = threadPhysics(length)
    const rope = createRope({ x: 0, y: 0 }, { x: length, y: 0 }, { slack: physics.slack })
    restingShape(rope, 4000, { ...SETTLE, gravity: physics.gravity, epsilon: physics.epsilon })
    sag = Math.max(...rope.points.map(point => point.y))
    sags.set(key, sag)
  }
  return sag
}

// The resting sag as a parabola between the ends. Close enough for a line that's mostly faded out
function hang(a: ScreenPoint, b: ScreenPoint): ScreenPoint[] {
  const sag = sagFor(distance(a, b))
  return Array.from({ length: 15 }, (_, index) => {
    const t = index / 14
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t + 4 * sag * t * (1 - t),
    }
  })
}

export function threadOverlay({ target, insert, threads, project, palette: firstPalette, reducedMotion, strengths: firstStrengths }: OverlayOptions) {
  const canvas = document.createElement('canvas')
  canvas.className = 'threads'
  canvas.setAttribute('aria-hidden', 'true')
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
  })
  insert(canvas)
  const ctx = canvas.getContext('2d')

  const strands: Strand[] = threads.map(thread => ({
    kind: thread.kind,
    thread,
    physics: threadPhysics(0),
  }))

  // Looked up once per palette and not once per frame. In step with strands
  let palette = firstPalette
  const inkOf = ({ color }: Thread) => color && palette.ink
    ? palette.ink(color)
    : color
  let inks = threads.map(inkOf)
  let width = target.clientWidth
  let height = target.clientHeight
  let dpr = 1
  let frame = 0
  let last = 0
  let carry = 0
  let moving = false
  let tailUntil = 0
  // How strongly each trip shows. Empty shows them all in full
  let strengths: Strengths = firstStrengths ?? new Map()
  // The one trip whose legs out from home and back are drawn. Every trip's at once was too many ropes to swing
  let homeTrip: number | null = null
  // A trip filtered out of the list has no strength at all, and its threads are neither moved nor drawn
  const active = ({ kind, thread }: Strand) => (kind !== 'home' || thread.tripId === homeTrip) && strengthOf(strengths, thread.tripId) > 0
  const swinging = (strand: Strand) => active(strand) && strengthOf(strengths, strand.thread.tripId) >= 1
  // A trip I just picked, drawing itself out from the start of its way
  let traced: { trip: number, since: number } | null = null

  function size() {
    dpr = window.devicePixelRatio || 1
    canvas.width = Math.max(1, Math.round(width * dpr))
    canvas.height = Math.max(1, Math.round(height * dpr))
  }

  // Moves both ends of every thread to where their pins are now
  function anchor() {
    for (const strand of strands) {
      // A home leg nobody's looking at gets no rope until it's shown
      if (!active(strand))
        continue

      const a = project(strand.thread.from, width, height)
      const b = project(strand.thread.to, width, height)

      // The way I actually went, so it lies where it is at any strength
      if (strand.thread.exact) {
        strand.rope = undefined
        strand.still = strand.thread.path
          ? strand.thread.path.map(point => project(point, width, height))
          : [a, b]
        continue
      }

      const chord = distance(a, b)
      strand.physics = threadPhysics(chord)
      if (!swinging(strand)) {
        strand.rope = undefined
        strand.still = hang(a, b)
        continue
      }

      strand.still = undefined
      if (!strand.rope) {
        strand.rope = createRope(a, b, { slack: strand.physics.slack })
        restingShape(strand.rope, 4000, { ...SETTLE, gravity: strand.physics.gravity, epsilon: strand.physics.epsilon })
        continue
      }
      follow(strand.rope, a, b, { x: width / 2, y: height / 2 })
      setRestLength(strand.rope, chord * (1 + strand.physics.slack))
    }
  }

  // How much of each of the picked trip's threads is drawn so far, and where the pen is
  function tracing() {
    if (!traced)
      return null

    const progress = Math.min(1, (performance.now() - traced.since) / TRACE)
    if (progress >= 1) {
      traced = null
      return null
    }

    const trip = traced.trip
    const shown = travelled(strands.filter(strand => strand.kind !== 'daytrip' && strand.thread.tripId === trip && active(strand)))
    const shapes = shown.map(strand => strand.rope?.points ?? strand.still ?? [])
    const total = shapes.reduce((sum, points) => sum + lengthOf(points), 0)
    // Quick off the mark and gentle into the last stop
    let left = total * (1 - (1 - progress) ** 3)
    const drawn = new Map<Strand, ScreenPoint[]>()
    let pen: ScreenPoint | undefined
    for (const [index, strand] of shown.entries()) {
      const points = cut(shapes[index], left)
      drawn.set(strand, points)
      left -= lengthOf(shapes[index])
      if (points.length > 1)
        pen = points.at(-1)
    }
    return {
      trip,
      drawn,
      pen,
      ink: inks[strands.indexOf(shown[0])],
    }
  }

  function draw() {
    if (!ctx)
      return

    const trace = tracing()
    drawThreads(ctx, strands.flatMap((strand, index) => {
      const { kind, rope, still, thread } = strand
      const traced = trace && thread.tripId === trace.trip && kind !== 'daytrip'
        ? trace.drawn.get(strand) ?? []
        : null
      const shape = traced
        ? { points: traced }
        : rope ?? (still && { points: still })
      return shape && shape.points.length > 1 && active(strand)
        ? [
            {
              kind,
              rope: shape,
              color: inks[index],
              mode: thread.mode,
              strength: strengthOf(strengths, thread.tripId),
            },
          ]
        : []
    }), palette, dpr)

    // The pen at the front of the line while it draws
    if (trace?.pen) {
      ctx.save()
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = trace.ink ?? palette.route
      ctx.beginPath()
      ctx.arc(trace.pen.x, trace.pen.y, 4, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
  }

  function settle() {
    anchor()
    for (const strand of strands) {
      const { rope, physics } = strand
      if (rope && active(strand))
        restingShape(rope, 4000, { ...SETTLE, gravity: physics.gravity, epsilon: physics.epsilon })
    }
    draw()
  }

  function tick(now: number) {
    frame = 0
    carry += Math.min(now - (last || now - 1000 / 60), 100) / 1000
    last = now
    anchor()
    const steps = Math.min(Math.floor(carry / STEP_DT), SUBSTEPS * 2)
    carry = steps === SUBSTEPS * 2
      ? 0
      : carry - steps * STEP_DT
    for (let count = 0; count < steps; count++) {
      for (const strand of strands) {
        const { rope, physics } = strand
        if (rope && active(strand)) {
          step(rope, {
            gravity: physics.gravity,
            damping: DAMPING,
            iterations: ITERATIONS,
            dt: STEP_DT,
          })
        }
      }
    }
    draw()
    const busy = moving || traced !== null || now < tailUntil || strands.some(strand => strand.rope && active(strand) && !isSettled(strand.rope, strand.physics.epsilon))
    if (busy) {
      frame = requestAnimationFrame(tick)
    }
    else {
      last = 0
      carry = 0
    }
  }

  function wake() {
    if (reducedMotion) {
      settle()
      return
    }
    tailUntil = performance.now() + TAIL
    if (!frame)
      frame = requestAnimationFrame(tick)
  }

  const observer = new ResizeObserver(([entry]) => {
    width = entry.contentRect.width
    height = entry.contentRect.height
    size()
    // Redrawn right away, since resizing the canvas clears it
    if (reducedMotion) {
      settle()
    }
    else {
      anchor()
      draw()
      wake()
    }
  })

  size()
  settle()
  observer.observe(target)

  return {
    // A move in progress: pins have just been repositioned, so the ends follow them in the same frame
    move() {
      if (reducedMotion) {
        settle()
        return
      }
      anchor()
      draw()
      wake()
    },
    moving(value: boolean) {
      moving = value && !reducedMotion
      wake()
    },
    redraw: wake,
    // Shows the legs out from home and back for this trip only, or for none
    showHomes(tripId: number | null) {
      if (homeTrip === tripId)
        return
      homeTrip = tripId
      anchor()
      draw()
      wake()
    },
    // Draws a trip out along the way I went, once. Left as it is when motion is turned down
    trace(trip: number) {
      if (reducedMotion)
        return
      traced = {
        trip,
        since: performance.now(),
      }
      wake()
    },
    // Brings some trips forward and lets the rest step back. Nothing moved, so one repaint does it
    emphasize(next: Strengths) {
      strengths = next
      // A trip that comes into full view gets its rope, and one that steps back gives it up
      anchor()
      draw()
    },
    // The theme changed under the canvas. Nothing moved, so one repaint in the new colours does it
    repaint(next: ThreadPalette) {
      palette = next
      inks = threads.map(inkOf)
      draw()
    },
    destroy() {
      cancelAnimationFrame(frame)
      frame = 0
      observer.disconnect()
      canvas.remove()
    },
  }
}

export type ThreadOverlay = ReturnType<typeof threadOverlay>
