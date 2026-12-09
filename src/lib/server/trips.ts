import type { MessageKey, Params } from '#lib/i18n/index.ts'
import type { Db } from './db/client.ts'
import type { JournalEntry, Stop, Trip } from './db/schema.ts'
import type { Actor } from './policy.ts'
import { and, asc, desc, eq, gt, lt, max } from 'drizzle-orm'
import { INK_NAMES, MODES, STAMP_SHAPES } from '#lib/look.ts'
import { VISIBILITIES } from '#lib/visibility.ts'
import { journalEntries, stops, trips } from './db/schema.ts'
import { entriesEditableBy, stopsEditableBy, tripsContributableBy, tripsDeletableBy, tripsEditableBy, tripsOwnedBy } from './policy.ts'
import { slugify, uniqueSlug } from './slug.ts'

export class ValidationError extends Error {
  readonly key: MessageKey
  // Filled into the message, for an error that has to say which thing it was
  readonly params?: Params

  constructor(key: MessageKey, params?: Params) {
    super(key)
    this.key = key
    this.params = params
  }
}

export type Field = string | null | undefined

export interface TripInput {
  title: Field
  slug?: Field
  summary?: Field
  startDate: Field
  endDate?: Field
  visibility?: Field
  ink?: Field
  stamp?: Field
  mode?: Field
}

export interface StopInput {
  name: Field
  country?: Field
  lat?: Field | number
  lng?: Field | number
  arriveOn?: Field
  departOn?: Field
  arrivedBy?: Field
  base?: Field | boolean
  stopover?: Field | boolean
  note?: Field
}

export interface JournalInput {
  date: Field
  title?: Field
  stopId?: Field | number
  body: Field
}

export function optional(value: Field) {
  return value?.trim() || null
}

export function required(value: Field, key: MessageKey) {
  const text = optional(value)
  if (!text)
    throw new ValidationError(key)
  return text
}

// A checkbox sends on, the API sends true or false as text
export function flag(value: Field | boolean) {
  return value === true || value === 'true' || value === 'on' || value === '1'
}

export function date(value: Field) {
  const text = optional(value)
  if (!text)
    return null
  const [year, month, day] = text.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || parsed.toISOString().slice(0, 10) !== text)
    throw new ValidationError('errors.invalidDate')
  return text
}

// Empty means I haven't picked one. A trip's look then falls back to its id, a photo shows to whoever sees its trip
export function choice<Option extends string>(value: Field, options: readonly Option[], key: MessageKey) {
  const text = optional(value)
  if (text === null)
    return null
  if (!options.includes(text as Option))
    throw new ValidationError(key)
  return text as Option
}

function range(start: string | null, end: string | null) {
  if (start && end && end < start)
    throw new ValidationError('errors.endBeforeStart')
}

export function coordinate(value: Field | number, limit: number) {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim()))
    return null
  const number = Number(value)
  if (!Number.isFinite(number) || Math.abs(number) > limit)
    throw new ValidationError('errors.invalidCoordinates')
  return number
}

function tripValues(input: TripInput) {
  const title = required(input.title, 'errors.titleRequired')
  const startDate = date(input.startDate)
  if (!startDate)
    throw new ValidationError('errors.startDateRequired')
  const endDate = date(input.endDate)
  range(startDate, endDate)

  const visibility = optional(input.visibility) ?? 'guests'
  if (!VISIBILITIES.includes(visibility as Trip['visibility']))
    throw new ValidationError('errors.invalidVisibility')

  return {
    title,
    summary: optional(input.summary),
    startDate,
    endDate,
    visibility: visibility as Trip['visibility'],
    ink: choice(input.ink, INK_NAMES, 'errors.invalidInk'),
    stamp: choice(input.stamp, STAMP_SHAPES, 'errors.invalidStamp'),
    mode: choice(input.mode, MODES, 'errors.invalidMode'),
  }
}

function stopValues(input: StopInput) {
  const arriveOn = date(input.arriveOn)
  const departOn = date(input.departOn)
  range(arriveOn, departOn)

  const lat = coordinate(input.lat, 90)
  const lng = coordinate(input.lng, 180)
  if ((lat === null) !== (lng === null))
    throw new ValidationError('errors.invalidCoordinates')

  return {
    name: required(input.name, 'errors.nameRequired'),
    country: optional(input.country),
    lat,
    lng,
    arriveOn,
    departOn,
    arrivedBy: choice(input.arrivedBy, MODES, 'errors.invalidMode'),
    base: flag(input.base),
    stopover: flag(input.stopover),
    note: optional(input.note),
  }
}

