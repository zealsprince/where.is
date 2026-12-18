import type { Mode } from '../look.ts'
import type { DayTripRoute, Pin } from './bounds.ts'
import type { Rope, ScreenPoint } from './rope.ts'
import { km } from '../geo.ts'
import { dayTripPath, groupByTrip } from './bounds.ts'

// A home thread is the dashed leg out from where I lived to a trip's first stop, or back from its last
export type ThreadKind = 'route' | 'daytrip' | 'home'

interface Point { lat: number, lng: number }

export interface Thread {
  kind: ThreadKind
  from: Point
  to: Point
  tripId?: number
  // A route in its trip's ink, the palette's red when left out
  color?: string
  // How the leg went. Left out it hangs as a plain string, the way a flight always has
  mode?: Mode
  // A leg I went over the ground, so it's the path itself: drawn still and straight, with no swing and no sag
  exact?: boolean
  // The way along the roads from from to to, ends included. An exact leg draws through it instead of straight
  path?: readonly Point[]
  // Where in its trip it falls: 0 the way out to the first stop, n the way into the nth, one past the last the way home.
  // A day trip takes its base's step and draws while the pen rests there
  step?: number
  // A day trip's turn during that rest. Day trips on the same day share one and draw together
  slot?: number
  // Which day trip a piece belongs to, so the pieces of one loop draw one after another
  loop?: number
}

export interface DrawnThread {
  kind: ThreadKind
  // A swinging rope, or the still shape of one. Only the points get drawn
  rope: Pick<Rope, 'points'>
  color?: string
  mode?: Mode
  // How much of the thread shows, from 0 to 1. In full when left out
  strength?: number
}

export interface ThreadPalette {
  route: string
  shadow: string
  daytrip: string
  // The map's paper, to hollow out a road. Without it a road is drawn solid
  paper?: string
  // Turns a thread's own colour into one a canvas can paint with. A trip's ink arrives as a custom property
  ink?: (color: string) => string
}

// Where a trip left from and where it came back to. Either is null when there's no home on file for the day, or the
// trip isn't over yet
export interface TripHome {
  tripId: number
  from: Point | null
  to: Point | null
  // The trip's own mode, for the way back
  mode?: Mode
}

type Waypoint = Point & { mode?: Mode, exact?: boolean }

// One stretch of how I actually travelled, drawn in place of the straight line it stands for
export interface TripLeg {
  tripId: number
  segment: 'out' | 'arrive' | 'back' | 'day'
  // The stop an arrive leg leads into
  stopId: number | null
  // The day trip a day leg is a step of
  dayTripId?: number | null
  from: Point
  to: Point
  mode?: Mode
  path?: readonly Point[]
}

const GROUND: readonly Mode[] = ['train', 'road', 'ship', 'hike']

// A flight's legs only say where it took off and landed, so they keep hanging like string. The rest are the real way
export const overGround = (mode: Mode | undefined) => mode !== undefined && GROUND.includes(mode)

// A stretch all of whose legs went over the ground. The timeline draws a stretch as one line, so it's exact only then
export function exactStretch(chain: readonly Pick<TripLeg, 'mode'>[], fallback?: Mode) {
  return chain.length > 0 && chain.every(leg => overGround(leg.mode ?? fallback))
}

// Past this many kilometres between home and where the legs start, a dashed line closes the gap. Closer than that the
// legs simply begin at home, the way a flight from the airport down the road does
const GAP_KM = 30

