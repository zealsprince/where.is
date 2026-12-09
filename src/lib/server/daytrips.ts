import type { SQL } from 'drizzle-orm'
import type { Db } from './db/client.ts'
import type { DayTrip, DayTripPin } from './db/schema.ts'
import type { Actor } from './policy.ts'
import type { Field } from './trips.ts'
import { and, asc, eq, max } from 'drizzle-orm'
import { MODES } from '#lib/look.ts'
import { dayTripLabels } from '#lib/map/labels.ts'
import { dayTripPins, dayTrips, stops, trips } from './db/schema.ts'
import { dayTripsEditableBy, pinsEditableBy, stopsEditableBy } from './policy.ts'
import { choice, coordinate, date, optional, required, touch, ValidationError } from './trips.ts'

export interface DayTripInput {
  title: Field
  date?: Field
  note?: Field
  mode?: Field
}

export interface PinInput {
  name: Field
  lat: Field | number
  lng: Field | number
  note?: Field
}

export type LabelledPin = DayTripPin & { label: string }

export type DayTripWithPins = DayTrip & { pins: LabelledPin[] }

type Direction = 'up' | 'down'

// A mode left out of an edit stays as it was, so a form or a call that doesn't know about it can't clear it
function dayTripValues(input: DayTripInput) {
  return {
    title: required(input.title, 'errors.titleRequired'),
    date: date(input.date),
    note: optional(input.note),
    ...input.mode === undefined
      ? {}
      : {
          mode: choice(input.mode, MODES, 'errors.invalidMode'),
        },
  }
}

function pinValues(input: PinInput) {
  const name = required(input.name, 'errors.nameRequired')
  const lat = coordinate(input.lat, 90)
  const lng = coordinate(input.lng, 180)
  if (lat === null && lng === null)
    throw new ValidationError('errors.pinNeedsCoordinates')
  if (lat === null || lng === null)
    throw new ValidationError('errors.invalidCoordinates')
  return {
    name,
    lat,
    lng,
    note: optional(input.note),
  }
}

// The base stop and its trip, for touching the trip and geocoding next to the base. Given an actor, only a day trip
// they may change
export async function dayTripBase(db: Pick<Db, 'select'>, dayTripId: number, actor?: Actor) {
  const [row] = await db.select({
    tripId: stops.tripId,
    stopId: stops.id,
    country: stops.country,
    lat: stops.lat,
    lng: stops.lng,
  })
    .from(dayTrips)
    .innerJoin(stops, eq(stops.id, dayTrips.stopId))
    .where(and(eq(dayTrips.id, dayTripId), actor && dayTripsEditableBy(actor)))
  return row
}

export async function pinTripId(db: Pick<Db, 'select'>, pinId: number, actor?: Actor) {
  return (await db.select({ tripId: stops.tripId })
    .from(dayTripPins)
    .innerJoin(dayTrips, eq(dayTrips.id, dayTripPins.dayTripId))
    .innerJoin(stops, eq(stops.id, dayTrips.stopId))
    .where(and(eq(dayTripPins.id, pinId), actor && pinsEditableBy(actor))))[0]
    ?.tripId
}

// The row and the sibling it trades places with, or null at either end
function neighbours(rows: { id: number, position: number }[], id: number, direction: Direction) {
  const index = rows.findIndex(row => row.id === id)
  const other = rows[direction === 'up'
    ? index - 1
    : index + 1]
  return index === -1 || !other
    ? null
    : [rows[index], other] as const
}

export async function addDayTrip(db: Db, actor: Actor, stopId: number, input: DayTripInput): Promise<DayTrip | undefined> {
  const values = dayTripValues(input)
  return db.transaction(async (tx) => {
    const [stop] = await tx.select({ tripId: stops.tripId }).from(stops).where(and(eq(stops.id, stopId), stopsEditableBy(actor)))
    if (!stop)
      return undefined
    const { last } = (await tx.select({
      last: max(dayTrips.position),
    }).from(dayTrips).where(eq(dayTrips.stopId, stopId)))[0] ?? {}
    const [dayTrip] = await tx.insert(dayTrips).values({ ...values, stopId, position: (last ?? 0) + 1 }).returning()
    await touch(tx, stop.tripId)
    return dayTrip
  })
}

