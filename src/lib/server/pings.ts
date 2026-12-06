import type { Db } from './db/client.ts'
import type { Ping, Trip, User } from './db/schema.ts'
import type { Field } from './trips.ts'
import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { km } from '#lib/geo.ts'
import { pings, trips } from './db/schema.ts'
import { coordinate, optional, required, tripStopId, ValidationError, VISIBILITIES } from './trips.ts'
import { pingVisibleWhere } from './visibility.ts'

export interface PingInput {
  place: Field
  country?: Field
  lat: Field | number
  lng: Field | number
  note?: Field
  visibility?: Field
  pingedAt?: Field
  // Minutes from Date.getTimezoneOffset, which the admin form sends along with a zoneless pingedAt
  utcOffset?: Field
  tripId?: Field | number
  stopId?: Field | number
}

// What a viewer gets, with everything they may not see already blanked out
export interface RedactedPing {
  id: number
  place: string | null
  country: string | null
  lat: number | null
  lng: number | null
  note: string | null
  pingedAt: string
  tripSlug: string | null
  tripTitle: string | null
  redacted: boolean
}

const ZONED = /(?:Z|[+-]\d{2}:?\d{2})$/i
const MAX_OFFSET = 14 * 60

// datetime-local sends no zone. With the browser's offset next to it the time is read where I am, and
// without one Date reads it in the server's zone, UTC on Fly
function timestamp(value: Field, utcOffset?: Field) {
  const text = optional(value)
  if (!text)
    return new Date().toISOString()

  const parsed = new Date(text)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text) || Number.isNaN(parsed.getTime()))
    throw new ValidationError('errors.invalidTimestamp')

  const offset = optional(utcOffset)
  if (offset === null || ZONED.test(text))
    return parsed.toISOString()

  const minutes = Number(offset)
  if (!Number.isInteger(minutes) || Math.abs(minutes) > MAX_OFFSET)
    throw new ValidationError('errors.invalidTimestamp')

  return new Date(Date.parse(`${text}Z`) + minutes * 60 * 1000).toISOString()
}

function pingValues(db: Db, input: PingInput) {
  const place = required(input.place, 'errors.placeRequired')
  const lat = coordinate(input.lat, 90)
  const lng = coordinate(input.lng, 180)
  if (lat === null && lng === null)
    throw new ValidationError('errors.pingNeedsCoordinates')
  if (lat === null || lng === null)
    throw new ValidationError('errors.invalidCoordinates')

  const visibility = optional(input.visibility) ?? 'guests'
  if (!VISIBILITIES.includes(visibility as Trip['visibility']))
    throw new ValidationError('errors.invalidVisibility')

  const rawTrip = typeof input.tripId === 'number'
    ? input.tripId
    : optional(input.tripId)
  let tripId: number | null = null
  if (rawTrip !== null) {
    const trip = db.select({ id: trips.id }).from(trips).where(eq(trips.id, Number(rawTrip))).get()
    if (!trip)
      throw new ValidationError('errors.tripNotFound')
    tripId = trip.id
  }
  const stopId = tripId === null
    ? null
    : tripStopId(db, tripId, input.stopId)
  if (tripId === null && (typeof input.stopId === 'number' || optional(input.stopId)))
    throw new ValidationError('errors.invalidStop')

  return {
    tripId,
    stopId,
    place,
    country: optional(input.country),
    lat,
    lng,
    note: optional(input.note),
    visibility: visibility as Trip['visibility'],
    pingedAt: timestamp(input.pingedAt, input.utcOffset),
  }
}

export function createPing(db: Db, input: PingInput): Ping {
  return db.insert(pings).values(pingValues(db, input)).returning().get()
}

export function updatePing(db: Db, id: number, input: PingInput): Ping | undefined {
  return db.update(pings).set(pingValues(db, input)).where(eq(pings.id, id)).returning().get()
}

export function deletePing(db: Db, id: number) {
  return db.delete(pings).where(eq(pings.id, id)).returning({ id: pings.id }).all().length > 0
}

// A check-in this close to home is me at home, and says nothing the home line doesn't
const HOME_KM = 25