export async function touch(db: Pick<Db, 'update'>, tripId: number) {
  await db.update(trips).set({
    updatedAt: new Date().toISOString(),
  }).where(eq(trips.id, tripId))
}

async function chosenSlug(db: Db, ownerId: number, value: Field, tripId?: number) {
  const slug = slugify(value ?? '')
  if (!slug)
    throw new ValidationError('errors.slugRequired')
  if (await uniqueSlug(db, ownerId, slug, tripId) !== slug)
    throw new ValidationError('errors.slugTaken')
  return slug
}

// A trip by id that the actor may add to, as its owner or an editor, or undefined for one that isn't there or isn't
// theirs to add to. A write that hangs something off a trip asks this inside its own transaction, with the tx
export async function editableTrip(db: Pick<Db, 'select'>, actor: Actor, id: number): Promise<Trip | undefined> {
  return (await db.select().from(trips).where(and(eq(trips.id, id), tripsContributableBy(actor))))[0]
}

// One of the actor's own trips by id. For what ties the trip to the rest of its owner's things, like planning a
// Someday place into it, which an editor or a co-owner has no part in
export async function ownTrip(db: Pick<Db, 'select'>, actor: Actor, id: number): Promise<Trip | undefined> {
  return (await db.select().from(trips).where(and(eq(trips.id, id), tripsOwnedBy(actor))))[0]
}

// Whoever creates a trip owns it. Who may create one at all is for the route to have asked the policy
export async function createTrip(db: Db, owner: Actor, input: TripInput): Promise<Trip> {
  const values = tripValues(input)
  const slug = input.slug === undefined
    ? await uniqueSlug(db, owner.id, slugify(values.title) || 'trip')
    : await chosenSlug(db, owner.id, input.slug)

  const [row] = await db.insert(trips)
    .values({
      ...values,
      ownerId: owner.id,
      slug,
    })
    .returning()
  return row
}

export async function updateTrip(db: Db, actor: Actor, id: number, input: TripInput): Promise<Trip | undefined> {
  const values = tripValues(input)
  const changes: Partial<Trip> = {
    ...values,
    updatedAt: new Date().toISOString(),
  }
  if (input.slug !== undefined) {
    // Unique among the trip's owner's slugs, whoever is changing it
    const [trip] = await db.select({ ownerId: trips.ownerId }).from(trips).where(and(eq(trips.id, id), tripsEditableBy(actor)))
    if (!trip)
      return undefined

    changes.slug = await chosenSlug(db, trip.ownerId, input.slug, id)
  }

  return (await db.update(trips).set(changes).where(and(eq(trips.id, id), tripsEditableBy(actor))).returning())[0]
}

export async function deleteTrip(db: Db, actor: Actor, id: number) {
  return (await db.delete(trips).where(and(eq(trips.id, id), tripsDeletableBy(actor))).returning({ id: trips.id })).length > 0
}

export async function addStop(db: Db, actor: Actor, tripId: number, input: StopInput): Promise<Stop | undefined> {
  const values = stopValues(input)
  return db.transaction(async (tx) => {
    if (!await editableTrip(tx, actor, tripId))
      return undefined

    const { last } = (await tx.select({
      last: max(stops.position),
    }).from(stops).where(eq(stops.tripId, tripId)))[0] ?? {}
    const [stop] = await tx.insert(stops).values({ ...values, tripId, position: (last ?? 0) + 1 }).returning()
    await touch(tx, tripId)
    return stop
  })
}

export async function updateStop(db: Db, actor: Actor, id: number, input: StopInput): Promise<Stop | undefined> {
  const values = stopValues(input)
  const [stop] = await db.update(stops).set(values).where(and(eq(stops.id, id), stopsEditableBy(actor))).returning()
  if (stop)
    await touch(db, stop.tripId)
  return stop
}

