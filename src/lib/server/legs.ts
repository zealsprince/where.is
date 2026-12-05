import type { Mode } from '#lib/look.ts'
import type { TripLeg } from '#lib/map/threads.ts'
import type { Db } from './db/client.ts'
import type { Leg } from './db/schema.ts'
import type { Field } from './trips.ts'
import { and, asc, desc, eq, gt, inArray, isNull, lt, max } from 'drizzle-orm'
import { MODES } from '#lib/look.ts'
import { simplify } from '#lib/simplify.ts'
import { legs, stops, trips } from './db/schema.ts'
import { choice, coordinate, date, optional, required, touch, tripStopId, ValidationError } from './trips.ts'

export const SEGMENTS = ['out', 'arrive', 'back'] as const

export type LngLat = [number, number]

// The routing service takes 50 waypoints a request, and the two ends are two of them
export const MAX_VIA = 48

// A recorded track comes simplified from the page. This is room for a long day, not the raw GPS points
export const MAX_TRACK = 2000

export type Segment = typeof SEGMENTS[number]

export interface LegInput {
  segment: Field
  stopId?: Field | number
  fromName: Field
  fromLat: Field | number
  fromLng: Field | number
  toName: Field
  toLat: Field | number
  toLng: Field | number
  mode?: Field
  date?: Field
  label?: Field
}

// A leg has to be drawable, so both ends need coordinates. An arrive leg names a stop of this trip, out and back none
function legValues(db: Db, tripId: number, input: LegInput) {
  const segment = choice(input.segment, SEGMENTS, 'errors.invalidSegment')
  if (!segment)
    throw new ValidationError('errors.invalidSegment')

  const stopId = segment === 'arrive'
    ? tripStopId(db, tripId, input.stopId)
    : null
  if (segment === 'arrive' && stopId === null)
    throw new ValidationError('errors.invalidStop')

  const ends = [
    coordinate(input.fromLat, 90),
    coordinate(input.fromLng, 180),
    coordinate(input.toLat, 90),
    coordinate(input.toLng, 180),
  ]
  if (ends.includes(null))
    throw new ValidationError('errors.invalidCoordinates')
  const [fromLat, fromLng, toLat, toLng] = ends as number[]

  return {
    segment,
    stopId,
    fromName: required(input.fromName, 'errors.nameRequired'),
    fromLat,
    fromLng,
    toName: required(input.toName, 'errors.nameRequired'),
    toLat,
    toLng,
    mode: choice(input.mode, MODES, 'errors.invalidMode'),
    date: date(input.date),
    label: optional(input.label),
  }
}

// The legs of one stretch of travel, the ones a leg is ordered among
function stretch(leg: Pick<Leg, 'tripId' | 'segment' | 'stopId'>) {
  return and(
    eq(legs.tripId, leg.tripId),
    eq(legs.segment, leg.segment),
    leg.stopId === null
      ? isNull(legs.stopId)
      : eq(legs.stopId, leg.stopId),
  )
}

export function addLeg(db: Db, tripId: number, input: LegInput): Leg {
  const values = legValues(db, tripId, input)
  return db.transaction((tx) => {
    const { last } = tx.select({
      last: max(legs.position),
    }).from(legs).where(stretch({ tripId, ...values })).get() ?? {}
    const leg = tx.insert(legs).values({ ...values, tripId, position: (last ?? 0) + 1 }).returning().get()
    touch(tx, tripId)
    return leg
  })
}

export type LegEnds = Omit<LegInput, 'segment' | 'stopId'>

// Puts these legs in place of everything the stretch had. Each is checked first, so a bad one leaves the old legs be
export function replaceStretch(db: Db, tripId: number, segment: Segment, stopId: number | null, chain: readonly LegEnds[]): Leg[] {
  const values = chain.map(ends => legValues(db, tripId, { ...ends, segment, stopId: stopId ?? undefined }))
  const where = stretch({
    tripId,
    segment,
    stopId: segment === 'arrive'
      ? stopId
      : null,
  })

  return db.transaction((tx) => {
    tx.delete(legs).where(where).run()
    const added = values.map((value, index) => tx.insert(legs).values({ ...value, tripId, position: index + 1 }).returning().get())
    touch(tx, tripId)
    return added
  })
}

// Moving a leg to another stretch puts it at the end of that one
export function updateLeg(db: Db, id: number, input: LegInput): Leg | undefined {
  const current = db.select().from(legs).where(eq(legs.id, id)).get()
  if (!current)
    return undefined

  const values = legValues(db, current.tripId, input)
  return db.transaction((tx) => {
    const moved = values.segment !== current.segment || values.stopId !== current.stopId
    const position = moved
      ? (tx.select({
          last: max(legs.position),
        }).from(legs).where(stretch({ tripId: current.tripId, ...values })).get()?.last ?? 0) + 1
      : current.position
    const leg = tx.update(legs).set({ ...values, position }).where(eq(legs.id, id)).returning().get()
    if (moved)
      renumber(tx, current)
    touch(tx, current.tripId)
    return leg
  })
}

