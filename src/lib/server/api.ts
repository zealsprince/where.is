import type { DayTripInput, PinInput } from './daytrips.ts'
import type { DestinationInput } from './destinations.ts'
import type { LegInput } from './legs.ts'
import type { PhotoDetailsInput, PhotoInput } from './photos.ts'
import type { Actor } from './policy.ts'
import type { Field, JournalInput, StopInput, TripInput } from './trips.ts'
import { json } from '@sveltejs/kit'
import { and, eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { db } from './db/index.ts'
import { dayTripPins, dayTrips, destinations, journalEntries, photos, stops, trips } from './db/schema.ts'
import { touchableLeg } from './legs.ts'
import { canUseApi, dayTripsEditableBy, destinationsEditableBy, entriesEditableBy, photosEditableBy, pinsEditableBy, stopsEditableBy, tripsOwnedBy } from './policy.ts'
import { ValidationError } from './trips.ts'

export type Value = string | number | boolean | null

export type Body = Record<string, Value>

export type Direction = 'up' | 'down'

export const TRIP_FIELDS = [
  'title',
  'slug',
  'summary',
  'startDate',
  'endDate',
  'visibility',
  'ink',
  'stamp',
  'mode',
] as const satisfies readonly (keyof TripInput)[]
export const LEG_FIELDS = [
  'segment',
  'stopId',
  'dayTripId',
  'fromName',
  'fromLat',
  'fromLng',
  'toName',
  'toLat',
  'toLng',
  'mode',
  'date',
  'label',
] as const satisfies readonly (keyof LegInput)[]
export const STOP_FIELDS = [
  'name',
  'country',
  'lat',
  'lng',
  'arriveOn',
  'departOn',
  'arrivedBy',
  'base',
  'stopover',
  'note',
] as const satisfies readonly (keyof StopInput)[]
export const ENTRY_FIELDS = ['date', 'title', 'stopId', 'body'] as const satisfies readonly (keyof JournalInput)[]
export const PHOTO_FIELDS = [
  'caption',
  'stopId',
  'entryId',
  'visibility',
] as const satisfies readonly (keyof PhotoInput)[]
export const PHOTO_DETAIL_FIELDS = ['lat', 'lng', 'takenAt', 'clear'] as const satisfies readonly (keyof PhotoDetailsInput)[]
export const DAY_TRIP_FIELDS = ['title', 'date', 'note', 'mode'] as const satisfies readonly (keyof DayTripInput)[]
export const PIN_FIELDS = ['name', 'lat', 'lng', 'note'] as const satisfies readonly (keyof PinInput)[]
export const DESTINATION_FIELDS = [
  'name',
  'country',
  'lat',
  'lng',
  'note',
  'visibility',
] as const satisfies readonly (keyof DestinationInput)[]
export const PLAN_TRIP_FIELDS = [
  'title',
  'startDate',
  'endDate',
  'visibility',
] as const satisfies readonly (keyof TripInput)[]

const t = createT('en')

export class ApiError extends Error {
  readonly status: number
  readonly body: Record<string, string>

  constructor(status: number, body: Record<string, string>) {
    super(body.error)
    this.status = status
    this.body = body
  }
}

export function badRequest(message: string): never {
  throw new ApiError(400, { error: 'bad_request', message })
}

export function notFound(): never {
  throw new ApiError(404, { error: 'not_found' })
}

export function found<T>(value: T | null | undefined): T {
  if (value === null || value === undefined)
    notFound()

  return value
}

export function pathId(param: string) {
  const id = Number(param)
  if (!/^[1-9]\d*$/.test(param) || !Number.isSafeInteger(id))
    notFound()

  return id
}

// Whoever the key belongs to. The hook only lets a request this far with a key the policy accepts, so this is for the
// type, and for a hole in the hook
export function actor(locals: App.Locals): Actor {
  if (!canUseApi(locals.user))
    throw new ApiError(401, { error: 'unauthorized' })

  return locals.user
}

export function endpoint<Event>(handler: (event: Event) => Response | Promise<Response>) {
  return async (event: Event) => {
    try {
      return await handler(event)
    }
    catch (caught) {
      if (caught instanceof ValidationError) {
        return json({
          error: caught.key,
          message: t(caught.key, caught.params),
        }, { status: 400 })
      }

      if (caught instanceof ApiError)
        return json(caught.body, { status: caught.status })

      throw caught
    }
  }
}

export function created(row: unknown) {
  return json(row, { status: 201 })
}

export function noContent() {
  return new Response(null, { status: 204 })
}

export async function readBody(request: Request): Promise<Body> {
  let body: unknown
  try {
    body = await request.json()
  }
  catch {
    badRequest('The body must be JSON')
  }

  if (typeof body !== 'object' || body === null || Array.isArray(body))
    badRequest('The body must be a JSON object')

  for (const [name, value] of Object.entries(body)) {
    if (value !== null && !['string', 'number', 'boolean'].includes(typeof value))
      badRequest(`${name} must be a string, number, boolean or null`)
  }
  return body as Body
}

export async function readForm(request: Request) {
  let form: FormData
  try {
    form = await request.formData()
  }
  catch {
    badRequest('The body must be multipart form data')
  }

  const body: Body = {}
  for (const [name, value] of form) {
    if (typeof value === 'string' && !Object.hasOwn(body, name))
      body[name] = value
  }
  return { form, body }
}

function field(value: Value | undefined): Field {
  return value === null || value === undefined
    ? value
    : String(value)
}

export function pick<Name extends string>(body: Body, names: readonly Name[]) {
  return Object.fromEntries(names.map(name => [
    name,
    field(Object.hasOwn(body, name)
      ? body[name]
      : undefined),
  ])) as Record<Name, Field>
}

export function patch<Name extends string>(row: Record<Name, Value>, body: Body, names: readonly Name[]) {
  return Object.fromEntries(names.map(name => [
    name,
    field(Object.hasOwn(body, name)
      ? body[name]
      : row[name]),
  ])) as Record<Name, Field>
}

export function notify(value: Value | undefined) {
  return value !== false && value !== 'false'
}

export function direction(body: Body): Direction {
  const value = body.direction
  if (value !== 'up' && value !== 'down')
    badRequest('direction must be up or down')

  return value
}

// The API only ever reaches the key holder's own things. Anything else is a 404, the same as if it weren't there
export async function findTrip(actor: Actor, slug: string) {
  return (await db.select().from(trips).where(and(eq(trips.slug, slug), tripsOwnedBy(actor))))[0]
}

export async function tripBySlug(actor: Actor, slug: string) {
  return found(await findTrip(actor, slug))
}

export const stopById = async (actor: Actor, id: number) => found((await db.select().from(stops).where(and(eq(stops.id, id), stopsEditableBy(actor))))[0])
export const legById = async (actor: Actor, id: number) => found(await touchableLeg(db, actor, id))
export const entryById = async (actor: Actor, id: number) => found((await db.select().from(journalEntries).where(and(eq(journalEntries.id, id), entriesEditableBy(actor))))[0])
export const photoById = async (actor: Actor, id: number) => found((await db.select().from(photos).where(and(eq(photos.id, id), photosEditableBy(actor))))[0])
export const dayTripById = async (actor: Actor, id: number) => found((await db.select().from(dayTrips).where(and(eq(dayTrips.id, id), dayTripsEditableBy(actor))))[0])
export const pinById = async (actor: Actor, id: number) => found((await db.select().from(dayTripPins).where(and(eq(dayTripPins.id, id), pinsEditableBy(actor))))[0])
export const destinationById = async (actor: Actor, id: number) => found((await db.select().from(destinations).where(and(eq(destinations.id, id), destinationsEditableBy(actor))))[0])