// One thread per leg between consecutive stops of a trip, each day trip as a loop out from its base and back, and a
// dashed leg from home to the first stop and from the last stop home
export function buildThreads(stops: readonly Pin[], dayTrips: readonly DayTripRoute[], homes: readonly TripHome[] = [], legs: readonly TripLeg[] = []): Thread[] {
  const threads: Thread[] = []
  const add = (kind: ThreadKind, path: readonly Waypoint[], trip: Pick<Thread, 'tripId' | 'color' | 'path' | 'step' | 'slot' | 'loop'> = {}) => {
    for (let index = 1; index < path.length; index++) {
      const from = path[index - 1]
      const to = path[index]
      if (from.lat !== to.lat || from.lng !== to.lng) {
        // A leg goes the way I arrived at its far end
        threads.push({
          kind,
          from: { lat: from.lat, lng: from.lng },
          to: { lat: to.lat, lng: to.lng },
          ...trip,
          ...to.mode
            ? { mode: to.mode }
            : {},
          ...to.exact
            ? { exact: true }
            : {},
        })
      }
    }
  }

  const legsOf = (tripId: number | undefined, segment: TripLeg['segment'], stopId: number | null = null) =>
    legs.filter(leg => leg.tripId === tripId && leg.segment === segment && leg.stopId === stopId)
  const along = (kind: ThreadKind, chain: readonly TripLeg[], trip: Pick<Thread, 'tripId' | 'color' | 'step' | 'slot' | 'loop'>, fallback?: Mode) => {
    for (const leg of chain) {
      const mode = leg.mode ?? fallback
      add(kind, [
        leg.from,
        {
          ...leg.to,
          mode,
          exact: overGround(mode),
        },
      ], leg.path && overGround(mode)
        ? { ...trip, path: leg.path }
        : trip)
    }
  }

  const groups = groupByTrip(stops)
  for (const group of groups) {
    const trip = { tripId: group[0].tripId, color: group[0].color }
    for (let index = 1; index < group.length; index++) {
      const stop = group[index]
      const chain = legsOf(trip.tripId, 'arrive', stop.id)
      const into = { ...trip, step: index }
      if (chain.length)
        along('route', chain, into, stop.mode)
      else
        add('route', [group[index - 1], stop], into)
    }
  }

  // The way out and back come from the legs alone. A reader who may not know my home gets them without the legs that
  // touch it and no home, so they start and end wherever the legs they have do, and nothing reaches toward home
  const homeOf = new Map<number | undefined, TripHome>(homes.map(home => [home.tripId, home]))
  for (const group of groups) {
    const tripId = group[0].tripId
    const home = homeOf.get(tripId)
    const out = { tripId, color: group[0].color, step: 0 }
    const back = { ...out, step: group.length }
    const first = group[0]
    const last = group.at(-1)!

    // Home to the first leg, the legs themselves, then on to the first stop, each gap only if it's a real one
    const outLegs = legsOf(tripId, 'out')
    if (outLegs.length) {
      if (home?.from && km(home.from, outLegs[0].from) > GAP_KM)
        add('home', [home.from, outLegs[0].from], out)
      along('home', outLegs, out)
      if (km(outLegs.at(-1)!.to, first) > GAP_KM)
        add('home', [outLegs.at(-1)!.to, first], out)
    }
    else if (home?.from) {
      add('home', [home.from, first], out)
    }

    const backLegs = legsOf(tripId, 'back')
    if (backLegs.length) {
      if (km(last, backLegs[0].from) > GAP_KM)
        add('home', [last, backLegs[0].from], back)
      along('home', backLegs, back, home?.mode)
      if (home?.to && km(backLegs.at(-1)!.to, home.to) > GAP_KM)
        add('home', [backLegs.at(-1)!.to, home.to], back)
    }
    else if (home?.to) {
      add('home', [
        last,
        { ...home.to, mode: home.mode },
      ], back)
    }
  }

  // A day trip wears the ink of its base's trip and fades along with it
  const bases = new Map(stops.map(stop => [stop.id, stop]))
  const stepOf = new Map(groups.flatMap(group => group.map((stop, index) => [stop.id, index] as const)))
  const slots = dayTripSlots(dayTrips)
  for (const [index, dayTrip] of dayTrips.entries()) {
    const base = bases.get(dayTrip.stopId)
    const { mode } = dayTrip
    const trip = {
      tripId: base?.tripId,
      color: base?.color,
      step: stepOf.get(dayTrip.stopId),
      slot: slots[index],
      loop: index,
    }

    // Steps I laid out myself are the way the day went, each by its own mode, wherever they start and end
    const steps = dayTrip.id === undefined
      ? []
      : legs.filter(leg => leg.segment === 'day' && leg.dayTripId === dayTrip.id)
    if (steps.length) {
      along('daytrip', steps, trip, mode)
      continue
    }

    // A loop routed along the roads starts and ends at its base, so it's one thread through its whole path
    if (base && dayTrip.path && overGround(mode)) {
      threads.push({
        kind: 'daytrip',
        from: { lat: base.lat, lng: base.lng },
        to: { lat: base.lat, lng: base.lng },
        ...trip,
        mode,
        exact: true,
        path: dayTrip.path.map(([lng, lat]) => ({ lat, lng })),
      })
      continue
    }

    add('daytrip', dayTripPath(base, dayTrip.pins).map(([lng, lat]) => ({
      lat,
      lng,
      mode,
      exact: overGround(mode),
    })), trip)
  }

  return threads
}