export async function updateDayTrip(db: Db, actor: Actor, id: number, input: DayTripInput): Promise<DayTrip | undefined> {
  const values = dayTripValues(input)
  const [dayTrip] = await db.update(dayTrips).set(values).where(and(eq(dayTrips.id, id), dayTripsEditableBy(actor))).returning()
  const base = dayTrip && await dayTripBase(db, id)
  if (base)
    await touch(db, base.tripId)
  return dayTrip
}

export async function deleteDayTrip(db: Db, actor: Actor, id: number) {
  return db.transaction(async (tx) => {
    const base = await dayTripBase(tx, id, actor)
    if (!base)
      return false
    await tx.delete(dayTrips).where(eq(dayTrips.id, id))
    const rest = await tx.select({ id: dayTrips.id }).from(dayTrips).where(eq(dayTrips.stopId, base.stopId)).orderBy(asc(dayTrips.position))
    for (const [index, row] of rest.entries())
      await tx.update(dayTrips).set({ position: index + 1 }).where(eq(dayTrips.id, row.id))
    await touch(tx, base.tripId)
    return true
  })
}

export async function moveDayTrip(db: Db, actor: Actor, id: number, direction: Direction) {
  return db.transaction(async (tx) => {
    const base = await dayTripBase(tx, id, actor)
    if (!base)
      return false
    const siblings = await tx.select({ id: dayTrips.id, position: dayTrips.position })
      .from(dayTrips)
      .where(eq(dayTrips.stopId, base.stopId))
      .orderBy(asc(dayTrips.position))
    const pair = neighbours(siblings, id, direction)
    if (!pair)
      return false
    const [row, other] = pair
    await tx.update(dayTrips).set({ position: other.position }).where(eq(dayTrips.id, row.id))
    await tx.update(dayTrips).set({ position: row.position }).where(eq(dayTrips.id, other.id))
    await touch(tx, base.tripId)
    return true
  })
}

export async function addDayTripPin(db: Db, actor: Actor, dayTripId: number, input: PinInput): Promise<DayTripPin | undefined> {
  const values = pinValues(input)
  return db.transaction(async (tx) => {
    const base = await dayTripBase(tx, dayTripId, actor)
    if (!base)
      return undefined
    const { last } = (await tx.select({
      last: max(dayTripPins.position),
    }).from(dayTripPins).where(eq(dayTripPins.dayTripId, dayTripId)))[0] ?? {}
    const [pin] = await tx.insert(dayTripPins).values({ ...values, dayTripId, position: (last ?? 0) + 1 }).returning()
    await touch(tx, base.tripId)
    return pin
  })
}

export async function updateDayTripPin(db: Db, actor: Actor, id: number, input: PinInput): Promise<DayTripPin | undefined> {
  const values = pinValues(input)
  const [pin] = await db.update(dayTripPins).set(values).where(and(eq(dayTripPins.id, id), pinsEditableBy(actor))).returning()
  const tripId = pin && await pinTripId(db, id)
  if (tripId)
    await touch(db, tripId)
  return pin
}

export async function deleteDayTripPin(db: Db, actor: Actor, id: number) {
  return db.transaction(async (tx) => {
    const tripId = await pinTripId(tx, id, actor)
    const [pin] = await tx.delete(dayTripPins).where(and(eq(dayTripPins.id, id), pinsEditableBy(actor))).returning()
    if (!pin || !tripId)
      return false
    const rest = await tx.select({ id: dayTripPins.id }).from(dayTripPins).where(eq(dayTripPins.dayTripId, pin.dayTripId)).orderBy(asc(dayTripPins.position))
    for (const [index, row] of rest.entries())
      await tx.update(dayTripPins).set({ position: index + 1 }).where(eq(dayTripPins.id, row.id))
    await touch(tx, tripId)
    return true
  })
}

export async function moveDayTripPin(db: Db, actor: Actor, id: number, direction: Direction) {
  return db.transaction(async (tx) => {
    const [pin] = await tx.select({ dayTripId: dayTripPins.dayTripId }).from(dayTripPins).where(and(eq(dayTripPins.id, id), pinsEditableBy(actor)))
    const tripId = await pinTripId(tx, id, actor)
    if (!pin || !tripId)
      return false
    const siblings = await tx.select({ id: dayTripPins.id, position: dayTripPins.position })
      .from(dayTripPins)
      .where(eq(dayTripPins.dayTripId, pin.dayTripId))
      .orderBy(asc(dayTripPins.position))
    const pair = neighbours(siblings, id, direction)
    if (!pair)
      return false
    const [row, other] = pair
    await tx.update(dayTripPins).set({ position: other.position }).where(eq(dayTripPins.id, row.id))
    await tx.update(dayTripPins).set({ position: row.position }).where(eq(dayTripPins.id, other.id))
    await touch(tx, tripId)
    return true
  })
}

