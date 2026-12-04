import type { MessageKey } from '#lib/i18n/index.ts'
import type { PinInput } from './daytrips.ts'
import type { Db } from './db/client.ts'
import type { Leg, Photo } from './db/schema.ts'
import type { DestinationInput } from './destinations.ts'
import type { HomeInput } from './homes.ts'
import type { LegInput, LngLat } from './legs.ts'
import type { PhotoInput } from './photos.ts'
import type { PingInput } from './pings.ts'
import type { Storage } from './storage/client.ts'
import type { Field, JournalInput, StopInput, TripInput } from './trips.ts'
import { Buffer } from 'node:buffer'
import { asc, eq } from 'drizzle-orm'
import { MODES } from '#lib/look.ts'
import { MAX_STATIONS, parseStations, stationChain } from '#lib/stations.ts'
import { addDayTripPin, dayTripBase } from './daytrips.ts'
import { legs, stops, trips } from './db/schema.ts'
import { createDestination, findDestination, planDestination, updateDestination } from './destinations.ts'
import { geocode, reverseGeocode } from './geocode.ts'
import { createHome, updateHome } from './homes.ts'
import { addLeg, legMode, replaceStretch, setLegRoute, updateLeg } from './legs.ts'
import { enqueue, enqueueDestination, enqueuePing, notifyTripPublished } from './notifications.ts'
import { addPhoto, orderByTakenAt } from './photos.ts'
import { createPing } from './pings.ts'
import { route } from './routing.ts'
import { addJournalEntry, addStop, choice, createTrip, optional, updateStop, updateTrip, ValidationError } from './trips.ts'

export interface NotifyOptions {
  // Off for a scripted backfill, so old trips don't email followers
  notify?: boolean
}

export interface GeocodeOptions {
  geocode?: typeof geocode
  reverseGeocode?: typeof reverseGeocode
  // The wait between lookups in a row, so a batch keeps to Nominatim's one request a second
  pause?: (ms: number) => Promise<void>
}

const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms))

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

// A leg's ends are looked up by name like a stop, but a leg can't be drawn without both, so an end the map can't find is
// an error that names it
async function placeLegEnds(input: LegInput, { geocode: find = geocode, pause = wait }: GeocodeOptions) {
  let asked = false
  for (const end of ['from', 'to'] as const) {
    const at = { lat: input[`${end}Lat`], lng: input[`${end}Lng`] }
    if (asked && blank(at.lat) && blank(at.lng))
      await pause(1000)

    const place = await locate(at, input[`${end}Name`], undefined, find)
    if (place === null) {
      throw new ValidationError('errors.legPlaceNotFound', {
        name: String(input[`${end}Name`]).trim(),
      })
    }

    asked ||= place !== undefined
    input[`${end}Lat`] = at.lat
    input[`${end}Lng`] = at.lng
  }
}

export interface RoutingOptions {
  route?: typeof route
}

// A leg by road follows the roads from its start through any points I dragged it through to its end. Anything else, or
// a road the service can't find a way along, has no path and draws straight between its ends
export async function routeLeg(db: Db, leg: Leg, { route: find = route }: RoutingOptions = {}) {
  const path = legMode(db, leg) === 'road'
    ? await find([
        [leg.fromLng, leg.fromLat],
        ...leg.via ?? [],
        [leg.toLng, leg.toLat],
      ])
    : null

  return setLegRoute(db, leg.id, { path }) ?? leg
}

export async function addLegCommand(db: Db, tripId: number, input: LegInput, options: GeocodeOptions & RoutingOptions = {}) {
  await placeLegEnds(input, options)
  return routeLeg(db, addLeg(db, tripId, input), options)
}

export async function updateLegCommand(db: Db, id: number, input: LegInput, options: GeocodeOptions & RoutingOptions = {}) {
  await placeLegEnds(input, options)
  const before = db.select().from(legs).where(eq(legs.id, id)).get()
  const leg = updateLeg(db, id, input)
  if (!leg)
    return undefined

  // Points I dragged the old route through would pull a route to new ends through places I never went
  const moved = before !== undefined && [
    before.fromLat,
    before.fromLng,
    before.toLat,
    before.toLng,
  ].join() !== [
    leg.fromLat,
    leg.fromLng,
    leg.toLat,
    leg.toLng,
  ].join()
  const placed = moved
    ? setLegRoute(db, leg.id, { via: null, path: leg.path }) ?? leg
    : leg
  return routeLeg(db, placed, options)
}

// The leg's ends and the points between them as I dragged them on the map, routed again along the roads
export async function dragLegCommand(db: Db, id: number, drag: { from: LngLat, to: LngLat, via: unknown }, options: RoutingOptions = {}) {
  const current = db.select().from(legs).where(eq(legs.id, id)).get()
  if (!current)
    return undefined

  const leg = updateLeg(db, id, {
    ...current,
    stopId: current.stopId ?? undefined,
    fromLng: drag.from[0],
    fromLat: drag.from[1],
    toLng: drag.to[0],
    toLat: drag.to[1],
  })
  const placed = leg && setLegRoute(db, leg.id, { via: drag.via, path: leg.path })
  return placed && routeLeg(db, placed, options)
}

export interface StationsInput {
  stations: Field
  mode?: Field
}

// The way into a stop as the stations I passed through, each looked up by name and joined into a chain of legs from the
// stop before. It replaces the legs the way in had. One station the map can't find fails the lot, so a typo never
// quietly draws a straight line past it
export async function setStationsCommand(db: Db, tripId: number, stopId: number, input: StationsInput, { geocode: find = geocode, pause = wait, route: router = route }: GeocodeOptions & RoutingOptions = {}) {
  const itinerary = db.select().from(stops).where(eq(stops.tripId, tripId)).orderBy(asc(stops.position)).all()
  const index = itinerary.findIndex(stop => stop.id === stopId)
  if (index < 0)
    throw new ValidationError('errors.invalidStop')
  if (index === 0)
    throw new ValidationError('errors.stationsNeedStopBefore')

  const before = itinerary[index - 1]
  const stop = itinerary[index]
  if (before.lat === null || before.lng === null || stop.lat === null || stop.lng === null)
    throw new ValidationError('errors.stationsNeedPlacedStops')

  const names = parseStations(input.stations)
  if (names.length > MAX_STATIONS)
    throw new ValidationError('errors.tooManyStations', { count: MAX_STATIONS })

  // Checked before the lookups, so a bad mode doesn't cost a second a station first
  const trip = db.select({ mode: trips.mode }).from(trips).where(eq(trips.id, tripId)).get()
  const mode = choice(input.mode, MODES, 'errors.invalidMode') ?? stop.arrivedBy ?? trip?.mode ?? null

  const stations = []
  for (const [count, name] of names.entries()) {
    if (count)
      await pause(1000)

    const place = await find(name)
    if (!place)
      throw new ValidationError('errors.stationNotFound', { name })
    stations.push({ name, lat: place.lat, lng: place.lng })
  }

  const from = { name: before.name, lat: before.lat, lng: before.lng }
  const to = { name: stop.name, lat: stop.lat, lng: stop.lng }
  // A bus through the towns follows the roads between each of them. A train's stations are already the way it went
  const chain = replaceStretch(db, tripId, 'arrive', stopId, stationChain(from, stations, to, mode))
  const routed = []
  for (const leg of chain)
    routed.push(await routeLeg(db, leg, { route: router }))
  return routed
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