// Each day trip's turn while the pen rests at its base: in date order, with the day trips of one day sharing a turn.
// One without a date gets a turn of its own, after the dated ones
export function dayTripSlots(dayTrips: readonly Pick<DayTripRoute, 'stopId' | 'date'>[]): number[] {
  const slots: number[] = Array.from<number>({ length: dayTrips.length }).fill(0)
  const byStop = Map.groupBy(dayTrips.map((dayTrip, index) => ({ dayTrip, index })), ({ dayTrip }) => dayTrip.stopId)
  for (const list of byStop.values()) {
    const ordered = list.toSorted((a, b) => byDate(a.dayTrip.date, b.dayTrip.date))
    let slot = -1
    let day: string | undefined
    for (const { dayTrip, index } of ordered) {
      if (slot < 0 || !dayTrip.date || dayTrip.date !== day)
        slot++
      day = dayTrip.date
      slots[index] = slot
    }
  }

  return slots
}

// ISO dates sort as text. One without a date goes last
function byDate(a: string | undefined, b: string | undefined) {
  if (a === b)
    return 0
  if (!a || !b) {
    return a
      ? -1
      : 1
  }
  return a < b
    ? -1
    : 1
}

// How many turns the day trips at each base take
export function dayTripTurns(dayTrips: readonly Pick<DayTripRoute, 'stopId' | 'date'>[]): Map<number, number> {
  const turns = new Map<number, number>()
  for (const [index, slot] of dayTripSlots(dayTrips).entries()) {
    const stopId = dayTrips[index].stopId
    turns.set(stopId, Math.max(turns.get(stopId) ?? 0, slot + 1))
  }
  return turns
}

// Three steps a frame keep the string stiff enough to hang under real gravity
export const SUBSTEPS = 3
export const STEP_DT = 1 / 60 / SUBSTEPS
export const DAMPING = 0.985
export const ITERATIONS = 3
// Gravity grows with the chord, so a thread rests at about 5% sag whatever the zoom
const PULL = 2.25
// Past this many pixels gravity stops growing, so a thread across a continent sags proportionally less
const LONGEST = 480

export function threadPhysics(chord: number) {
  const gravity = PULL * Math.min(chord, LONGEST)
  return {
    gravity,
    slack: 0,
    // A quarter of one step's fall, so a rope that has just been let go never reads as resting
    epsilon: gravity * STEP_DT * STEP_DT / 4,
  }
}

// Adds the points to the current path: quadratic curves through the midpoints, with the points as control points
function traceInto(ctx: CanvasRenderingContext2D, points: readonly ScreenPoint[]) {
  ctx.moveTo(points[0].x, points[0].y)
  for (let index = 1; index < points.length - 1; index++) {
    const point = points[index]
    const next = points[index + 1]
    ctx.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2)
  }
  const last = points.at(-1)!
  ctx.lineTo(last.x, last.y)
}

