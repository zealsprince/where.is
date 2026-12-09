import type { Db } from './db/client.ts'
import type { Home } from './db/schema.ts'
import type { Field } from './trips.ts'
import { desc, eq, lte } from 'drizzle-orm'
import { homes } from './db/schema.ts'
import { coordinate, date, optional, required, ValidationError } from './trips.ts'
import { coarse } from './whereabouts.ts'

export interface HomeInput {
  name: Field
  country?: Field
  lat?: Field | number
  lng?: Field | number
  since: Field
}

function homeValues(input: HomeInput) {
  const lat = coordinate(input.lat, 90)
  const lng = coordinate(input.lng, 180)
  if ((lat === null) !== (lng === null))
    throw new ValidationError('errors.invalidCoordinates')

  const since = date(input.since)
  if (!since)
    throw new ValidationError('errors.dateRequired')

  return {
    name: required(input.name, 'errors.placeRequired'),
    country: optional(input.country),
    lat,
    lng,
    since,
  }
}

export async function createHome(db: Db, input: HomeInput): Promise<Home> {
  return (await db.insert(homes).values(homeValues(input)).returning())[0]
}

export async function updateHome(db: Db, id: number, input: HomeInput): Promise<Home | undefined> {
  return (await db.update(homes).set(homeValues(input)).where(eq(homes.id, id)).returning())[0]
}

export async function deleteHome(db: Db, id: number) {
  return (await db.delete(homes).where(eq(homes.id, id)).returning({ id: homes.id })).length > 0
}

// Newest move first
export async function listHomes(db: Db) {
  return db.select().from(homes).orderBy(desc(homes.since), desc(homes.id))
}

// homeOn over moves I've already read, newest first, for when I need it for many days at once
export function homeIn(moves: readonly Home[], day: string): Home | undefined {
  return moves.find(home => home.since <= day)
}

// Where home was on a day, as coarsely as the at home line has it, for the dashed legs out and back. Null with no
// home on file then, or none placed on the map
// Home on a day with its name, for my own editing: the way out starts there and the way home ends there. Kept as coarse
// as everywhere else, since the legs it makes are drawn for every signed-in reader
export function namedHome(moves: readonly Home[], day: string) {
  const home = homeIn(moves, day)
  return home && home.lat !== null && home.lng !== null
    ? {
        name: home.name,
        lat: coarse(home.lat)!,
        lng: coarse(home.lng)!,
      }
    : null
}

export function placedHome(moves: readonly Home[], day: string | null) {
  const home = day === null
    ? undefined
    : homeIn(moves, day)
  return home && home.lat !== null && home.lng !== null
    ? {
        lat: coarse(home.lat)!,
        lng: coarse(home.lng)!,
      }
    : null
}

// Where I lived on a given day: the last place I'd moved to by then. A move I've only planned doesn't count until its day comes
export async function homeOn(db: Db, day: string): Promise<Home | undefined> {
  return (await db.select().from(homes).where(lte(homes.since, day)).orderBy(desc(homes.since), desc(homes.id)).limit(1))[0]
}
