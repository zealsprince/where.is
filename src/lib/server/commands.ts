import type { MessageKey } from '#lib/i18n/index.ts'
import type { PinInput } from './daytrips.ts'
import type { Db } from './db/client.ts'
import type { PhotoInput } from './photos.ts'
import type { PingInput } from './pings.ts'
import type { Storage } from './storage/client.ts'
import type { Field, JournalInput, StopInput, TripInput } from './trips.ts'
import { Buffer } from 'node:buffer'
import { eq } from 'drizzle-orm'
import { addDayTripPin, dayTripBase } from './daytrips.ts'
import { trips } from './db/schema.ts'
import { geocode } from './geocode.ts'
import { enqueue, enqueuePing, notifyTripPublished } from './notifications.ts'
import { addPhoto } from './photos.ts'
import { createPing } from './pings.ts'
import { addJournalEntry, addStop, createTrip, updateTrip, ValidationError } from './trips.ts'

export interface NotifyOptions {
  // Off for a scripted backfill, so old trips don't email followers
  notify?: boolean
}

export interface GeocodeOptions {
  geocode?: typeof geocode
}

export type PhotoUpload = Pick<File, 'name' | 'type' | 'arrayBuffer'>

export interface PhotoFailure {
  name: string
  key: MessageKey
}

function blank(value: Field | number) {
  return value === null || value === undefined || String(value).trim() === ''
}

// Undefined when there was nothing to look up, null when the lookup found nothing. I fill the found
// coordinates into input itself, so a form that fails validation afterwards comes back with them
async function locate(input: { lat?: Field | number, lng?: Field | number }, name: Field, near: Field, find: typeof geocode) {
  if (blank(name) || !blank(input.lat) || !blank(input.lng))
    return undefined

  const place = await find([name, near].map(part => (part ?? '').trim()).filter(Boolean).join(', '))
  if (place) {
    input.lat = String(place.lat)
    input.lng = String(place.lng)
  }
  return place
}

export function createTripCommand(db: Db, input: TripInput, { notify = true }: NotifyOptions = {}) {
  const trip = createTrip(db, input)

  if (notify)
    notifyTripPublished(db, trip)
  return trip
}

export function updateTripCommand(db: Db, id: number, input: TripInput, { notify = true }: NotifyOptions = {}) {
  const before = db.select({ visibility: trips.visibility }).from(trips).where(eq(trips.id, id)).get()
  const trip = updateTrip(db, id, input)

  if (notify && before?.visibility === 'private' && trip)
    notifyTripPublished(db, trip)
  return trip
}

export async function addStopCommand(db: Db, tripId: number, input: StopInput, { geocode: find = geocode }: GeocodeOptions = {}) {
  const place = await locate(input, input.name, input.country, find)
  if (place && blank(input.country))
    input.country = place.country ?? ''

  return {
    stop: addStop(db, tripId, input),
    geocodeFailed: place === null,
  }
}

// Pins get looked up next to their base stop. Left blank, addDayTripPin turns the missing coordinates into errors.pinNeedsCoordinates
export async function addDayTripPinCommand(db: Db, dayTripId: number, input: PinInput, { geocode: find = geocode }: GeocodeOptions = {}) {
  const base = dayTripBase(db, dayTripId)
  const place = await locate(input, input.name, base?.country, find)

  return {
    pin: addDayTripPin(db, dayTripId, input),
    geocodeFailed: place === null,
  }
}

export function addJournalEntryCommand(db: Db, tripId: number, input: JournalInput, { notify = true }: NotifyOptions = {}) {
  const entry = addJournalEntry(db, tripId, input)

  if (notify)
    enqueue(db, { kind: 'journal', tripId, refId: entry.id })
  return entry
}

// Each file is read only when its turn comes, so a big batch never sits in memory twice
export async function addPhotosCommand(db: Db, storage: Storage, tripId: number, files: PhotoUpload[], input: PhotoInput = {}, { notify = true }: NotifyOptions = {}) {
  let added = 0
  const failures: PhotoFailure[] = []

  for (const file of files) {
    try {
      await addPhoto(db, storage, tripId, {
        buffer: Buffer.from(await file.arrayBuffer()),
        type: file.type,
        name: file.name,
      }, input)
      added++
    }
    catch (error) {
      if (!(error instanceof ValidationError))
        throw error
      failures.push({ name: file.name, key: error.key })
    }
  }

  if (notify && added)
    enqueue(db, { kind: 'photos', tripId, count: added })
  return { added, failures }
}

// Left blank, createPing turns the missing coordinates into errors.pingNeedsCoordinates
export async function createPingCommand(db: Db, input: PingInput, { notify = true, geocode: find = geocode }: NotifyOptions & GeocodeOptions = {}) {
  const place = await locate(input, input.place, input.country, find)
  if (place && blank(input.country))
    input.country = place.country ?? ''

  const ping = createPing(db, input)

  if (notify)
    enqueuePing(db, ping)
  return { ping, geocodeFailed: place === null }
}