// The canvas in CSS pixels, grown on every side by enough to hide a stroke's width and a sleeper's reach
interface View {
  left: number
  top: number
  right: number
  bottom: number
}

const VIEW_MARGIN = 32

function viewOf(ctx: CanvasRenderingContext2D, dpr: number): View {
  return {
    left: -VIEW_MARGIN,
    top: -VIEW_MARGIN,
    right: ctx.canvas.width / dpr + VIEW_MARGIN,
    bottom: ctx.canvas.height / dpr + VIEW_MARGIN,
  }
}

// One curve of a traced rope: from start, bent toward control, to end. A straight stretch has its control halfway
type Piece = [ScreenPoint, ScreenPoint, ScreenPoint]

interface Run {
  // How far along the whole rope this run starts, so a dash pattern picks up where it would have been
  at: number
  pieces: Piece[]
}

const mid = (a: ScreenPoint, b: ScreenPoint) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

// The same curve trace draws: quadratics through the midpoints with the rope points as controls, then straight on
function piecesOf(points: readonly ScreenPoint[], dx: number, dy: number): Piece[] {
  const at = (point: ScreenPoint) => ({ x: point.x + dx, y: point.y + dy })
  const pieces: Piece[] = []
  let start = at(points[0])
  for (let index = 1; index < points.length - 1; index++) {
    const end = at(mid(points[index], points[index + 1]))
    pieces.push([
      start,
      at(points[index]),
      end,
    ])
    start = end
  }

  const last = at(points[points.length - 1])
  pieces.push([
    start,
    mid(start, last),
    last,
  ])
  return pieces
}

// Gravesen's estimate, close to exact for the nearly straight pieces that zooming in leaves
function pieceLength([a, c, b]: Piece) {
  return (2 * Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(b.x - c.x, b.y - c.y)) / 3
}

// Halves a quadratic exactly, so the halves draw the same curve
function split([a, c, b]: Piece): [Piece, Piece] {
  const ac = mid(a, c)
  const cb = mid(c, b)
  const middle = mid(ac, cb)
  return [
    [a, ac, middle],
    [middle, cb, b],
  ]
}

// Zoomed in close, a thread runs far past the canvas on both sides, a million pixels and more. Stroked whole, a
// dashed leg walks every dash of that and a train lays every sleeper, each frame, and the page locks up.
// So each piece is halved until it's about canvas-sized and only the halves that land on the canvas are kept
function visibleRuns(points: readonly ScreenPoint[], view: View, dx = 0, dy = 0): Run[] {
  const runs: Run[] = []
  const limit = 2 * Math.max(view.right - view.left, view.bottom - view.top)
  let at = 0
  let current: Run | undefined

  const visit = (piece: Piece, depth: number) => {
    const xs = piece.map(point => point.x)
    const ys = piece.map(point => point.y)
    const left = Math.min(...xs)
    const right = Math.max(...xs)
    const top = Math.min(...ys)
    const bottom = Math.max(...ys)

    // The curve stays inside the box of its three points, so a box off the canvas is a curve off the canvas
    if (right < view.left || left > view.right || bottom < view.top || top > view.bottom) {
      current = undefined
      at += pieceLength(piece)
      return
    }

    if (depth < 40 && Math.max(right - left, bottom - top) > limit) {
      const [first, second] = split(piece)
      visit(first, depth + 1)
      visit(second, depth + 1)
      return
    }

    if (!current) {
      current = { at, pieces: [] }
      runs.push(current)
    }
    current.pieces.push(piece)
    at += pieceLength(piece)
  }

  for (const piece of piecesOf(points, dx, dy))
    visit(piece, 0)

  return runs
}

function traceRun(ctx: CanvasRenderingContext2D, { pieces }: Run) {
  ctx.moveTo(pieces[0][0].x, pieces[0][0].y)
  for (const [, control, end] of pieces)
    ctx.quadraticCurveTo(control.x, control.y, end.x, end.y)
}

