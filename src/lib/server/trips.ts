import type { MessageKey, Params } from '#lib/i18n/index.ts'
import type { Db } from './db/client.ts'
import type { JournalEntry, Stop, Trip } from './db/schema.ts'
import { and, asc, desc, eq, gt, lt, max } from 'drizzle-orm'
import { INK_NAMES, MODES, STAMP_SHAPES } from '#lib/look.ts'
import { VISIBILITIES } from '#lib/visibility.ts'
import { journalEntries, stops, trips } from './db/schema.ts'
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

export function touch(db: Pick<Db, 'update'>, tripId: number) {
  db.update(trips).set({
    updatedAt: new Date().toISOString(),
  }).where(eq(trips.id, tripId)).run()
}

function chosenSlug(db: Db, value: Field, tripId?: number) {
  const slug = slugify(value ?? '')
  if (!slug)
    throw new ValidationError('errors.slugRequired')
  if (uniqueSlug(db, slug, tripId) !== slug)
    throw new ValidationError('errors.slugTaken')
  return slug
}

export function createTrip(db: Db, input: TripInput): Trip {
  const values = tripValues(input)
  const slug = input.slug === undefined
    ? uniqueSlug(db, slugify(values.title) || 'trip')
    : chosenSlug(db, input.slug)

  return db.insert(trips)
    .values({
      ...values,
      slug,
    })
    .returning()
    .get()
}

export function updateTrip(db: Db, id: number, input: TripInput): Trip | undefined {
  const values = tripValues(input)
  const changes: Partial<Trip> = {
    ...values,
    updatedAt: new Date().toISOString(),
  }
  if (input.slug !== undefined)
    changes.slug = chosenSlug(db, input.slug, id)
  return db.update(trips).set(changes).where(eq(trips.id, id)).returning().get()
}

export function deleteTrip(db: Db, id: number) {
  return db.delete(trips).where(eq(trips.id, id)).returning({ id: trips.id }).all().length > 0
}

export function addStop(db: Db, tripId: number, input: StopInput): Stop {
  const values = stopValues(input)
  return db.transaction((tx) => {
    const { last } = tx.select({
      last: max(stops.position),
    }).from(stops).where(eq(stops.tripId, tripId)).get() ?? {}
    const stop = tx.insert(stops).values({ ...values, tripId, position: (last ?? 0) + 1 }).returning().get()
    touch(tx, tripId)
    return stop
  })
}

export function updateStop(db: Db, id: number, input: StopInput): Stop | undefined {
  const values = stopValues(input)
  const stop = db.update(stops).set(values).where(eq(stops.id, id)).returning().get()
  if (stop)
    touch(db, stop.tripId)
  return stop
}

export function deleteStop(db: Db, id: number) {
  return db.transaction((tx) => {
    const stop = tx.delete(stops).where(eq(stops.id, id)).returning().get()
    if (!stop)
      return false
    const rest = tx.select({ id: stops.id }).from(stops).where(eq(stops.tripId, stop.tripId)).orderBy(asc(stops.position)).all()
    rest.forEach((row, index) => {
      tx.update(stops).set({ position: index + 1 }).where(eq(stops.id, row.id)).run()
    })
    touch(tx, stop.tripId)
    return true
  })
}

export function moveStop(db: Db, id: number, direction: 'up' | 'down') {
  return db.transaction((tx) => {
    const stop = tx.select().from(stops).where(eq(stops.id, id)).get()
    if (!stop)
      return false
    const neighbour = tx.select()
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
      .get()
    if (!neighbour)
      return false
    tx.update(stops).set({ position: neighbour.position }).where(eq(stops.id, stop.id)).run()
    tx.update(stops).set({ position: stop.position }).where(eq(stops.id, neighbour.id)).run()
    touch(tx, stop.tripId)
    return true
  })
}

// An empty value means no stop, anything else has to be a stop of this trip
export function tripStopId(db: Db, tripId: number, value: Field | number) {
  const raw = typeof value === 'number'
    ? value
    : optional(value)
  if (raw === null)
    return null
  const stopId = Number(raw)
  const stop = db.select({ id: stops.id })
    .from(stops)
    .where(and(eq(stops.id, stopId), eq(stops.tripId, tripId)))
    .get()
  if (!stop)
    throw new ValidationError('errors.invalidStop')
  return stopId
}

// Like tripStopId for journal entries: empty means none, anything else has to be an entry of this trip
export function tripEntryId(db: Db, tripId: number, value: Field | number) {
  const raw = typeof value === 'number'
    ? value
    : optional(value)
  if (raw === null)
    return null
  const entryId = Number(raw)
  const entry = db.select({ id: journalEntries.id })
    .from(journalEntries)
    .where(and(eq(journalEntries.id, entryId), eq(journalEntries.tripId, tripId)))
    .get()
  if (!entry)
    throw new ValidationError('errors.invalidEntry')
  return entryId
}

function journalValues(db: Db, tripId: number, input: JournalInput) {
  const day = date(input.date)
  if (!day)
    throw new ValidationError('errors.dateRequired')

  return {
    date: day,
    title: optional(input.title),
    stopId: tripStopId(db, tripId, input.stopId),
    body: required(input.body, 'errors.bodyRequired'),
  }
}

export function addJournalEntry(db: Db, tripId: number, input: JournalInput): JournalEntry {
  const values = journalValues(db, tripId, input)
  const entry = db.insert(journalEntries).values({ ...values, tripId }).returning().get()
  touch(db, tripId)
  return entry
}

export function updateJournalEntry(db: Db, id: number, input: JournalInput): JournalEntry | undefined {
  const existing = db.select({ tripId: journalEntries.tripId }).from(journalEntries).where(eq(journalEntries.id, id)).get()
  if (!existing)
    return undefined
  const values = journalValues(db, existing.tripId, input)
  const entry = db.update(journalEntries)
    .set({
      ...values,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(journalEntries.id, id))
    .returning()
    .get()
  touch(db, existing.tripId)
  return entry
}

export function deleteJournalEntry(db: Db, id: number) {
  const entry = db.delete(journalEntries).where(eq(journalEntries.id, id)).returning().get()
  if (entry)
    touch(db, entry.tripId)
  return Boolean(entry)
}
