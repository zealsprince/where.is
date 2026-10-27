import type { DayTripRoute, Pin } from './bounds.ts'
import type { Rope, ScreenPoint } from './rope.ts'
import { dayTripPath, groupByTrip } from './bounds.ts'

export type ThreadKind = 'route' | 'daytrip'

export interface Thread {
  kind: ThreadKind
  from: { lat: number, lng: number }
  to: { lat: number, lng: number }
}

export interface ThreadPalette {
  route: string
  shadow: string
  daytrip: string
}

// One thread per leg between consecutive stops of a trip, and each day trip as a loop out from its base and back
export function buildThreads(stops: readonly Pin[], dayTrips: readonly DayTripRoute[]): Thread[] {
  const threads: Thread[] = []
  const add = (kind: ThreadKind, path: readonly { lat: number, lng: number }[]) => {
    for (let index = 1; index < path.length; index++) {
      const from = path[index - 1]
      const to = path[index]
      if (from.lat !== to.lat || from.lng !== to.lng) {
        threads.push({
          kind,
          from: { lat: from.lat, lng: from.lng },
          to: { lat: to.lat, lng: to.lng },
        })
      }
    }
  }

  for (const group of groupByTrip(stops))
    add('route', group)

  const bases = new Map(stops.map(stop => [stop.id, stop]))
  for (const dayTrip of dayTrips)
    add('daytrip', dayTripPath(bases.get(dayTrip.stopId), dayTrip.pins).map(([lng, lat]) => ({ lat, lng })))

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

export function drawThreads(ctx: CanvasRenderingContext2D, ropes: readonly { kind: ThreadKind, rope: Rope }[], palette: ThreadPalette, dpr: number) {
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  ctx.strokeStyle = palette.daytrip
  ctx.globalAlpha = 0.75
  ctx.lineWidth = 1.2
  for (const { kind, rope } of ropes) {
    if (kind === 'daytrip') {
      trace(ctx, rope.points)
      ctx.stroke()
    }
  }

  for (const { kind, rope } of ropes) {
    if (kind !== 'route')
      continue
    ctx.strokeStyle = palette.shadow
    ctx.globalAlpha = 0.2
    ctx.lineWidth = 2
    trace(ctx, rope.points, 1, 1)
    ctx.stroke()
    ctx.strokeStyle = palette.route
    ctx.globalAlpha = 1
    trace(ctx, rope.points)
    ctx.stroke()
  }

  ctx.restore()
}
