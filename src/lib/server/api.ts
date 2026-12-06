import type { DayTripInput, PinInput } from './daytrips.ts'
import type { DestinationInput } from './destinations.ts'
import type { LegInput } from './legs.ts'
import type { PhotoInput } from './photos.ts'
import type { PingInput } from './pings.ts'
import type { Field, JournalInput, StopInput, TripInput } from './trips.ts'
import { json } from '@sveltejs/kit'
import { eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { db } from './db/index.ts'
import { dayTripPins, dayTrips, destinations, journalEntries, legs, photos, pings, stops, trips } from './db/schema.ts'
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
  'note',
] as const satisfies readonly (keyof StopInput)[]
export const ENTRY_FIELDS = ['date', 'title', 'stopId', 'body'] as const satisfies readonly (keyof JournalInput)[]
export const PHOTO_FIELDS = [
  'caption',
  'stopId',
  'entryId',
  'visibility',
] as const satisfies readonly (keyof PhotoInput)[]
export const DAY_TRIP_FIELDS = ['title', 'date', 'note', 'mode'] as const satisfies readonly (keyof DayTripInput)[]
export const PIN_FIELDS = ['name', 'lat', 'lng', 'note'] as const satisfies readonly (keyof PinInput)[]
export const PING_FIELDS = [
  'place',
  'country',
  'lat',
  'lng',
  'note',
  'visibility',
  'pingedAt',
  'tripId',
  'stopId',
] as const satisfies readonly (keyof PingInput)[]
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

export function findTrip(slug: string) {
  return db.select().from(trips).where(eq(trips.slug, slug)).get()
}

export function tripBySlug(slug: string) {
  return found(findTrip(slug))
}

export const stopById = (id: number) => found(db.select().from(stops).where(eq(stops.id, id)).get())
export const legById = (id: number) => found(db.select().from(legs).where(eq(legs.id, id)).get())
export const entryById = (id: number) => found(db.select().from(journalEntries).where(eq(journalEntries.id, id)).get())
export const photoById = (id: number) => found(db.select().from(photos).where(eq(photos.id, id)).get())
export const dayTripById = (id: number) => found(db.select().from(dayTrips).where(eq(dayTrips.id, id)).get())
export const pinById = (id: number) => found(db.select().from(dayTripPins).where(eq(dayTripPins.id, id)).get())
export const pingById = (id: number) => found(db.select().from(pings).where(eq(pings.id, id)).get())
export const destinationById = (id: number) => found(db.select().from(destinations).where(eq(destinations.id, id)).get())
