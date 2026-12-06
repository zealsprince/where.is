import type { MessageKey } from '#lib/i18n/index.ts'
import type { Ladder, Station } from '#lib/stations.ts'
import type { DayTripInput, PinInput } from './daytrips.ts'
import type { Db } from './db/client.ts'
import type { Leg, Photo, Stop } from './db/schema.ts'
import type { DestinationInput } from './destinations.ts'
import type { HomeInput } from './homes.ts'
import type { LegInput } from './legs.ts'
import type { PhotoInput } from './photos.ts'
import type { PingInput } from './pings.ts'
import type { Storage } from './storage/client.ts'
import type { Field, JournalInput, StopInput, TripInput } from './trips.ts'
import { Buffer } from 'node:buffer'
import { asc, eq } from 'drizzle-orm'
import { MODES, profileOf } from '#lib/look.ts'
import { ladderChain, MAX_STATIONS } from '#lib/stations.ts'
import { addDayTrip, addDayTripPin, dayTripBase, dayTripCourse, dayTripIdsAt, dayTripOfPin, deleteDayTripPin, moveDayTripPin, setDayTripPath, updateDayTrip, updateDayTripPin } from './daytrips.ts'
import { legs, stops, trips } from './db/schema.ts'
import { createDestination, findDestination, planDestination, updateDestination } from './destinations.ts'
import { geocode, reverseGeocode } from './geocode.ts'
import { createHome, updateHome } from './homes.ts'
import { addLeg, legMode, legsOf, lngLats, replaceStretch, SEGMENTS, setLegRoute, trackLine, updateLeg } from './legs.ts'
import { enqueue, enqueueDestination, enqueuePing, notifyTripPublished } from './notifications.ts'
import { addPhoto, orderByTakenAt } from './photos.ts'
import { attachPings, createPing, pingsById, stopsFromPings } from './pings.ts'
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
export async function updateStopCommand(db: Db, id: number, input: StopInput, { geocode: find = geocode, ...options }: GeocodeOptions & RoutingOptions = {}) {
  const place = await locate(input, input.name, input.country, find)
  if (place && blank(input.country))
    input.country = place.country ?? ''

  const before = db.select({ lat: stops.lat, lng: stops.lng }).from(stops).where(eq(stops.id, id)).get()
  const stop = updateStop(db, id, input)

  // A day trip's loop starts and ends at its base, so a base that moved takes its loops with it
  if (stop && before && (before.lat !== stop.lat || before.lng !== stop.lng)) {
    for (const dayTripId of dayTripIdsAt(db, id))
      await routeDayTrip(db, dayTripId, options)
  }

  return {
    stop,
    geocodeFailed: place === null,
  }
}

// A day trip by road follows the roads, and one on foot the trails, out from its base through the pins in order and
// back. Anything else, or a way the service can't find, has no path and draws straight from pin to pin
export async function routeDayTrip(db: Db, dayTripId: number, { route: find = route }: RoutingOptions = {}) {
  const course = dayTripCourse(db, dayTripId)
  if (!course)
    return undefined

  const profile = profileOf(course.mode)
  const { lat, lng } = course.base
  const placed = lat !== null && lng !== null
  const home: [number, number] = [lng ?? 0, lat ?? 0]
  const path = profile && placed && course.pins.length
    ? await find([
        home,
        ...course.pins.map(({ lat, lng }): [number, number] => [lng, lat]),
        home,
      ], { profile })
    : null

  return setDayTripPath(db, dayTripId, path)
}

export async function addDayTripCommand(db: Db, stopId: number, input: DayTripInput, options: RoutingOptions = {}) {
  const dayTrip = addDayTrip(db, stopId, input)
  return dayTrip && await routeDayTrip(db, dayTrip.id, options)
}

export async function updateDayTripCommand(db: Db, id: number, input: DayTripInput, options: RoutingOptions = {}) {
  const dayTrip = updateDayTrip(db, id, input)
  return dayTrip && await routeDayTrip(db, id, options)
}

// Pins get looked up next to their base stop. Left blank, addDayTripPin turns the missing coordinates into errors.pinNeedsCoordinates
export async function addDayTripPinCommand(db: Db, dayTripId: number, input: PinInput, { geocode: find = geocode, ...options }: GeocodeOptions & RoutingOptions = {}) {
  const base = dayTripBase(db, dayTripId)
  const place = await locate(input, input.name, base?.country, find)
  const pin = addDayTripPin(db, dayTripId, input)
  if (pin)
    await routeDayTrip(db, dayTripId, options)

  return {
    pin,
    geocodeFailed: place === null,
  }
}

