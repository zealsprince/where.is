import type { Db } from './db/client.ts'
import type { Ping, Trip, User } from './db/schema.ts'
import type { Field } from './trips.ts'
import { and, desc, eq } from 'drizzle-orm'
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

// datetime-local sends no zone, so Date reads it in the server's zone (UTC on Fly). Good enough for one owner.
function timestamp(value: Field) {
  const text = optional(value)
  if (!text)
    return new Date().toISOString()
  const parsed = new Date(text)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text) || Number.isNaN(parsed.getTime()))
    throw new ValidationError('errors.invalidTimestamp')
  return parsed.toISOString()
}

// The inverse of timestamp, for filling a datetime-local field
export function localInput(iso: string) {
  const date = new Date(iso)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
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
    pingedAt: timestamp(input.pingedAt),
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

export function visiblePings(db: Db, user: User | null, { limit = 100, tripId }: { limit?: number, tripId?: number } = {}): RedactedPing[] {
  const rows = db.select({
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

  // Anyone signed out gets the country and the time, nothing that pins me down
  if (!user) {
    return rows.map(row => ({
      id: row.id,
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
