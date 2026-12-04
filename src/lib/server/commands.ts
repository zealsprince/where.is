import type { MessageKey } from '#lib/i18n/index.ts'
import type { PinInput } from './daytrips.ts'
import type { Db } from './db/client.ts'
import type { Photo } from './db/schema.ts'
import type { DestinationInput } from './destinations.ts'
import type { HomeInput } from './homes.ts'
import type { PhotoInput } from './photos.ts'
import type { PingInput } from './pings.ts'
import type { Storage } from './storage/client.ts'
import type { Field, JournalInput, StopInput, TripInput } from './trips.ts'
import { Buffer } from 'node:buffer'
import { eq } from 'drizzle-orm'
import { addDayTripPin, dayTripBase } from './daytrips.ts'
import { trips } from './db/schema.ts'
import { createDestination, findDestination, planDestination, updateDestination } from './destinations.ts'
import { geocode, reverseGeocode } from './geocode.ts'
import { createHome, updateHome } from './homes.ts'
import { enqueue, enqueueDestination, enqueuePing, notifyTripPublished } from './notifications.ts'
import { addPhoto, orderByTakenAt } from './photos.ts'
import { createPing } from './pings.ts'
import { addJournalEntry, addStop, createTrip, optional, updateStop, updateTrip, ValidationError } from './trips.ts'

export interface NotifyOptions {
  // Off for a scripted backfill, so old trips don't email followers
  notify?: boolean
}

export interface GeocodeOptions {
  geocode?: typeof geocode
  reverseGeocode?: typeof reverseGeocode
}

export type PhotoUpload = Pick<File, 'name' | 'type' | 'arrayBuffer'>

export interface PhotoFailure {
  name: string
  key: MessageKey
}

// Either a trip I already have, or a new one that gets a single stop at the destination
export type PlanTarget = { tripId: number } | { trip: TripInput }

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

// Same lookup as adding one, so clearing a stop's coordinates looks it up again by name
export async function updateStopCommand(db: Db, id: number, input: StopInput, { geocode: find = geocode }: GeocodeOptions = {}) {
  const place = await locate(input, input.name, input.country, find)
  if (place && blank(input.country))
    input.country = place.country ?? ''

  return {
    stop: updateStop(db, id, input),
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
  const added: Photo[] = []
  const failures: PhotoFailure[] = []

  for (const file of files) {
    try {
      added.push(await addPhoto(db, storage, tripId, {
        buffer: Buffer.from(await file.arrayBuffer()),
        type: file.type,
        name: file.name,
      }, input))
    }
    catch (error) {
      if (!(error instanceof ValidationError))
        throw error
      failures.push({ name: file.name, key: error.key })
    }
  }

  orderByTakenAt(db, added)

  // Followers hear about the photos they can go and look at. One kept private isn't news to anyone but me
  const shown = added.filter(photo => photo.visibility !== 'private').length
  if (notify && shown)
    enqueue(db, { kind: 'photos', tripId, count: shown })
  return { added: added.length, failures }
}

// Left blank, createPing turns the missing coordinates into errors.pingNeedsCoordinates
export async function createPingCommand(db: Db, input: PingInput, { notify = true, geocode: find = geocode, reverseGeocode: name = reverseGeocode }: NotifyOptions & GeocodeOptions = {}) {
  // A check-in from my phone is coordinates with no name, so the name comes off the map
  if (blank(input.place) && !blank(input.lat) && !blank(input.lng)) {
    const named = await name(Number(input.lat), Number(input.lng))

    input.place = named?.place ?? ''
    if (named && blank(input.country))
      input.country = named.country ?? ''
  }

  const place = await locate(input, input.place, input.country, find)
  if (place && blank(input.country))
    input.country = place.country ?? ''

  const ping = createPing(db, input)

  if (notify)
    enqueuePing(db, ping)
  return { ping, geocodeFailed: place === null }
}

// Without coordinates a destination or a home is saved anyway, like a stop, and geocodeFailed says so
async function locatePlace(input: Pick<DestinationInput, 'name' | 'country' | 'lat' | 'lng'>, find: typeof geocode) {
  const place = await locate(input, input.name, input.country, find)
  if (place && blank(input.country))
    input.country = place.country ?? ''

  return place
}

export async function createDestinationCommand(db: Db, input: DestinationInput, { geocode: find = geocode }: GeocodeOptions = {}) {
  const place = await locatePlace(input, find)

  return {
    destination: createDestination(db, input),
    geocodeFailed: place === null,
  }
}

export async function updateDestinationCommand(db: Db, id: number, input: DestinationInput, { geocode: find = geocode }: GeocodeOptions = {}) {
  const place = await locatePlace(input, find)

  return {
    destination: updateDestination(db, id, input),
    geocodeFailed: place === null,
  }
}

export async function createHomeCommand(db: Db, input: HomeInput, { geocode: find = geocode }: GeocodeOptions = {}) {
  const place = await locatePlace(input, find)

  return {
    home: createHome(db, input),
    geocodeFailed: place === null,
  }
}

export async function updateHomeCommand(db: Db, id: number, input: HomeInput, { geocode: find = geocode }: GeocodeOptions = {}) {
  const place = await locatePlace(input, find)

  return {
    home: updateHome(db, id, input),
    geocodeFailed: place === null,
  }
}

// The new trip is created quietly and announced only once its stop is in and the destination points at it,
// so followers never get a link to an empty trip
export async function planDestinationCommand(db: Db, id: number, target: PlanTarget, { notify = true, geocode: find = geocode }: NotifyOptions & GeocodeOptions = {}) {
  const destination = findDestination(db, id)
  if (!destination)
    return undefined

  if ('tripId' in target) {
    const planned = planDestination(db, id, target.tripId)!
    const trip = db.select().from(trips).where(eq(trips.id, target.tripId)).get()!

    if (notify)
      enqueueDestination(db, planned)
    return { destination: planned, trip, geocodeFailed: false }
  }

  const trip = createTripCommand(db, {
    ...target.trip,
    title: optional(target.trip.title) ?? destination.name,
  }, { notify: false })
  const { geocodeFailed } = await addStopCommand(db, trip.id, {
    name: destination.name,
    country: destination.country,
    lat: destination.lat,
    lng: destination.lng,
  }, { geocode: find })
  const planned = planDestination(db, id, trip.id)!

  if (notify) {
    notifyTripPublished(db, trip)
    enqueueDestination(db, planned)
  }
  return { destination: planned, trip, geocodeFailed }
}