export async function deleteStop(db: Db, actor: Actor, id: number) {
  return db.transaction(async (tx) => {
    const [stop] = await tx.delete(stops).where(and(eq(stops.id, id), stopsEditableBy(actor))).returning()
    if (!stop)
      return false
    const rest = await tx.select({ id: stops.id }).from(stops).where(eq(stops.tripId, stop.tripId)).orderBy(asc(stops.position))
    for (const [index, row] of rest.entries())
      await tx.update(stops).set({ position: index + 1 }).where(eq(stops.id, row.id))
    await touch(tx, stop.tripId)
    return true
  })
}

export async function moveStop(db: Db, actor: Actor, id: number, direction: 'up' | 'down') {
  return db.transaction(async (tx) => {
    const [stop] = await tx.select().from(stops).where(and(eq(stops.id, id), stopsEditableBy(actor)))
    if (!stop)
      return false
    const [neighbour] = await tx.select()
      .from(stops)
      .where(and(
        eq(stops.tripId, stop.tripId),
        direction === 'up'
          ? lt(stops.position, stop.position)
          : gt(stops.position, stop.position),
      ))
      .orderBy(direction === 'up'
        ? desc(stops.position)
        : asc(stops.position))
      .limit(1)
    if (!neighbour)
      return false
    await tx.update(stops).set({ position: neighbour.position }).where(eq(stops.id, stop.id))
    await tx.update(stops).set({ position: stop.position }).where(eq(stops.id, neighbour.id))
    await touch(tx, stop.tripId)
    return true
  })
}

// An empty value means no stop, anything else has to be a stop of this trip
export async function tripStopId(db: Pick<Db, 'select'>, tripId: number, value: Field | number) {
  const raw = typeof value === 'number'
    ? value
    : optional(value)
  if (raw === null)
    return null
  const stopId = Number(raw)
  const [stop] = await db.select({ id: stops.id })
    .from(stops)
    .where(and(eq(stops.id, stopId), eq(stops.tripId, tripId)))
  if (!stop)
    throw new ValidationError('errors.invalidStop')
  return stopId
}

// Like tripStopId for journal entries: empty means none, anything else has to be an entry of this trip
export async function tripEntryId(db: Pick<Db, 'select'>, tripId: number, value: Field | number) {
  const raw = typeof value === 'number'
    ? value
    : optional(value)
  if (raw === null)
    return null
  const entryId = Number(raw)
  const [entry] = await db.select({ id: journalEntries.id })
    .from(journalEntries)
    .where(and(eq(journalEntries.id, entryId), eq(journalEntries.tripId, tripId)))
  if (!entry)
    throw new ValidationError('errors.invalidEntry')
  return entryId
}

async function journalValues(db: Pick<Db, 'select'>, tripId: number, input: JournalInput) {
  const day = date(input.date)
  if (!day)
    throw new ValidationError('errors.dateRequired')

  return {
    date: day,
    title: optional(input.title),
    stopId: await tripStopId(db, tripId, input.stopId),
    body: required(input.body, 'errors.bodyRequired'),
  }
}

export async function addJournalEntry(db: Db, actor: Actor, tripId: number, input: JournalInput): Promise<JournalEntry | undefined> {
  return db.transaction(async (tx) => {
    if (!await editableTrip(tx, actor, tripId))
      return undefined

    const values = await journalValues(tx, tripId, input)
    const [entry] = await tx.insert(journalEntries).values({ ...values, tripId, addedBy: actor.id }).returning()
    await touch(tx, tripId)
    return entry
  })
}

export async function updateJournalEntry(db: Db, actor: Actor, id: number, input: JournalInput): Promise<JournalEntry | undefined> {
  const mine = and(eq(journalEntries.id, id), entriesEditableBy(actor))

  return db.transaction(async (tx) => {
    const [existing] = await tx.select({ tripId: journalEntries.tripId }).from(journalEntries).where(mine)
    if (!existing)
      return undefined

    const values = await journalValues(tx, existing.tripId, input)
    const [entry] = await tx.update(journalEntries)
      .set({
        ...values,
        updatedAt: new Date().toISOString(),
      })
      .where(mine)
      .returning()
    await touch(tx, existing.tripId)
    return entry
  })
}

export async function deleteJournalEntry(db: Db, actor: Actor, id: number) {
  const [entry] = await db.delete(journalEntries).where(and(eq(journalEntries.id, id), entriesEditableBy(actor))).returning()
  if (entry)
    await touch(db, entry.tripId)
  return Boolean(entry)
}
