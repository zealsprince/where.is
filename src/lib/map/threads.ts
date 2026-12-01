import type { Mode } from '../look.ts'
import type { DayTripRoute, Pin } from './bounds.ts'
import type { Rope, ScreenPoint } from './rope.ts'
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

type Waypoint = Point & { mode?: Mode }

// One stretch of how I actually travelled, drawn in place of the straight line it stands for
export interface TripLeg {
  tripId: number
  segment: 'out' | 'arrive' | 'back'
  // The stop an arrive leg leads into
  stopId: number | null
  from: Point
  to: Point
  mode?: Mode
}

// Past this many kilometres between home and where the legs start, a dashed line closes the gap. Closer than that the
// legs simply begin at home, the way a flight from the airport down the road does
const GAP_KM = 30

function km(a: Point, b: Point) {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

// One thread per leg between consecutive stops of a trip, each day trip as a loop out from its base and back, and a
// dashed leg from home to the first stop and from the last stop home
export function buildThreads(stops: readonly Pin[], dayTrips: readonly DayTripRoute[], homes: readonly TripHome[] = [], legs: readonly TripLeg[] = []): Thread[] {
  const threads: Thread[] = []
  const add = (kind: ThreadKind, path: readonly Waypoint[], trip: Pick<Thread, 'tripId' | 'color'> = {}) => {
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
        })
      }
    }
  }

  const legsOf = (tripId: number | undefined, segment: TripLeg['segment'], stopId: number | null = null) =>
    legs.filter(leg => leg.tripId === tripId && leg.segment === segment && leg.stopId === stopId)
  const along = (kind: ThreadKind, chain: readonly TripLeg[], trip: Pick<Thread, 'tripId' | 'color'>, fallback?: Mode) => {
    for (const leg of chain) {
      add(kind, [
        leg.from,
        { ...leg.to, mode: leg.mode ?? fallback },
      ], trip)
    }
  }

  const groups = groupByTrip(stops)
  for (const group of groups) {
    const trip = { tripId: group[0].tripId, color: group[0].color }
    for (let index = 1; index < group.length; index++) {
      const stop = group[index]
      const chain = legsOf(trip.tripId, 'arrive', stop.id)
      if (chain.length)
        along('route', chain, trip, stop.mode)
      else
        add('route', [group[index - 1], stop], trip)
    }
  }

  const byTrip = new Map(groups.map(group => [group[0].tripId, group]))
  for (const home of homes) {
    const group = byTrip.get(home.tripId)
    if (!group)
      continue

    const trip = { tripId: home.tripId, color: group[0].color }
    const first = group[0]
    const last = group.at(-1)!

    // Home to the first leg, the legs themselves, then on to the first stop, each gap only if it's a real one
    const out = legsOf(home.tripId, 'out')
    if (out.length) {
      if (home.from && km(home.from, out[0].from) > GAP_KM)
        add('home', [home.from, out[0].from], trip)
      along('home', out, trip)
      if (km(out.at(-1)!.to, first) > GAP_KM)
        add('home', [out.at(-1)!.to, first], trip)
    }
    else if (home.from) {
      add('home', [home.from, first], trip)
    }

    const back = legsOf(home.tripId, 'back')
    if (back.length) {
      if (km(last, back[0].from) > GAP_KM)
        add('home', [last, back[0].from], trip)
      along('home', back, trip, home.mode)
      if (home.to && km(back.at(-1)!.to, home.to) > GAP_KM)
        add('home', [back.at(-1)!.to, home.to], trip)
    }
    else if (home.to) {
      add('home', [
        last,
        { ...home.to, mode: home.mode },
      ], trip)
    }
  }

  // A day trip stays sepia and only borrows the trip of its base, so it fades along with it
  const bases = new Map(stops.map(stop => [stop.id, stop]))
  for (const dayTrip of dayTrips) {
    const base = bases.get(dayTrip.stopId)
    add('daytrip', dayTripPath(base, dayTrip.pins).map(([lng, lat]) => ({ lat, lng })), { tripId: base?.tripId })
  }

  return threads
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