// What routing a day trip needs: how it went, where it set out from, and its pins in order
export async function dayTripCourse(db: Pick<Db, 'select'>, dayTripId: number, actor?: Actor) {
  const [dayTrip] = await db.select({ mode: dayTrips.mode }).from(dayTrips).where(eq(dayTrips.id, dayTripId))
  const base = await dayTripBase(db, dayTripId, actor)
  if (!dayTrip || !base)
    return undefined

  const pins = await db.select({ lat: dayTripPins.lat, lng: dayTripPins.lng })
    .from(dayTripPins)
    .where(eq(dayTripPins.dayTripId, dayTripId))
    .orderBy(asc(dayTripPins.position))
  return { mode: dayTrip.mode, base, pins }
}

export async function setDayTripPath(db: Db, actor: Actor, id: number, path: [number, number][] | null) {
  const [row] = await db.update(dayTrips)
    .set({ path })
    .where(and(eq(dayTrips.id, id), dayTripsEditableBy(actor)))
    .returning()
  return row
}

export async function dayTripIdsAt(db: Pick<Db, 'select'>, stopId: number) {
  return (await db.select({ id: dayTrips.id }).from(dayTrips).where(eq(dayTrips.stopId, stopId))).map(row => row.id)
}

export async function dayTripOfPin(db: Pick<Db, 'select'>, pinId: number) {
  return (await db.select({ dayTripId: dayTripPins.dayTripId }).from(dayTripPins).where(eq(dayTripPins.id, pinId)))[0]?.dayTripId
}

// Day trips of every stop matching the condition, keyed by stop id, in two queries however many stops there are
export async function dayTripsWhere(db: Db, where: SQL | undefined): Promise<Record<number, DayTripWithPins[]>> {
  const rows = await db.select({ dayTrip: dayTrips, stopPosition: stops.position })
    .from(dayTrips)
    .innerJoin(stops, eq(stops.id, dayTrips.stopId))
    .innerJoin(trips, eq(trips.id, stops.tripId))
    .where(where)
    .orderBy(asc(dayTrips.stopId), asc(dayTrips.position))
  if (!rows.length)
    return {}

  const pins = await db.select({ pin: dayTripPins })
    .from(dayTripPins)
    .innerJoin(dayTrips, eq(dayTrips.id, dayTripPins.dayTripId))
    .innerJoin(stops, eq(stops.id, dayTrips.stopId))
    .innerJoin(trips, eq(trips.id, stops.tripId))
    .where(where)
    .orderBy(asc(dayTripPins.dayTripId), asc(dayTripPins.position))
  const pinsByDayTrip = Map.groupBy(pins.map(row => row.pin), pin => pin.dayTripId)

  const byStop = Map.groupBy(rows, row => row.dayTrip.stopId)
  return Object.fromEntries([...byStop].map(([stopId, group]) => {
    const withPins = group.map(({ dayTrip }) => ({ ...dayTrip, pins: pinsByDayTrip.get(dayTrip.id) ?? [] }))
    const labels = dayTripLabels(group[0].stopPosition, withPins)
    return [
      stopId,
      withPins.map((dayTrip, index) => ({
        ...dayTrip,
        pins: dayTrip.pins.map((pin, at) => ({ ...pin, label: labels[index][at] })),
      })),
    ]
  }))
}

export async function dayTripsForTrip(db: Db, tripId: number) {
  return dayTripsWhere(db, eq(stops.tripId, tripId))
}

// Narrows a write to day trips of one trip, for the admin's ownership checks
export async function dayTripInTrip(db: Db, dayTripId: number, tripId: number) {
  return (await dayTripBase(db, dayTripId))?.tripId === tripId
}

export async function pinInTrip(db: Db, pinId: number, tripId: number) {
  return await pinTripId(db, pinId) === tripId
}

export async function stopInTrip(db: Db, stopId: number, tripId: number) {
  return Boolean((await db.select({ id: stops.id }).from(stops).where(and(eq(stops.id, stopId), eq(stops.tripId, tripId))))[0])
}
