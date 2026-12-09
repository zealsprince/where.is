import type { Mode } from '#lib/look.ts'
import type { TripLeg } from '#lib/map/threads.ts'
import type { Db } from './db/client.ts'
import type { Leg } from './db/schema.ts'
import type { Actor } from './policy.ts'
import type { Field } from './trips.ts'
import { and, asc, desc, eq, gt, inArray, isNull, lt, max } from 'drizzle-orm'
import { MODES } from '#lib/look.ts'
import { simplify } from '#lib/simplify.ts'
import { legs, stops, trips } from './db/schema.ts'
import { legsEditableBy } from './policy.ts'
import { choice, coordinate, date, editableTrip, optional, required, touch, tripStopId, ValidationError } from './trips.ts'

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
async function legValues(db: Pick<Db, 'select'>, tripId: number, input: LegInput) {
  const segment = choice(input.segment, SEGMENTS, 'errors.invalidSegment')
  if (!segment)
    throw new ValidationError('errors.invalidSegment')

  const stopId = segment === 'arrive'
    ? await tripStopId(db, tripId, input.stopId)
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

export async function addLeg(db: Db, actor: Actor, tripId: number, input: LegInput): Promise<Leg | undefined> {
  return db.transaction(async (tx) => {
    if (!await editableTrip(tx, actor, tripId))
      return undefined

    const values = await legValues(tx, tripId, input)
    const { last } = (await tx.select({
      last: max(legs.position),
    }).from(legs).where(stretch({ tripId, ...values })))[0] ?? {}
    const [leg] = await tx.insert(legs).values({ ...values, tripId, position: (last ?? 0) + 1 }).returning()
    await touch(tx, tripId)
    return leg
  })
}

export type LegEnds = Omit<LegInput, 'segment' | 'stopId'>

// Puts these legs in place of everything the stretch had. Each is checked first, so a bad one leaves the old legs be
export async function replaceStretch(db: Db, actor: Actor, tripId: number, segment: Segment, stopId: number | null, chain: readonly LegEnds[]): Promise<Leg[] | undefined> {
  const where = stretch({
    tripId,
    segment,
    stopId: segment === 'arrive'
      ? stopId
      : null,
  })

  return db.transaction(async (tx) => {
    if (!await editableTrip(tx, actor, tripId))
      return undefined

    const values: Awaited<ReturnType<typeof legValues>>[] = []
    for (const ends of chain)
      values.push(await legValues(tx, tripId, { ...ends, segment, stopId: stopId ?? undefined }))

    await tx.delete(legs).where(where)
    const added: Leg[] = []
    for (const [index, value] of values.entries()) {
      const [leg] = await tx.insert(legs).values({ ...value, tripId, position: index + 1 }).returning()
      added.push(leg)
    }

    await touch(tx, tripId)
    return added
  })
}

// Moving a leg to another stretch puts it at the end of that one
export async function updateLeg(db: Db, actor: Actor, id: number, input: LegInput): Promise<Leg | undefined> {
  const mine = and(eq(legs.id, id), legsEditableBy(actor))

  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(legs).where(mine)
    if (!current)
      return undefined

    const values = await legValues(tx, current.tripId, input)
    const moved = values.segment !== current.segment || values.stopId !== current.stopId
    const position = moved
      ? ((await tx.select({
          last: max(legs.position),
        }).from(legs).where(stretch({ tripId: current.tripId, ...values })))[0]?.last ?? 0) + 1
      : current.position
    const [leg] = await tx.update(legs).set({ ...values, position }).where(mine).returning()
    if (moved)
      await renumber(tx, current)
    await touch(tx, current.tripId)
    return leg
  })
}

async function renumber(tx: Pick<Db, 'select' | 'update'>, leg: Pick<Leg, 'tripId' | 'segment' | 'stopId'>) {
  const rest = await tx.select({ id: legs.id }).from(legs).where(stretch(leg)).orderBy(asc(legs.position))
  for (const [index, row] of rest.entries())
    await tx.update(legs).set({ position: index + 1 }).where(eq(legs.id, row.id))
}

export async function deleteLeg(db: Db, actor: Actor, id: number) {
  return db.transaction(async (tx) => {
    const [leg] = await tx.delete(legs).where(and(eq(legs.id, id), legsEditableBy(actor))).returning()
    if (!leg)
      return false
    await renumber(tx, leg)
    await touch(tx, leg.tripId)
    return true
  })
}

export async function moveLeg(db: Db, actor: Actor, id: number, direction: 'up' | 'down') {
  return db.transaction(async (tx) => {
    const [leg] = await tx.select().from(legs).where(and(eq(legs.id, id), legsEditableBy(actor)))
    if (!leg)
      return false
    const [neighbour] = await tx.select()
      .from(legs)
      .where(and(stretch(leg), direction === 'up'
        ? lt(legs.position, leg.position)
        : gt(legs.position, leg.position)))
      .orderBy(direction === 'up'
        ? desc(legs.position)
        : asc(legs.position))
      .limit(1)
    if (!neighbour)
      return false
    await tx.update(legs).set({ position: neighbour.position }).where(eq(legs.id, leg.id))
    await tx.update(legs).set({ position: leg.position }).where(eq(legs.id, neighbour.id))
    await touch(tx, leg.tripId)
    return true
  })
}

export async function legInTrip(db: Db, id: number, tripId: number) {
  return Boolean((await db.select({ id: legs.id }).from(legs).where(and(eq(legs.id, id), eq(legs.tripId, tripId))))[0])
}

export async function legsOf(db: Db, tripIds: readonly number[]): Promise<Leg[]> {
  if (!tripIds.length)
    return []
  return db.select().from(legs).where(inArray(legs.tripId, [...tripIds])).orderBy(asc(legs.tripId), asc(legs.segment), asc(legs.stopId), asc(legs.position))
}

// The way a leg was actually travelled: its own mode, else how I got into its stop, else the trip's. A leg out from home
// has nothing to fall back on, the same as on the map
export async function legMode(db: Db, leg: Pick<Leg, 'tripId' | 'segment' | 'stopId' | 'mode'>): Promise<Mode | null> {
  if (leg.mode)
    return leg.mode
  if (leg.segment === 'out')
    return null

  const [trip] = await db.select({ mode: trips.mode }).from(trips).where(eq(trips.id, leg.tripId))
  const stop = leg.stopId === null
    ? undefined
    : (await db.select({ arrivedBy: stops.arrivedBy }).from(stops).where(eq(stops.id, leg.stopId)))[0]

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
export async function setLegRoute(db: Db, actor: Actor, id: number, route: { via?: unknown, path: LngLat[] | null, recorded?: boolean, ascent?: number | null }): Promise<Leg | undefined> {
  const [row] = await db.update(legs)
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
    .where(and(eq(legs.id, id), legsEditableBy(actor)))
    .returning()
  return row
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