function trace(ctx: CanvasRenderingContext2D, points: readonly ScreenPoint[], dx = 0, dy = 0) {
  ctx.beginPath()
  ctx.moveTo(points[0].x + dx, points[0].y + dy)
  // Quadratic curves through the midpoints, with the rope points as control points
  for (let index = 1; index < points.length - 1; index++) {
    const point = points[index]
    const next = points[index + 1]
    ctx.quadraticCurveTo(point.x + dx, point.y + dy, (point.x + next.x) / 2 + dx, (point.y + next.y) / 2 + dy)
  }
  const last = points.at(-1)!
  ctx.lineTo(last.x + dx, last.y + dy)
}

interface Step extends ScreenPoint {
  // Which way the line runs here, as a unit vector
  dx: number
  dy: number
}

// Points every spacing pixels along the rope, so ticks and waves sit evenly whatever the rope's segments do
function along(points: readonly ScreenPoint[], spacing: number): Step[] {
  const steps: Step[] = []
  let next = spacing / 2
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1]
    const b = points[index]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (!length)
      continue

    const dx = (b.x - a.x) / length
    const dy = (b.y - a.y) / length
    for (; next <= length; next += spacing) {
      steps.push({
        x: a.x + dx * next,
        y: a.y + dy * next,
        dx,
        dy,
      })
    }
    next -= length
  }

  return steps
}

const SLEEPER_GAP = 7
const SLEEPER_HALF = 2.6
const WAVE_LENGTH = 10
const WAVE_HEIGHT = 1.6

// A route in its mode. A flight, or a leg I haven't said anything about, is the plain string
function strokeRoute(ctx: CanvasRenderingContext2D, points: readonly ScreenPoint[], mode: Mode | undefined, paper: string | undefined) {
  switch (mode) {
    case 'train': {
      trace(ctx, points)
      ctx.stroke()

      // Sleepers across the line
      const width = ctx.lineWidth
      ctx.lineWidth = 1
      ctx.beginPath()
      for (const { x, y, dx, dy } of along(points, SLEEPER_GAP)) {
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
      trace(ctx, points)
      ctx.stroke()
      if (paper) {
        ctx.strokeStyle = paper
        ctx.lineWidth = 1.1
        trace(ctx, points)
        ctx.stroke()
        ctx.strokeStyle = ink
      }
      ctx.lineWidth = width
      break
    }

    case 'ship': {
      const wave = along(points, 2).map(({ x, y, dx, dy }, index) => {
        const lift = Math.sin(index * 2 / WAVE_LENGTH * Math.PI * 2) * WAVE_HEIGHT
        return { x: x + dy * lift, y: y - dx * lift }
      })
      trace(ctx, wave.length > 1
        ? wave
        : points)
      ctx.stroke()
      break
    }

    default:
      trace(ctx, points)
      ctx.stroke()
  }
}

export function drawThreads(ctx: CanvasRenderingContext2D, ropes: readonly DrawnThread[], palette: ThreadPalette, dpr: number) {
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  ctx.strokeStyle = palette.daytrip
  ctx.lineWidth = 1.2
  for (const { kind, rope, strength = 1 } of ropes) {
    if (kind === 'daytrip') {
      ctx.globalAlpha = 0.75 * strength
      trace(ctx, rope.points)
      ctx.stroke()
    }
  }

  // Home legs go under the trips themselves, dashed and thinner, so a trip reads before the way there
  const homeLegs = ropes.filter(({ kind }) => kind === 'home')
  if (homeLegs.length) {
    ctx.lineWidth = 1.4
    ctx.setLineDash([5, 5])
    for (const { rope, color, strength = 1 } of homeLegs) {
      ctx.strokeStyle = color ?? palette.route
      ctx.globalAlpha = 0.6 * strength
      trace(ctx, rope.points)
      ctx.stroke()
    }
    ctx.setLineDash([])
  }

  for (const { kind, rope, color, mode, strength = 1 } of ropes) {
    if (kind !== 'route')
      continue

    ctx.strokeStyle = palette.shadow
    ctx.globalAlpha = 0.2 * strength
    ctx.lineWidth = 2
    trace(ctx, rope.points, 1, 1)
    ctx.stroke()
    ctx.strokeStyle = color ?? palette.route
    ctx.globalAlpha = strength
    strokeRoute(ctx, rope.points, mode, palette.paper)
  }

  ctx.restore()
}