function visibleRows(db: Db, user: User | null, { limit = 100, tripId }: { limit?: number, tripId?: number } = {}) {
  return db.select({
    id: pings.id,
    place: pings.place,
    country: pings.country,
    lat: pings.lat,
    lng: pings.lng,
    note: pings.note,
    pingedAt: pings.pingedAt,
    tripSlug: trips.slug,
    tripTitle: trips.title,
  })
    .from(pings)
    .leftJoin(trips, eq(trips.id, pings.tripId))
    .where(and(
      pingVisibleWhere(user),
      tripId === undefined
        ? undefined
        : eq(pings.tripId, tripId),
    ))
    .orderBy(desc(pings.pingedAt), desc(pings.id))
    .limit(limit)
    .all()
}

export function visiblePings(db: Db, user: User | null, options: { limit?: number, tripId?: number } = {}): RedactedPing[] {
  const rows = visibleRows(db, user, options)

  // Anyone signed out gets the country and the time, nothing that pins me down. The id is the row's place in this
  // list and not its own, since a gap between two real ids counts the check-ins they weren't shown
  if (!user) {
    return rows.map((row, index) => ({
      id: index + 1,
      place: null,
      country: row.country,
      lat: null,
      lng: null,
      note: null,
      pingedAt: row.pingedAt,
      tripSlug: null,
      tripTitle: null,
      redacted: true,
    }))
  }
  return rows.map(row => ({ ...row, redacted: false }))
}

export function latestPing(db: Db, user: User | null) {
  return visiblePings(db, user, { limit: 1 })[0] ?? null
}

// Whether the newest check-in this reader may see was made at home. Worked out on the real coordinates, which a
// signed-out reader's copy no longer has, and handed on as a yes or no
export function pingAtHome(db: Db, user: User | null, home: { lat: number | null, lng: number | null } | null | undefined) {
  if (home?.lat == null || home.lng == null)
    return false

  const [row] = visibleRows(db, user, { limit: 1 })
  return row !== undefined && km(row, { lat: home.lat, lng: home.lng }) <= HOME_KM
}

export function listPings(db: Db) {
  return db.select({
    ping: pings,
    tripTitle: trips.title,
  })
    .from(pings)
    .leftJoin(trips, eq(trips.id, pings.tripId))
    .orderBy(desc(pings.pingedAt), desc(pings.id))
    .all()
    .map(({ ping, tripTitle }) => ({ ...ping, tripTitle }))
}

// Check-ins in a row this close together are one stop, a wander round town rather than a move
const SAME_STOP_KM = 15

type Pinged = Pick<Ping, 'id' | 'place' | 'country' | 'lat' | 'lng' | 'pingedAt'>

export interface PingedStop {
  pingIds: number[]
  name: string
  country: string | null
  lat: number
  lng: number
  arriveOn: string
  departOn: string
}

// The stops a run of check-ins makes, in the order I made them. Each stop is named where its first check-in was,
// and runs until the day the next one starts, the last one until its own last check-in
export function stopsFromPings(list: readonly Pinged[]): PingedStop[] {
  const sorted = [...list].sort((a, b) => a.pingedAt.localeCompare(b.pingedAt) || a.id - b.id)
  const found: (PingedStop & { lastDay: string })[] = []

  for (const ping of sorted) {
    const day = ping.pingedAt.slice(0, 10)
    const current = found.at(-1)

    if (current && km(current, ping) <= SAME_STOP_KM) {
      current.pingIds.push(ping.id)
      current.lastDay = day
      continue
    }

    found.push({
      pingIds: [ping.id],
      name: ping.place,
      country: ping.country,
      lat: ping.lat,
      lng: ping.lng,
      arriveOn: day,
      departOn: day,
      lastDay: day,
    })
  }

  return found.map(({ lastDay, ...stop }, index) => ({
    ...stop,
    departOn: found[index + 1]?.arriveOn ?? lastDay,
  }))
}

export function pingsById(db: Db, ids: readonly number[]) {
  return ids.length
    ? db.select().from(pings).where(inArray(pings.id, [...ids])).orderBy(asc(pings.pingedAt)).all()
    : []
}

// Hands check-ins to a stop of a trip, the way the trip I built from them claims them
export function attachPings(db: Db, ids: readonly number[], tripId: number, stopId: number) {
  if (ids.length)
    db.update(pings).set({ tripId, stopId }).where(inArray(pings.id, [...ids])).run()
}