function renumber(tx: Pick<Db, 'select' | 'update'>, leg: Pick<Leg, 'tripId' | 'segment' | 'stopId'>) {
  const rest = tx.select({ id: legs.id }).from(legs).where(stretch(leg)).orderBy(asc(legs.position)).all()
  rest.forEach((row, index) => {
    tx.update(legs).set({ position: index + 1 }).where(eq(legs.id, row.id)).run()
  })
}

export function deleteLeg(db: Db, id: number) {
  return db.transaction((tx) => {
    const leg = tx.delete(legs).where(eq(legs.id, id)).returning().get()
    if (!leg)
      return false
    renumber(tx, leg)
    touch(tx, leg.tripId)
    return true
  })
}

export function moveLeg(db: Db, id: number, direction: 'up' | 'down') {
  return db.transaction((tx) => {
    const leg = tx.select().from(legs).where(eq(legs.id, id)).get()
    if (!leg)
      return false
    const neighbour = tx.select()
      .from(legs)
      .where(and(stretch(leg), direction === 'up'
        ? lt(legs.position, leg.position)
        : gt(legs.position, leg.position)))
      .orderBy(direction === 'up'
        ? desc(legs.position)
        : asc(legs.position))
      .limit(1)
      .get()
    if (!neighbour)
      return false
    tx.update(legs).set({ position: neighbour.position }).where(eq(legs.id, leg.id)).run()
    tx.update(legs).set({ position: leg.position }).where(eq(legs.id, neighbour.id)).run()
    touch(tx, leg.tripId)
    return true
  })
}

export function legInTrip(db: Db, id: number, tripId: number) {
  return Boolean(db.select({ id: legs.id }).from(legs).where(and(eq(legs.id, id), eq(legs.tripId, tripId))).get())
}

export function legsOf(db: Db, tripIds: readonly number[]): Leg[] {
  if (!tripIds.length)
    return []
  return db.select().from(legs).where(inArray(legs.tripId, [...tripIds])).orderBy(asc(legs.tripId), asc(legs.segment), asc(legs.stopId), asc(legs.position)).all()
}

// The way a leg was actually travelled: its own mode, else how I got into its stop, else the trip's. A leg out from home
// has nothing to fall back on, the same as on the map
export function legMode(db: Db, leg: Pick<Leg, 'tripId' | 'segment' | 'stopId' | 'mode'>): Mode | null {
  if (leg.mode)
    return leg.mode
  if (leg.segment === 'out')
    return null

  const trip = db.select({ mode: trips.mode }).from(trips).where(eq(trips.id, leg.tripId)).get()
  const stop = leg.stopId === null
    ? undefined
    : db.select({ arrivedBy: stops.arrivedBy }).from(stops).where(eq(stops.id, leg.stopId)).get()

  return stop?.arrivedBy ?? trip?.mode ?? null
}

// A dragged point is only kept if it's a real place
export function lngLats(points: unknown, most = MAX_VIA): LngLat[] | null {
  if (points === null || points === undefined)
    return null
  if (!Array.isArray(points) || points.length > most)
    throw new ValidationError('errors.invalidCoordinates')

  return points.map((point) => {
    const lng = Array.isArray(point)
      ? coordinate(point[0], 180)
      : null
    const lat = Array.isArray(point)
      ? coordinate(point[1], 90)
      : null
    if (lng === null || lat === null)
      throw new ValidationError('errors.invalidCoordinates')
    return [lng, lat] as LngLat
  })
}

// A track I recorded, as a line short enough to store, or null when there isn't one
export function trackLine(points: unknown): LngLat[] | null {
  const line = lngLats(points, MAX_TRACK)
  if (line && line.length < 2)
    throw new ValidationError('errors.invalidCoordinates')

  return line && simplify(line)
}

// Where a leg's route runs. via is left as it was when it isn't given. A path is the routing service's unless it says
// it's a track I recorded
export function setLegRoute(db: Db, id: number, route: { via?: unknown, path: LngLat[] | null, recorded?: boolean, ascent?: number | null }): Leg | undefined {
  return db.update(legs)
    .set({
      ...route.via === undefined
        ? {}
        : {
            via: lngLats(route.via),
          },
      path: route.path,
      recorded: route.recorded ?? false,
      ascent: route.ascent ?? null,
    })
    .where(eq(legs.id, id))
    .returning()
    .get()
}

// A leg as the map draws it
export function drawableLeg(leg: Leg): TripLeg {
  return {
    tripId: leg.tripId,
    segment: leg.segment,
    stopId: leg.stopId,
    from: { lat: leg.fromLat, lng: leg.fromLng },
    to: { lat: leg.toLat, lng: leg.toLng },
    mode: leg.mode ?? undefined,
    ...leg.path
      ? {
          path: leg.path.map(([lng, lat]) => ({ lat, lng })),
        }
      : {},
  }
}