// The rope as trace draws it, minus whatever falls off the canvas
function traceVisible(ctx: CanvasRenderingContext2D, points: readonly ScreenPoint[], view: View, dx = 0, dy = 0) {
  ctx.beginPath()
  for (const run of visibleRuns(points, view, dx, dy))
    traceRun(ctx, run)
}

// Where the segment from a to b is inside the view, as a range of 0 to 1 along it. Liang-Barsky
function clipRange(a: ScreenPoint, b: ScreenPoint, view: View): [number, number] | undefined {
  const dx = b.x - a.x
  const dy = b.y - a.y
  let low = 0
  let high = 1
  const edges: [number, number][] = [
    [-dx, a.x - view.left],
    [dx, view.right - a.x],
    [-dy, a.y - view.top],
    [dy, view.bottom - a.y],
  ]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0)
        return undefined
      continue
    }

    const t = q / p
    if (p < 0)
      low = Math.max(low, t)
    else
      high = Math.min(high, t)
    if (low > high)
      return undefined
  }

  return [low, high]
}

interface Step extends ScreenPoint {
  // Which way the line runs here, as a unit vector
  dx: number
  dy: number
  // Counted from the start of the rope, so a wave keeps its phase however much of the rope is off the canvas
  index: number
}

// Points every spacing pixels along the rope, so ticks and waves sit evenly whatever the rope's segments do. Only the
// ones on the canvas, for the same reason as visibleRuns
function along(points: readonly ScreenPoint[], spacing: number, view: View): Step[] {
  const steps: Step[] = []
  let travelled = 0
  // A step right on the joint between two stretches belongs to the first
  let taken = -1
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1]
    const b = points[index]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    const range = length
      ? clipRange(a, b, view)
      : undefined

    if (range) {
      const dx = (b.x - a.x) / length
      const dy = (b.y - a.y) / length

      // The steps sit at spacing / 2 + k * spacing from the start, so the first and last k on this stretch fall out
      const first = Math.ceil((travelled + range[0] * length - spacing / 2) / spacing)
      const last = Math.floor((travelled + range[1] * length - spacing / 2) / spacing)
      for (let k = Math.max(first, taken + 1); k <= last; k++) {
        const offset = spacing / 2 + k * spacing - travelled
        steps.push({
          x: a.x + dx * offset,
          y: a.y + dy * offset,
          dx,
          dy,
          index: k,
        })
        taken = k
      }
    }

    travelled += length
  }

  return steps
}

// Cuts the steps where they leave the canvas, so a wave that goes off and comes back isn't joined across the gap
function stretches(steps: readonly Step[]): Step[][] {
  const runs: Step[][] = []
  for (const step of steps) {
    const run = runs.at(-1)
    if (run && run.at(-1)!.index === step.index - 1)
      run.push(step)
    else
      runs.push([step])
  }

  return runs
}

const SLEEPER_GAP = 7
// How far apart the dots on a trail sit, in screen pixels
const TRAIL_GAP = 4.5
// A flight's dots sit further apart than a footpath's, so the two never read the same
const FLIGHT_DOTS = [0.1, 6]
const SLEEPER_HALF = 2.6
const WAVE_LENGTH = 10
const WAVE_HEIGHT = 1.6

