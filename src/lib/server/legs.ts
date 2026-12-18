import type { Mode } from '#lib/look.ts'
import type { TripLeg } from '#lib/map/threads.ts'
import type { Db } from './db/client.ts'
import type { Leg } from './db/schema.ts'
import type { Actor } from './policy.ts'
import type { Field } from './trips.ts'
import { and, asc, desc, eq, gt, inArray, isNull, lt, notInArray } from 'drizzle-orm'
import { MODES } from '#lib/look.ts'
import { simplify } from '#lib/simplify.ts'
import { dayTrips, legs, stops, trips } from './db/schema.ts'
import { legsEditableBy, legsHiddenIn } from './policy.ts'
import { choice, coordinate, date, editableTrip, optional, required, touch, tripStopId, ValidationError } from './trips.ts'

export const SEGMENTS = ['out', 'arrive', 'back', 'day'] as const

export type LngLat = [number, number]

// The routing service takes 50 waypoints a request, and the two ends are two of them
export const MAX_VIA = 48

// A recorded track comes simplified from the page. This is room for a long day, not the raw GPS points
export const MAX_TRACK = 2000

export type Segment = typeof SEGMENTS[number]

export interface LegInput {
  segment: Field
  stopId?: Field | number
  dayTripId?: Field | number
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

// The day trip a value names, if it sets out from a stop of this trip
export async function tripDayTripId(db: Pick<Db, 'select'>, tripId: number, value: Field | number | undefined) {
  const raw = typeof value === 'number'
    ? value
    : optional(value)
  if (raw === null || !Number.isInteger(Number(raw)))
    return null

  const [found] = await db.select({ id: dayTrips.id })
    .from(dayTrips)
    .innerJoin(stops, eq(stops.id, dayTrips.stopId))
    .where(and(eq(dayTrips.id, Number(raw)), eq(stops.tripId, tripId)))
  return found?.id ?? null
}

// A leg has to be drawable, so both ends need coordinates. An arrive leg names a stop of this trip, a day leg a day
// trip of it, out and back neither
async function legValues(db: Pick<Db, 'select'>, tripId: number, input: LegInput) {
  const segment = choice(input.segment, SEGMENTS, 'errors.invalidSegment')
  if (!segment)
    throw new ValidationError('errors.invalidSegment')

  const stopId = segment === 'arrive'
    ? await tripStopId(db, tripId, input.stopId)
    : null
  if (segment === 'arrive' && stopId === null)
    throw new ValidationError('errors.invalidStop')

  const dayTripId = segment === 'day'
    ? await tripDayTripId(db, tripId, input.dayTripId)
    : null
  if (segment === 'day' && dayTripId === null)
    throw new ValidationError('errors.invalidDayTrip')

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
    dayTripId,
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

type StretchOf = Pick<Leg, 'tripId' | 'segment' | 'stopId' | 'dayTripId'>

// The legs of one stretch of travel, the ones a leg is ordered among
function stretch(leg: StretchOf) {
  return and(
    eq(legs.tripId, leg.tripId),
    eq(legs.segment, leg.segment),
    leg.stopId === null
      ? isNull(legs.stopId)
      : eq(legs.stopId, leg.stopId),
    leg.dayTripId === null
      ? isNull(legs.dayTripId)
      : eq(legs.dayTripId, leg.dayTripId),
  )
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

// A leg this actor may change: one on a trip they add to, and never one hidden from them because it touches a home
// they may not see. One that's hidden reads the same as one in someone else's trip
export async function touchableLeg(db: Pick<Db, 'select'>, actor: Actor, id: number): Promise<Leg | undefined> {
  const [leg] = await db.select().from(legs).where(and(eq(legs.id, id), legsEditableBy(actor)))
  if (!leg || (await legsHiddenIn(db, actor, leg.tripId)).has(leg.id))
    return undefined

  return leg
}

// Where count new legs go in a stretch, after the visible legs that stay. Legs hidden from the actor keep their
// positions: a position only sorts, so it never has to run 1, 2, 3. The visible legs and the new ones go as one block
// after the hidden legs leading the stretch, or up to the hidden legs ending it when none lead, stepping around any
// hidden leg in between. For whoever sees every leg that's the numbering it always was. Only a block that won't fit
// between hidden legs at both ends numbers the whole stretch again, and then a hidden leg's position is the one thing
// about it that changes
function layRun(tx: Tx, rows: readonly Pick<Leg, 'id' | 'position'>[], hidden: ReadonlySet<number>, leaving: ReadonlySet<number>, segment: Segment, count: number) {
  const shown = rows.filter(row => !hidden.has(row.id))
  const staying = shown.filter(row => !leaving.has(row.id))
  const first = shown[0]?.position
  const last = shown.at(-1)?.position

  // With nothing visible yet, hidden legs lead the way out and end the way back
  const hiddenRows = rows.filter(row => hidden.has(row.id))
  const head = hiddenRows.filter(row => first === undefined
    ? segment !== 'back'
    : row.position < first)
  const tail = hiddenRows.filter(row => last === undefined
    ? segment === 'back'
    : row.position > last)
  const taken = new Set(hiddenRows.filter(row => !head.includes(row) && !tail.includes(row)).map(row => row.position))

  const slots: number[] = []
  const size = staying.length + count
  if (head.length || !tail.length) {
    for (let at = (head.at(-1)?.position ?? 0) + 1; slots.length < size; at++) {
      if (!taken.has(at))
        slots.push(at)
    }
  }
  else {
    for (let at = tail[0].position - 1; slots.length < size; at--) {
      if (!taken.has(at))
        slots.unshift(at)
    }
  }

  const room = !slots.length || !tail.length || slots.at(-1)! < tail[0].position

  return {
    positions: slots.slice(staying.length),
    // Called with the new legs' ids once they're in
    settle: async (added: readonly number[]) => {
      if (room) {
        for (const [index, row] of staying.entries()) {
          if (row.position !== slots[index])
            await tx.update(legs).set({ position: slots[index] }).where(eq(legs.id, row.id))
        }
        return
      }

      const between = rows.filter(row => !leaving.has(row.id) && !head.includes(row) && !tail.includes(row))
      const order = [
        ...head,
        ...between,
        ...added.map(id => ({ id })),
        ...tail,
      ]
      for (const [index, row] of order.entries())
        await tx.update(legs).set({ position: index + 1 }).where(eq(legs.id, row.id))
    },
  }
}

async function stretchRows(tx: Pick<Db, 'select'>, leg: StretchOf) {
  return tx.select({ id: legs.id, position: legs.position }).from(legs).where(stretch(leg)).orderBy(asc(legs.position))
}

export async function addLeg(db: Db, actor: Actor, tripId: number, input: LegInput): Promise<Leg | undefined> {
  return db.transaction(async (tx) => {
    if (!await editableTrip(tx, actor, tripId))
      return undefined

    const values = await legValues(tx, tripId, input)
    const hidden = await legsHiddenIn(tx, actor, tripId)
    const { positions, settle } = layRun(tx, await stretchRows(tx, { tripId, ...values }), hidden, new Set(), values.segment, 1)

    const [leg] = await tx.insert(legs).values({ ...values, tripId, position: positions[0] }).returning()
    await settle([leg.id])
    await touch(tx, tripId)
    return (await settled(tx, [leg]))[0]
  })
}

export type LegEnds = Omit<LegInput, 'segment' | 'stopId' | 'dayTripId'>

// Puts these legs in place of everything the stretch had. Each is checked first, so a bad one leaves the old legs be.
// Legs hidden from the actor aren't theirs to replace: they stay, and the new ones go in around them. scope is the stop
// an arrive stretch leads into, or the day trip a day stretch is the steps of
export async function replaceStretch(db: Db, actor: Actor, tripId: number, segment: Segment, scope: number | null, chain: readonly LegEnds[]): Promise<Leg[] | undefined> {
  const stopId = segment === 'arrive'
    ? scope
    : null
  const dayTripId = segment === 'day'
    ? scope
    : null
  const where = stretch({ tripId, segment, stopId, dayTripId })

  return db.transaction(async (tx) => {
    if (!await editableTrip(tx, actor, tripId))
      return undefined

    // Asked even for an empty chain, which would otherwise clear the steps of a day trip named from another trip
    if (segment === 'day' && await tripDayTripId(tx, tripId, dayTripId ?? undefined) === null)
      throw new ValidationError('errors.invalidDayTrip')

    const values: Awaited<ReturnType<typeof legValues>>[] = []
    for (const ends of chain) {
      values.push(await legValues(tx, tripId, {
        ...ends,
        segment,
        stopId: stopId ?? undefined,
        dayTripId: dayTripId ?? undefined,
      }))
    }

    const hidden = await legsHiddenIn(tx, actor, tripId)
    const rows = await tx.select({ id: legs.id, position: legs.position }).from(legs).where(where).orderBy(asc(legs.position))
    const leaving = new Set(rows.filter(row => !hidden.has(row.id)).map(row => row.id))
    const { positions, settle } = layRun(tx, rows, hidden, leaving, segment, values.length)

    if (leaving.size)
      await tx.delete(legs).where(and(where, inArray(legs.id, [...leaving])))

    const added: Leg[] = []
    for (const [index, value] of values.entries()) {
      const [leg] = await tx.insert(legs).values({ ...value, tripId, position: positions[index] }).returning()
      added.push(leg)
    }

    await settle(added.map(leg => leg.id))
    await touch(tx, tripId)
    return settled(tx, added)
  })
}

// The legs as they are after settle, which may have numbered them again
async function settled(tx: Pick<Db, 'select'>, added: readonly Leg[]) {
  if (!added.length)
    return []

  const rows = new Map((await tx.select().from(legs).where(inArray(legs.id, added.map(leg => leg.id)))).map(leg => [leg.id, leg]))
  return added.map(leg => rows.get(leg.id) ?? leg)
}

// Moving a leg to another stretch puts it at the end of that one, or in front of the legs hidden at its end
export async function updateLeg(db: Db, actor: Actor, id: number, input: LegInput): Promise<Leg | undefined> {
  return db.transaction(async (tx) => {
    const current = await touchableLeg(tx, actor, id)
    if (!current)
      return undefined

    const values = await legValues(tx, current.tripId, input)
    const hidden = await legsHiddenIn(tx, actor, current.tripId)
    const moved = values.segment !== current.segment || values.stopId !== current.stopId || values.dayTripId !== current.dayTripId
    const into = moved
      ? layRun(tx, await stretchRows(tx, { tripId: current.tripId, ...values }), hidden, new Set(), values.segment, 1)
      : undefined

    const [leg] = await tx.update(legs)
      .set({ ...values, position: into?.positions[0] ?? current.position })
      .where(eq(legs.id, id))
      .returning()
    if (into) {
      await into.settle([leg.id])
      await renumber(tx, current, hidden)
    }

    await touch(tx, current.tripId)
    return (await settled(tx, [leg]))[0]
  })
}

// Closes the gap a leg left. A stretch with legs hidden from the actor keeps its gap, since numbering it again would
// move them, and the order is all a position is for
async function renumber(tx: Pick<Db, 'select' | 'update'>, leg: StretchOf, hidden: ReadonlySet<number>) {
  const rest = await stretchRows(tx, leg)
  if (rest.some(row => hidden.has(row.id)))
    return

  for (const [index, row] of rest.entries())
    await tx.update(legs).set({ position: index + 1 }).where(eq(legs.id, row.id))
}

export async function deleteLeg(db: Db, actor: Actor, id: number) {
  return db.transaction(async (tx) => {
    const leg = await touchableLeg(tx, actor, id)
    if (!leg)
      return false

    const hidden = await legsHiddenIn(tx, actor, leg.tripId)
    await tx.delete(legs).where(eq(legs.id, leg.id))
    await renumber(tx, leg, hidden)
    await touch(tx, leg.tripId)
    return true
  })
}

// Swaps a leg with the next one the actor can see, so a leg hidden from them never moves
export async function moveLeg(db: Db, actor: Actor, id: number, direction: 'up' | 'down') {
  return db.transaction(async (tx) => {
    const leg = await touchableLeg(tx, actor, id)
    if (!leg)
      return false

    const hidden = [
      ...await legsHiddenIn(tx, actor, leg.tripId),
    ]
    const [neighbour] = await tx.select()
      .from(legs)
      .where(and(
        stretch(leg),
        direction === 'up'
          ? lt(legs.position, leg.position)
          : gt(legs.position, leg.position),
        hidden.length
          ? notInArray(legs.id, hidden)
          : undefined,
      ))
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

// A leg of this trip the actor may change
export async function legInTrip(db: Db, actor: Actor, id: number, tripId: number) {
  return (await touchableLeg(db, actor, id))?.tripId === tripId
}

export async function legsOf(db: Db, tripIds: readonly number[]): Promise<Leg[]> {
  if (!tripIds.length)
    return []
  return db.select().from(legs).where(inArray(legs.tripId, [...tripIds])).orderBy(asc(legs.tripId), asc(legs.segment), asc(legs.stopId), asc(legs.dayTripId), asc(legs.position))
}

// The way a leg was actually travelled: its own mode, else how I got into its stop or how its day trip went, else the
// trip's. A leg out from home has nothing to fall back on, the same as on the map
export async function legMode(db: Db, leg: Pick<Leg, 'tripId' | 'segment' | 'stopId' | 'dayTripId' | 'mode'>): Promise<Mode | null> {
  if (leg.mode)
    return leg.mode
  if (leg.segment === 'out')
    return null

  const [dayTrip] = leg.dayTripId === null
    ? []
    : await db.select({ mode: dayTrips.mode }).from(dayTrips).where(eq(dayTrips.id, leg.dayTripId))
  if (dayTrip?.mode)
    return dayTrip.mode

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
  return db.transaction(async (tx) => {
    if (!await touchableLeg(tx, actor, id))
      return undefined

    const [row] = await tx.update(legs)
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
    return row
  })
}

// A leg as the map draws it
export function drawableLeg(leg: Leg): TripLeg {
  return {
    tripId: leg.tripId,
    segment: leg.segment,
    stopId: leg.stopId,
    ...leg.dayTripId === null
      ? {}
      : { dayTripId: leg.dayTripId },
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
