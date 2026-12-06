import type { SQL } from 'drizzle-orm'
import type { Db } from './db/client.ts'
import type { DayTrip, DayTripPin } from './db/schema.ts'
import type { Field } from './trips.ts'
import { and, asc, eq, max } from 'drizzle-orm'
import { MODES } from '#lib/look.ts'
import { dayTripLabels } from '#lib/map/labels.ts'
import { dayTripPins, dayTrips, stops, trips } from './db/schema.ts'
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

// The base stop and its trip, for ownership checks, touching the trip and geocoding next to the base
export function dayTripBase(db: Pick<Db, 'select'>, dayTripId: number) {
  return db.select({
    tripId: stops.tripId,
    stopId: stops.id,
    country: stops.country,
    lat: stops.lat,
    lng: stops.lng,
  })
    .from(dayTrips)
    .innerJoin(stops, eq(stops.id, dayTrips.stopId))
    .where(eq(dayTrips.id, dayTripId))
    .get()
}

export function pinTripId(db: Pick<Db, 'select'>, pinId: number) {
  return db.select({ tripId: stops.tripId })
    .from(dayTripPins)
    .innerJoin(dayTrips, eq(dayTrips.id, dayTripPins.dayTripId))
    .innerJoin(stops, eq(stops.id, dayTrips.stopId))
    .where(eq(dayTripPins.id, pinId))
    .get()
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

export function addDayTrip(db: Db, stopId: number, input: DayTripInput): DayTrip | undefined {
  const values = dayTripValues(input)
  return db.transaction((tx) => {
    const stop = tx.select({ tripId: stops.tripId }).from(stops).where(eq(stops.id, stopId)).get()
    if (!stop)
      return undefined
    const { last } = tx.select({
      last: max(dayTrips.position),
    }).from(dayTrips).where(eq(dayTrips.stopId, stopId)).get() ?? {}
    const dayTrip = tx.insert(dayTrips).values({ ...values, stopId, position: (last ?? 0) + 1 }).returning().get()
    touch(tx, stop.tripId)
    return dayTrip
  })
}

export function updateDayTrip(db: Db, id: number, input: DayTripInput): DayTrip | undefined {
  const values = dayTripValues(input)
  const dayTrip = db.update(dayTrips).set(values).where(eq(dayTrips.id, id)).returning().get()
  const base = dayTrip && dayTripBase(db, id)
  if (base)
    touch(db, base.tripId)
  return dayTrip
}

export function deleteDayTrip(db: Db, id: number) {
  return db.transaction((tx) => {
    const base = dayTripBase(tx, id)
    if (!base)
      return false
    tx.delete(dayTrips).where(eq(dayTrips.id, id)).run()
    const rest = tx.select({ id: dayTrips.id }).from(dayTrips).where(eq(dayTrips.stopId, base.stopId)).orderBy(asc(dayTrips.position)).all()
    rest.forEach((row, index) => {
      tx.update(dayTrips).set({ position: index + 1 }).where(eq(dayTrips.id, row.id)).run()
    })
    touch(tx, base.tripId)
    return true
  })
}

export function moveDayTrip(db: Db, id: number, direction: Direction) {
  return db.transaction((tx) => {
    const base = dayTripBase(tx, id)
    if (!base)
      return false
    const siblings = tx.select({ id: dayTrips.id, position: dayTrips.position })
      .from(dayTrips)
      .where(eq(dayTrips.stopId, base.stopId))
      .orderBy(asc(dayTrips.position))
      .all()
    const pair = neighbours(siblings, id, direction)
    if (!pair)
      return false
    const [row, other] = pair
    tx.update(dayTrips).set({ position: other.position }).where(eq(dayTrips.id, row.id)).run()
    tx.update(dayTrips).set({ position: row.position }).where(eq(dayTrips.id, other.id)).run()
    touch(tx, base.tripId)
    return true
  })
}

export function addDayTripPin(db: Db, dayTripId: number, input: PinInput): DayTripPin | undefined {
  const values = pinValues(input)
  return db.transaction((tx) => {
    const base = dayTripBase(tx, dayTripId)
    if (!base)
      return undefined
    const { last } = tx.select({
      last: max(dayTripPins.position),
    }).from(dayTripPins).where(eq(dayTripPins.dayTripId, dayTripId)).get() ?? {}
    const pin = tx.insert(dayTripPins).values({ ...values, dayTripId, position: (last ?? 0) + 1 }).returning().get()
    touch(tx, base.tripId)
    return pin
  })
}

export function updateDayTripPin(db: Db, id: number, input: PinInput): DayTripPin | undefined {
  const values = pinValues(input)
  const pin = db.update(dayTripPins).set(values).where(eq(dayTripPins.id, id)).returning().get()
  const tripId = pin && pinTripId(db, id)
  if (tripId)
    touch(db, tripId)
  return pin
}

export function deleteDayTripPin(db: Db, id: number) {
  return db.transaction((tx) => {
    const tripId = pinTripId(tx, id)
    const pin = tx.delete(dayTripPins).where(eq(dayTripPins.id, id)).returning().get()
    if (!pin || !tripId)
      return false
    const rest = tx.select({ id: dayTripPins.id }).from(dayTripPins).where(eq(dayTripPins.dayTripId, pin.dayTripId)).orderBy(asc(dayTripPins.position)).all()
    rest.forEach((row, index) => {
      tx.update(dayTripPins).set({ position: index + 1 }).where(eq(dayTripPins.id, row.id)).run()
    })
    touch(tx, tripId)
    return true
  })
}

export function moveDayTripPin(db: Db, id: number, direction: Direction) {
  return db.transaction((tx) => {
    const pin = tx.select({ dayTripId: dayTripPins.dayTripId }).from(dayTripPins).where(eq(dayTripPins.id, id)).get()
    const tripId = pinTripId(tx, id)
    if (!pin || !tripId)
      return false
    const siblings = tx.select({ id: dayTripPins.id, position: dayTripPins.position })
      .from(dayTripPins)
      .where(eq(dayTripPins.dayTripId, pin.dayTripId))
      .orderBy(asc(dayTripPins.position))
      .all()
    const pair = neighbours(siblings, id, direction)
    if (!pair)
      return false
    const [row, other] = pair
    tx.update(dayTripPins).set({ position: other.position }).where(eq(dayTripPins.id, row.id)).run()
    tx.update(dayTripPins).set({ position: row.position }).where(eq(dayTripPins.id, other.id)).run()
    touch(tx, tripId)
    return true
  })
}

// What routing a day trip needs: how it went, where it set out from, and its pins in order
export function dayTripCourse(db: Pick<Db, 'select'>, dayTripId: number) {
  const dayTrip = db.select({ mode: dayTrips.mode }).from(dayTrips).where(eq(dayTrips.id, dayTripId)).get()
  const base = dayTripBase(db, dayTripId)
  if (!dayTrip || !base)
    return undefined

  const pins = db.select({ lat: dayTripPins.lat, lng: dayTripPins.lng })
    .from(dayTripPins)
    .where(eq(dayTripPins.dayTripId, dayTripId))
    .orderBy(asc(dayTripPins.position))
    .all()
  return { mode: dayTrip.mode, base, pins }
}

export function setDayTripPath(db: Db, id: number, path: [number, number][] | null) {
  return db.update(dayTrips)
    .set({ path })
    .where(eq(dayTrips.id, id))
    .returning()
    .get()
}

export function dayTripIdsAt(db: Pick<Db, 'select'>, stopId: number) {
  return db.select({ id: dayTrips.id }).from(dayTrips).where(eq(dayTrips.stopId, stopId)).all().map(row => row.id)
}

export function dayTripOfPin(db: Pick<Db, 'select'>, pinId: number) {
  return db.select({ dayTripId: dayTripPins.dayTripId }).from(dayTripPins).where(eq(dayTripPins.id, pinId)).get()?.dayTripId
}

// Day trips of every stop matching the condition, keyed by stop id, in two queries however many stops there are
export function dayTripsWhere(db: Db, where: SQL | undefined): Record<number, DayTripWithPins[]> {
  const rows = db.select({ dayTrip: dayTrips, stopPosition: stops.position })
    .from(dayTrips)
    .innerJoin(stops, eq(stops.id, dayTrips.stopId))
    .innerJoin(trips, eq(trips.id, stops.tripId))
    .where(where)
    .orderBy(asc(dayTrips.stopId), asc(dayTrips.position))
    .all()
  if (!rows.length)
    return {}

  const pins = db.select({ pin: dayTripPins })
    .from(dayTripPins)
    .innerJoin(dayTrips, eq(dayTrips.id, dayTripPins.dayTripId))
    .innerJoin(stops, eq(stops.id, dayTrips.stopId))
    .innerJoin(trips, eq(trips.id, stops.tripId))
    .where(where)
    .orderBy(asc(dayTripPins.dayTripId), asc(dayTripPins.position))
    .all()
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

export function dayTripsForTrip(db: Db, tripId: number) {
  return dayTripsWhere(db, eq(stops.tripId, tripId))
}

// Narrows a write to day trips of one trip, for the admin's ownership checks
export function dayTripInTrip(db: Db, dayTripId: number, tripId: number) {
  return dayTripBase(db, dayTripId)?.tripId === tripId
}

export function pinInTrip(db: Db, pinId: number, tripId: number) {
  return pinTripId(db, pinId) === tripId
}

export function stopInTrip(db: Db, stopId: number, tripId: number) {
  return Boolean(db.select({ id: stops.id }).from(stops).where(and(eq(stops.id, stopId), eq(stops.tripId, tripId))).get())
}