export async function updateDayTripPinCommand(db: Db, id: number, input: PinInput, options: RoutingOptions = {}) {
  const pin = updateDayTripPin(db, id, input)
  if (pin)
    await routeDayTrip(db, pin.dayTripId, options)
  return pin
}

export async function deleteDayTripPinCommand(db: Db, id: number, options: RoutingOptions = {}) {
  const dayTripId = dayTripOfPin(db, id)
  const deleted = deleteDayTripPin(db, id)
  if (deleted && dayTripId)
    await routeDayTrip(db, dayTripId, options)
  return deleted
}

export async function moveDayTripPinCommand(db: Db, id: number, direction: 'up' | 'down', options: RoutingOptions = {}) {
  const moved = moveDayTripPin(db, id, direction)
  const dayTripId = moved && dayTripOfPin(db, id)
  if (dayTripId)
    await routeDayTrip(db, dayTripId, options)
  return moved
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

// A leg by road follows the roads, and one on foot the trails, from its start through any points I dragged it through
// to its end. Anything else, or a way the service can't find, has no path and draws straight between its ends. A track
// I recorded is already the way I went
export async function routeLeg(db: Db, leg: Leg, { route: find = route }: RoutingOptions = {}) {
  if (leg.recorded)
    return leg

  const profile = profileOf(legMode(db, leg))
  const path = profile
    ? await find([
        [leg.fromLng, leg.fromLat],
        ...leg.via ?? [],
        [leg.toLng, leg.toLat],
      ], { profile })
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

export interface StretchInput extends Ladder {
  segment: Field
  stopId?: Field | number
}

// A stretch of travel as the rungs I passed through, joined into legs in place of the ones it had. The stops it runs
// between stay where the itinerary has them, whatever the form sent. A place I typed in is looked up by name, and one the
// map can't find fails the lot, so a typo never quietly draws a straight line past it. One I dropped on the map is named
// from where it lies
export async function setStretchCommand(db: Db, tripId: number, input: StretchInput, { geocode: find = geocode, reverseGeocode: name = reverseGeocode, pause = wait, route: router = route }: GeocodeOptions & RoutingOptions = {}) {
  const segment = choice(input.segment, SEGMENTS, 'errors.invalidSegment')
  if (!segment)
    throw new ValidationError('errors.invalidSegment')

  const itinerary = db.select().from(stops).where(eq(stops.tripId, tripId)).orderBy(asc(stops.position)).all()
  const trip = db.select({ mode: trips.mode }).from(trips).where(eq(trips.id, tripId)).get()
  if (!trip || !itinerary.length)
    throw new ValidationError('errors.invalidStop')

  const placed = (stop: Stop): Station => {
    if (stop.lat === null || stop.lng === null)
      throw new ValidationError('errors.stationsNeedPlacedStops')
    return { name: stop.name, lat: stop.lat, lng: stop.lng }
  }

  // The way out ends at the first stop and the way home starts at the last. A way in runs between two stops
  let first: Station | null = null
  let last: Station | null = null
  let stopId: number | null = null
  let fallback = trip.mode
  if (segment === 'arrive') {
    const index = itinerary.findIndex(stop => stop.id === Number(input.stopId))
    if (index < 0)
      throw new ValidationError('errors.invalidStop')
    if (index === 0)
      throw new ValidationError('errors.stationsNeedStopBefore')

    first = placed(itinerary[index - 1])
    last = placed(itinerary[index])
    stopId = itinerary[index].id
    fallback = itinerary[index].arrivedBy ?? trip.mode
  }
  else if (segment === 'out') {
    last = placed(itinerary[0])
  }
  else {
    first = placed(itinerary.at(-1)!)
  }

  if (input.places.length - 2 > MAX_STATIONS)
    throw new ValidationError('errors.tooManyStations', { count: MAX_STATIONS })

  // Checked before the lookups, so a bad mode or bend doesn't cost a second a place first
  const modes = input.legs.map(leg => choice(leg.mode, MODES, 'errors.invalidMode') ?? fallback)
  const bends = input.legs.map(leg => lngLats(leg.via) ?? [])
  const tracks = input.legs.map(leg => trackLine(leg.track))

  const points: Station[] = []
  let lookups = 0
  for (const [index, place] of input.places.entries()) {
    const fixed = index === 0
      ? first
      : index === input.places.length - 1
        ? last
        : null
    if (fixed) {
      points.push(fixed)
      continue
    }

    if (place.lat !== null && place.lng !== null) {
      if (place.name) {
        points.push({ name: place.name, lat: place.lat, lng: place.lng })
        continue
      }

      if (lookups++)
        await pause(1000)
      const named = await name(place.lat, place.lng)
      points.push({ name: named?.place ?? `${place.lat.toFixed(3)}, ${place.lng.toFixed(3)}`, lat: place.lat, lng: place.lng })
      continue
    }

    if (!place.name)
      throw new ValidationError('errors.nameRequired')
    if (lookups++)
      await pause(1000)
    const found = await find(place.name)
    if (!found)
      throw new ValidationError('errors.stationNotFound', { name: place.name })
    points.push({ name: place.name, lat: found.lat, lng: found.lng })
  }

  const before = new Map(legsOf(db, [tripId])
    .filter(leg => leg.segment === segment && leg.stopId === stopId)
    .map(leg => [leg.id, leg]))
  const chain = replaceStretch(db, tripId, segment, stopId, ladderChain(points, input.legs.map((leg, index) => ({ ...leg, mode: modes[index] }))))

  // A leg whose ends, mode and bends didn't change keeps the roads it found, without asking the routing service again.
  // A recorded track is where I actually went, so it stays through a new mode or a nudged end
  const saved = []
  for (const [index, leg] of chain.entries()) {
    const track = tracks[index]
    if (track) {
      saved.push(setLegRoute(db, leg.id, {
        via: null,
        path: track,
        recorded: true,
        ascent: input.legs[index].ascent,
      }) ?? leg)
      continue
    }

    const old = before.get(input.legs[index].id ?? -1)
    const via = bends[index]
    const same = old && (old.recorded || (
      old.mode === leg.mode
      && old.fromLat === leg.fromLat
      && old.fromLng === leg.fromLng
      && old.toLat === leg.toLat
      && old.toLng === leg.toLng
      && JSON.stringify(old.via ?? []) === JSON.stringify(via)
    ))
    if (same) {
      saved.push(setLegRoute(db, leg.id, {
        via: old.via,
        path: old.path,
        recorded: old.recorded,
        ascent: old.ascent,
      }) ?? leg)
      continue
    }

    const bent = setLegRoute(db, leg.id, {
      via: via.length
        ? via
        : null,
      path: null,
    }) ?? leg
    saved.push(await routeLeg(db, bent, { route: router }))
  }
  return saved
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

// A trip laid out from check-ins I made along the way: a stop for each place, dated by the check-ins, and each
// check-in handed to its stop. Made quietly, since a trip built after the fact isn't news until I say so
export function buildTripFromPingsCommand(db: Db, ids: readonly number[], input: Pick<TripInput, 'title' | 'visibility'>) {
  const planned = stopsFromPings(pingsById(db, ids))
  if (!planned.length)
    throw new ValidationError('errors.pingsRequired')

  // The title is checked here, before any stop is written
  const trip = createTripCommand(db, {
    ...input,
    startDate: planned[0].arriveOn,
    endDate: planned.at(-1)!.departOn,
  }, { notify: false })

  for (const { pingIds, ...stop } of planned)
    attachPings(db, pingIds, trip.id, addStop(db, trip.id, stop).id)

  return trip
}

// Left blank, createPing turns the missing coordinates into errors.pingNeedsCoordinates
// A check-in from my phone, or a place I picked off the map, is coordinates with no name. The name comes off the
// map, and the country with it when I didn't give one. Null leaves the name as it was
async function nameFromMap(input: { lat?: Field | number, lng?: Field | number, country?: Field }, name?: typeof reverseGeocode) {
  if (blank(input.lat) || blank(input.lng))
    return null

  const named = await (name ?? reverseGeocode)(Number(input.lat), Number(input.lng))
  if (named && blank(input.country))
    input.country = named.country ?? ''
  return named?.place ?? ''
}

export async function createPingCommand(db: Db, input: PingInput, { notify = true, geocode: find = geocode, reverseGeocode: name = reverseGeocode }: NotifyOptions & GeocodeOptions = {}) {
  if (blank(input.place))
    input.place = await nameFromMap(input, name) ?? input.place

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

export async function createDestinationCommand(db: Db, input: DestinationInput, { geocode: find = geocode, reverseGeocode: name }: GeocodeOptions = {}) {
  if (blank(input.name))
    input.name = await nameFromMap(input, name) ?? input.name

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
