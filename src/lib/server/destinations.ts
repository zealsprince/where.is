import type { Db } from './db/client.ts'
import type { Destination, Trip, User } from './db/schema.ts'
import type { Field } from './trips.ts'
import { asc, eq, inArray } from 'drizzle-orm'
import { VISIBILITIES } from '#lib/visibility.ts'
import { destinations, trips } from './db/schema.ts'
import { coordinate, optional, required, ValidationError } from './trips.ts'
import { visibleVisibilities } from './visibility.ts'

export interface DestinationInput {
  name: Field
  country?: Field
  lat?: Field | number
  lng?: Field | number
  note?: Field
  visibility?: Field
}

function destinationValues(input: DestinationInput) {
  const lat = coordinate(input.lat, 90)
  const lng = coordinate(input.lng, 180)
  if ((lat === null) !== (lng === null))
    throw new ValidationError('errors.invalidCoordinates')

  const visibility = optional(input.visibility) ?? 'public'
  if (!VISIBILITIES.includes(visibility as Trip['visibility']))
    throw new ValidationError('errors.invalidVisibility')

  return {
    name: required(input.name, 'errors.nameRequired'),
    country: optional(input.country),
    lat,
    lng,
    note: optional(input.note),
    visibility: visibility as Trip['visibility'],
  }
}

export function createDestination(db: Db, input: DestinationInput): Destination {
  return db.insert(destinations).values(destinationValues(input)).returning().get()
}

export function updateDestination(db: Db, id: number, input: DestinationInput): Destination | undefined {
  return db.update(destinations)
    .set({
      ...destinationValues(input),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(destinations.id, id))
    .returning()
    .get()
}

export function deleteDestination(db: Db, id: number) {
  return db.delete(destinations).where(eq(destinations.id, id)).returning({ id: destinations.id }).all().length > 0
}

export function findDestination(db: Db, id: number) {
  return db.select().from(destinations).where(eq(destinations.id, id)).get()
}

export function listDestinations(db: Db) {
  return db.select({
    destination: destinations,
    tripSlug: trips.slug,
    tripTitle: trips.title,
  })
    .from(destinations)
    .leftJoin(trips, eq(trips.id, destinations.tripId))
    .orderBy(asc(destinations.name), asc(destinations.id))
    .all()
    .map(({ destination, tripSlug, tripTitle }) => ({ ...destination, tripSlug, tripTitle }))
}

export function visibleDestinations(db: Db, user: Pick<User, 'role'> | null): Destination[] {
  return db.select()
    .from(destinations)
    .where(inArray(destinations.visibility, visibleVisibilities(user)))
    .orderBy(asc(destinations.name), asc(destinations.id))
    .all()
}

export function planDestination(db: Db, id: number, tripId: number): Destination | undefined {
  if (!db.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)).get())
    throw new ValidationError('errors.tripNotFound')

  return db.update(destinations)
    .set({
      tripId,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(destinations.id, id))
    .returning()
    .get()
}
