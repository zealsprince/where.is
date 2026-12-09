import type { SQL } from 'drizzle-orm'
import type { Db } from './db/client.ts'
import type { Destination, Trip } from './db/schema.ts'
import type { Actor, Viewer } from './policy.ts'
import type { Field } from './trips.ts'
import { and, asc, eq } from 'drizzle-orm'
import { VISIBILITIES } from '#lib/visibility.ts'
import { destinations, trips } from './db/schema.ts'
import { destinationsEditableBy, destinationsReadableBy } from './policy.ts'
import { coordinate, optional, ownTrip, required, ValidationError } from './trips.ts'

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

export async function createDestination(db: Db, owner: Actor, input: DestinationInput): Promise<Destination> {
  return (await db.insert(destinations).values({
    ...destinationValues(input),
    ownerId: owner.id,
  }).returning())[0]
}

export async function updateDestination(db: Db, actor: Actor, id: number, input: DestinationInput): Promise<Destination | undefined> {
  const [row] = await db.update(destinations)
    .set({
      ...destinationValues(input),
      updatedAt: new Date().toISOString(),
    })
    .where(and(eq(destinations.id, id), destinationsEditableBy(actor)))
    .returning()
  return row
}

export async function deleteDestination(db: Db, actor: Actor, id: number) {
  return (await db.delete(destinations).where(and(eq(destinations.id, id), destinationsEditableBy(actor))).returning({ id: destinations.id })).length > 0
}

// One of the actor's own places
export async function findDestination(db: Db, actor: Actor, id: number) {
  return (await db.select().from(destinations).where(and(eq(destinations.id, id), destinationsEditableBy(actor))))[0]
}

// One this viewer may see, for following it
export async function readableDestination(db: Db, viewer: Viewer, id: number) {
  return (await db.select().from(destinations).where(and(eq(destinations.id, id), destinationsReadableBy(viewer))))[0]
}

export async function listDestinations(db: Db, actor: Actor) {
  return (await db.select({
    destination: destinations,
    tripSlug: trips.slug,
    tripTitle: trips.title,
  })
    .from(destinations)
    .leftJoin(trips, eq(trips.id, destinations.tripId))
    .where(destinationsEditableBy(actor))
    .orderBy(asc(destinations.name), asc(destinations.id)))
    .map(({ destination, tripSlug, tripTitle }) => ({ ...destination, tripSlug, tripTitle }))
}

// Narrowed to one space's places by within, which the home page passes
export async function visibleDestinations(db: Db, viewer: Viewer, within?: SQL): Promise<Destination[]> {
  return db.select()
    .from(destinations)
    .where(and(destinationsReadableBy(viewer), within))
    .orderBy(asc(destinations.name), asc(destinations.id))
}

// Both the place and the trip have to be the actor's. A trip that isn't reads the same as one that isn't there
export async function planDestination(db: Db, actor: Actor, id: number, tripId: number): Promise<Destination | undefined> {
  return db.transaction(async (tx) => {
    if (!await ownTrip(tx, actor, tripId))
      throw new ValidationError('errors.tripNotFound')

    const [row] = await tx.update(destinations)
      .set({
        tripId,
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(destinations.id, id), destinationsEditableBy(actor)))
      .returning()
    return row
  })
}