// A route in its mode. A flight, or a leg I haven't said anything about, is the plain string
function strokeRoute(ctx: CanvasRenderingContext2D, points: readonly ScreenPoint[], mode: Mode | undefined, paper: string | undefined, view: View) {
  switch (mode) {
    case 'train': {
      traceVisible(ctx, points, view)
      ctx.stroke()

      // Sleepers across the line
      const width = ctx.lineWidth
      ctx.lineWidth = 1
      ctx.beginPath()
      for (const { x, y, dx, dy } of along(points, SLEEPER_GAP, view)) {
        ctx.moveTo(x + dy * SLEEPER_HALF, y - dx * SLEEPER_HALF)
        ctx.lineTo(x - dy * SLEEPER_HALF, y + dx * SLEEPER_HALF)
      }
      ctx.stroke()
      ctx.lineWidth = width
      break
    }

    case 'road': {
      // A wide stroke with a thin line of paper down the middle reads as a road
      const width = ctx.lineWidth
      const ink = ctx.strokeStyle
      ctx.lineWidth = width + 1.6
      traceVisible(ctx, points, view)
      ctx.stroke()
      if (paper) {
        ctx.strokeStyle = paper
        ctx.lineWidth = 1.1
        traceVisible(ctx, points, view)
        ctx.stroke()
        ctx.strokeStyle = ink
      }
      ctx.lineWidth = width
      break
    }

    case 'flight': {
      ctx.setLineDash(FLIGHT_DOTS)
      traceVisible(ctx, points, view)
      ctx.stroke()
      ctx.setLineDash([])
      break
    }

    case 'hike': {
      // Dots close together, the way a footpath is marked on a walking map
      const width = ctx.lineWidth
      ctx.lineWidth = width + 1.2
      ctx.setLineDash([0.1, TRAIL_GAP])
      traceVisible(ctx, points, view)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.lineWidth = width
      break
    }

    case 'ship': {
      const waves = stretches(along(points, 2, view)).map(run => run.map(({ x, y, dx, dy, index }) => {
        const lift = Math.sin(index * 2 / WAVE_LENGTH * Math.PI * 2) * WAVE_HEIGHT
        return { x: x + dy * lift, y: y - dx * lift }
      }))

      // A rope too short to carry a wave is drawn plain
      if (!waves.some(wave => wave.length > 1)) {
        traceVisible(ctx, points, view)
        ctx.stroke()
        break
      }

      ctx.beginPath()
      for (const wave of waves) {
        if (wave.length > 1)
          traceInto(ctx, wave)
      }
      ctx.stroke()
      break
    }

    default:
      traceVisible(ctx, points, view)
      ctx.stroke()
  }
}

export function drawThreads(ctx: CanvasRenderingContext2D, ropes: readonly DrawnThread[], palette: ThreadPalette, dpr: number) {
  const view = viewOf(ctx, dpr)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  // Day trips in their trip's ink and their own mode, thinner and fainter than the trip, so it still reads first
  for (const { kind, rope, color, mode, strength = 1 } of ropes) {
    if (kind !== 'daytrip')
      continue

    ctx.strokeStyle = color ?? palette.daytrip
    ctx.lineWidth = 1.2
    ctx.globalAlpha = 0.75 * strength
    strokeRoute(ctx, rope.points, mode, palette.paper, view)
  }

  // Home legs go under the trips themselves, dashed and thinner, so a trip reads before the way there
  const homeLegs = ropes.filter(({ kind }) => kind === 'home')
  if (homeLegs.length) {
    ctx.lineWidth = 1.4
    ctx.setLineDash([5, 5])
    for (const { rope, color, strength = 1 } of homeLegs) {
      ctx.strokeStyle = color ?? palette.route
      ctx.globalAlpha = 0.6 * strength

      // Each stretch on the canvas is stroked on its own, its dashes offset to fall where the whole leg's would
      for (const run of visibleRuns(rope.points, view)) {
        ctx.lineDashOffset = run.at
        ctx.beginPath()
        traceRun(ctx, run)
        ctx.stroke()
      }
    }
    ctx.setLineDash([])
    ctx.lineDashOffset = 0
  }

  for (const { kind, rope, color, mode, strength = 1 } of ropes) {
    if (kind !== 'route')
      continue

    // A dotted flight casts dots, not a solid line under them
    ctx.strokeStyle = palette.shadow
    ctx.globalAlpha = 0.2 * strength
    ctx.lineWidth = 2
    if (mode === 'flight')
      ctx.setLineDash(FLIGHT_DOTS)
    traceVisible(ctx, rope.points, view, 1, 1)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.strokeStyle = color ?? palette.route
    ctx.globalAlpha = strength
    strokeRoute(ctx, rope.points, mode, palette.paper, view)
  }

  ctx.restore()
}
