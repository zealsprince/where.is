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

export async function createDestination(db: Db, input: DestinationInput): Promise<Destination> {
  return (await db.insert(destinations).values(destinationValues(input)).returning())[0]
}

export async function updateDestination(db: Db, id: number, input: DestinationInput): Promise<Destination | undefined> {
  const [row] = await db.update(destinations)
    .set({
      ...destinationValues(input),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(destinations.id, id))
    .returning()
  return row
}

export async function deleteDestination(db: Db, id: number) {
  return (await db.delete(destinations).where(eq(destinations.id, id)).returning({ id: destinations.id })).length > 0
}

export async function findDestination(db: Db, id: number) {
  return (await db.select().from(destinations).where(eq(destinations.id, id)))[0]
}

export async function listDestinations(db: Db) {
  return (await db.select({
    destination: destinations,
    tripSlug: trips.slug,
    tripTitle: trips.title,
  })
    .from(destinations)
    .leftJoin(trips, eq(trips.id, destinations.tripId))
    .orderBy(asc(destinations.name), asc(destinations.id)))
    .map(({ destination, tripSlug, tripTitle }) => ({ ...destination, tripSlug, tripTitle }))
}

export async function visibleDestinations(db: Db, user: Pick<User, 'role'> | null): Promise<Destination[]> {
  return db.select()
    .from(destinations)
    .where(inArray(destinations.visibility, visibleVisibilities(user)))
    .orderBy(asc(destinations.name), asc(destinations.id))
}

export async function planDestination(db: Db, id: number, tripId: number): Promise<Destination | undefined> {
  if (!(await db.select({ id: trips.id }).from(trips).where(eq(trips.id, tripId)))[0])
    throw new ValidationError('errors.tripNotFound')

  const [row] = await db.update(destinations)
    .set({
      tripId,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(destinations.id, id))
    .returning()
  return row
}
