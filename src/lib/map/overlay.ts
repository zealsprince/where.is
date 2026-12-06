import type { Strengths } from './emphasis.ts'
import type { Rope, ScreenPoint } from './rope.ts'
import type { DrawnThread, Thread, ThreadKind, ThreadPalette } from './threads.ts'
import type { TraceStep } from './trace.ts'
import { pathDetail } from './detail.ts'
import { strengthOf } from './emphasis.ts'
import { createRope, distance, follow, isSettled, restingShape, setRestLength, step } from './rope.ts'
import { DAMPING, drawThreads, ITERATIONS, STEP_DT, SUBSTEPS, threadPhysics } from './threads.ts'
import { twinsOf } from './twins.ts'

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
  // The exact path in as much detail as the zoom shows
  detail?: ReturnType<typeof pathDetail>
}

// Keeps swinging this long after the map stops, so the last frames of a move are never skipped
const TAIL = 250
// How strongly a playing trip's way ahead of the pen still shows
const GHOST = 0.3
// How much of a rest the day trips from that stop take to draw out, so the pen sits a moment before it moves on
const LOOPING = 0.85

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
// How far north of a path's start to look, in degrees, to learn how many pixels a degree is at this zoom
const PROBE = 0.01
const north = ({ lat, lng }: { lat: number, lng: number }) => ({ lat: lat + PROBE, lng })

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
    detail: thread.path && pathDetail(thread.path),
  }))

  // Legs that run along the very same line, there and back or on two trips, share a group. In step with strands
  const twins = twinsOf(threads)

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
  // A move has anchored and drawn since the last tick, so the tick needn't do either again
  let painted = false
  let tailUntil = 0
  // How strongly each trip shows. Empty shows them all in full
  let strengths: Strengths = firstStrengths ?? new Map()
  // The one trip whose legs out from home and back are drawn. Every trip's at once was too many ropes to swing
  let homeTrip: number | null = null
  // A trip filtered out of the list has no strength at all, and its threads are neither moved nor drawn
  const active = ({ kind, thread }: Strand) => (kind !== 'home' || thread.tripId === homeTrip) && strengthOf(strengths, thread.tripId) > 0
  const swinging = (strand: Strand) => active(strand) && strengthOf(strengths, strand.thread.tripId) >= 1
  // A trip I just picked, playing itself out a step at a time: the way into each stop, then a rest there
  let traced: { trip: number, steps: readonly TraceStep[], since: number, at: number, onstep?: (step: number | null) => void } | null = null

  // Has the trip's page told of a step change since the last frame. Null once it's done
  function reach(step: number | null) {
    if (!traced || traced.at === step)
      return
    traced.at = step ?? -1
    traced.onstep?.(step)
  }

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
        strand.still = strand.detail
          ? strand.detail(PROBE / Math.max(distance(a, project(north(strand.thread.from), width, height)), 1e-6))
              .map(point => project(point, width, height))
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

    const { trip, steps } = traced
    const mine = strands.filter(strand => strand.thread.tripId === trip && active(strand))
    const ways = mine.filter(strand => strand.kind !== 'daytrip')
    const loops = mine.filter(strand => strand.kind === 'daytrip')
    const shapeOf = (strand: Strand) => strand.rope?.points ?? strand.still ?? []
    const drawn = new Map<Strand, ScreenPoint[]>()

    // A thread with no step of its own isn't part of the way, so it's there from the start
    for (const strand of mine) {
      if (strand.thread.step === undefined)
        drawn.set(strand, shapeOf(strand))
    }

    // The day trips from a stop, drawn out while the pen rests there: a turn each, the pieces of one loop in order.
    // Returns where the pen is while one is still going
    const unwind = (resting: readonly Strand[], share: number) => {
      const turns = Math.max(...resting.map(strand => strand.thread.slot ?? 0)) + 1
      let pen: ScreenPoint | undefined
      for (const pieces of Map.groupBy(resting, strand => strand.thread.loop ?? -1).values()) {
        const local = Math.min(1, Math.max(0, share * turns - (pieces[0].thread.slot ?? 0)))
        const eased = (1 - Math.cos(Math.PI * local)) / 2
        const shapes = pieces.map(shapeOf)
        let left = shapes.reduce((sum, points) => sum + lengthOf(points), 0) * eased
        for (const [at, strand] of pieces.entries()) {
          const points = cut(shapes[at], left)
          drawn.set(strand, points)
          left -= lengthOf(shapes[at])
          if (local > 0 && local < 1 && points.length > 1)
            pen = points.at(-1)
        }
      }
      return pen
    }

    let clock = performance.now() - traced.since
    let pen: ScreenPoint | undefined
    for (const [index, step] of steps.entries()) {
      const going = ways.filter(strand => strand.thread.step === index)
      const resting = loops.filter(strand => strand.thread.step === index)
      const shapes = going.map(shapeOf)
      // Nothing to draw, as on the way out of a trip with no home on file, takes no time
      const travel = going.length
        ? step.travel
        : 0

      if (clock < travel + step.dwell) {
        reach(index)
        const total = shapes.reduce((sum, points) => sum + lengthOf(points), 0)
        // Eased in and out, so the pen sets off and pulls in rather than jumping
        const share = clock < travel
          ? (1 - Math.cos(Math.PI * clock / travel)) / 2
          : 1
        let left = total * share
        for (const [at, strand] of going.entries()) {
          const points = cut(shapes[at], left)
          drawn.set(strand, points)
          left -= lengthOf(shapes[at])
          if (points.length > 1)
            pen = points.at(-1)
        }

        // The day trips go out once the pen is in, and are all back a little before it sets off again
        if (clock >= travel && resting.length && step.dwell > 0)
          pen = unwind(resting, Math.min(1, (clock - travel) / (step.dwell * LOOPING))) ?? pen

        // Resting at a stop with nothing drawn yet: the pen waits where the next stretch sets off
        const next = ways.find(strand => (strand.thread.step ?? -1) > index)
        pen ??= next && shapeOf(next)[0]
        return {
          trip,
          drawn,
          pen,
          ink: inks[strands.indexOf(going[0] ?? mine[0])],
        }
      }

      clock -= travel + step.dwell
      for (const [at, strand] of going.entries()) {
        drawn.set(strand, shapes[at])
        pen = shapes[at].at(-1) ?? pen
      }
      for (const strand of resting)
        drawn.set(strand, shapeOf(strand))
    }

    reach(null)
    traced = null
    return null
  }

  function draw() {
    if (!ctx)
      return

    const trace = tracing()
    const ghosts: DrawnThread[] = []
    const ropes: DrawnThread[] = []

    // Of each group of legs along one line only one is stroked, the one shown strongest, so a faded trip's copy
    // never lies over the trip in focus. A trip playing out draws all of its own
    const playing = (strand: Strand) => trace !== null && strand.thread.tripId === trace.trip
    const stroked = new Map<number, number>()
    for (const [index, strand] of strands.entries()) {
      if (!active(strand) || playing(strand))
        continue

      const group = twins[index]
      const best = stroked.get(group)
      if (best === undefined || strengthOf(strengths, strand.thread.tripId) >= strengthOf(strengths, strands[best].thread.tripId))
        stroked.set(group, index)
    }

    for (const [index, strand] of strands.entries()) {
      const { kind, rope, still, thread } = strand
      const whole = rope ?? (still && { points: still })
      if (!whole || !active(strand))
        continue
      if (!playing(strand) && stroked.get(twins[index]) !== index)
        continue

      const drawn = {
        // The way out and back by road or rail looks like any other leg. Only a flight, or a gap I never said how I
        // crossed, keeps home's dashes
        kind: kind === 'home' && thread.exact
          ? 'route'
          : kind,
        rope: whole,
        color: inks[index],
        mode: thread.mode,
        strength: strengthOf(strengths, thread.tripId),
      }

      // While a trip plays out, the whole of it stays on the map, faded, with the part drawn so far over it
      const traced = trace && thread.tripId === trace.trip
        ? trace.drawn.get(strand) ?? []
        : null
      if (traced) {
        ghosts.push({ ...drawn, strength: drawn.strength * GHOST })
        if (traced.length > 1) {
          ropes.push({
            ...drawn,
            rope: { points: traced },
          })
        }
        continue
      }

      if (whole.points.length > 1)
        ropes.push(drawn)
    }
    drawThreads(ctx, [
      ...ghosts,
      ...ropes,
    ], palette, dpr)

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
    if (!painted)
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
    // A rope that swung, or a pen that moved, needs the frame painted again even right after a move
    const swung = steps > 0 && strands.some(strand => strand.rope && active(strand))
    if (!painted || swung || traced)
      draw()
    painted = false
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
      painted = true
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
    // Plays a trip out along the way I went, once, telling which step it's on. Left as it is when motion is turned down.
    // Null stops whatever was playing
    trace(trip: number | null, steps: readonly TraceStep[] = [], onstep?: (step: number | null) => void) {
      traced?.onstep?.(null)
      traced = null
      if (trip === null || reducedMotion) {
        draw()
        return
      }

      traced = {
        trip,
        steps,
        since: performance.now(),
        at: -1,
        onstep,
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
