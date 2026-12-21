import type { MessageKey } from '#lib/i18n/index.ts'
import type { Ladder, Station } from '#lib/stations.ts'
import type { DayTripInput, PinInput } from './daytrips.ts'
import type { Db } from './db/client.ts'
import type { Leg, Photo, Stop } from './db/schema.ts'
import type { DestinationInput } from './destinations.ts'
import type { HomeInput } from './homes.ts'
import type { PhotoInput } from './photos.ts'
import type { Actor } from './policy.ts'
import type { Storage } from './storage/client.ts'
import type { Field, JournalInput, StopInput, TripInput } from './trips.ts'
import { Buffer } from 'node:buffer'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { MODES, profileOf } from '#lib/look.ts'
import { ladderChain, MAX_STATIONS } from '#lib/stations.ts'
import { addDayTrip, addDayTripPin, dayTripBase, dayTripCourse, dayTripIdsAt, dayTripOfPin, deleteDayTripPin, moveDayTripPin, setDayTripPath, updateDayTrip, updateDayTripPin } from './daytrips.ts'
import { dayTrips, photos, stops, trips } from './db/schema.ts'
import { createDestination, findDestination, planDestination, updateDestination } from './destinations.ts'
import { geocode, reverseGeocode } from './geocode.ts'
import { createHome, updateHome } from './homes.ts'
import { legMode, legsOf, lngLats, replaceStretch, SEGMENTS, setLegRoute, trackLine, tripDayTripId } from './legs.ts'
import { enqueue, enqueueDestination, notifyTripPublished } from './notifications.ts'
import { addPhoto, orderByTakenAt, placePhotos } from './photos.ts'
import { legsHiddenIn, stopsEditableBy, tripsEditableBy } from './policy.ts'
import { route } from './routing.ts'
import { addJournalEntry, addStop, choice, createTrip, editableTrip, optional, ownTrip, updateStop, updateTrip, ValidationError } from './trips.ts'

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

export async function createTripCommand(db: Db, owner: Actor, input: TripInput, { notify = true }: NotifyOptions = {}) {
  const trip = await createTrip(db, owner, input)

  if (notify)
    await notifyTripPublished(db, trip)
  return trip
}

export async function updateTripCommand(db: Db, actor: Actor, id: number, input: TripInput, { notify = true }: NotifyOptions = {}) {
  const [before] = await db.select({ visibility: trips.visibility }).from(trips).where(and(eq(trips.id, id), tripsEditableBy(actor)))
  const trip = await updateTrip(db, actor, id, input)

  if (notify && before?.visibility === 'private' && trip)
    await notifyTripPublished(db, trip)
  return trip
}

// The lookup is the slow part, so the trip is asked about first and nobody else's trip costs a lookup
export async function addStopCommand(db: Db, actor: Actor, tripId: number, input: StopInput, { geocode: find = geocode }: GeocodeOptions = {}) {
  if (!await editableTrip(db, actor, tripId))
    return { stop: undefined, geocodeFailed: false }

  const place = await locate(input, input.name, input.country, find)
  if (place && blank(input.country))
    input.country = place.country ?? ''

  return {
    stop: await addStop(db, actor, tripId, input),
    geocodeFailed: place === null,
  }
}

// Same lookup as adding one, so clearing a stop's coordinates looks it up again by name
export async function updateStopCommand(db: Db, actor: Actor, id: number, input: StopInput, { geocode: find = geocode, ...options }: GeocodeOptions & RoutingOptions = {}) {
  const [before] = await db.select({ lat: stops.lat, lng: stops.lng }).from(stops).where(and(eq(stops.id, id), stopsEditableBy(actor)))
  if (!before)
    return { stop: undefined, geocodeFailed: false }

  const place = await locate(input, input.name, input.country, find)
  if (place && blank(input.country))
    input.country = place.country ?? ''

  const stop = await updateStop(db, actor, id, input)

  // A day trip's loop starts and ends at its base, so a base that moved takes its loops with it
  if (stop && (before.lat !== stop.lat || before.lng !== stop.lng)) {
    for (const dayTripId of await dayTripIdsAt(db, id))
      await routeDayTrip(db, actor, dayTripId, options)
  }

  return {
    stop,
    geocodeFailed: place === null,
  }
}

// A day trip by road follows the roads, and one on foot the trails, out from its base through the pins in order and
// back. Anything else, or a way the service can't find, has no path and draws straight from pin to pin
export async function routeDayTrip(db: Db, actor: Actor, dayTripId: number, { route: find = route }: RoutingOptions = {}) {
  const course = await dayTripCourse(db, dayTripId, actor)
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

  return setDayTripPath(db, actor, dayTripId, path)
}

export async function addDayTripCommand(db: Db, actor: Actor, stopId: number, input: DayTripInput, options: RoutingOptions = {}) {
  const dayTrip = await addDayTrip(db, actor, stopId, input)
  return dayTrip && await routeDayTrip(db, actor, dayTrip.id, options)
}

export async function updateDayTripCommand(db: Db, actor: Actor, id: number, input: DayTripInput, options: RoutingOptions = {}) {
  const dayTrip = await updateDayTrip(db, actor, id, input)
  return dayTrip && await routeDayTrip(db, actor, id, options)
}

// Pins get looked up next to their base stop. Left blank, addDayTripPin turns the missing coordinates into errors.pinNeedsCoordinates
export async function addDayTripPinCommand(db: Db, actor: Actor, dayTripId: number, input: PinInput, { geocode: find = geocode, ...options }: GeocodeOptions & RoutingOptions = {}) {
  const base = await dayTripBase(db, dayTripId, actor)
  if (!base)
    return { pin: undefined, geocodeFailed: false }

  const place = await locate(input, input.name, base.country, find)
  const pin = await addDayTripPin(db, actor, dayTripId, input)
  if (pin)
    await routeDayTrip(db, actor, dayTripId, options)

  return {
    pin,
    geocodeFailed: place === null,
  }
}

export async function updateDayTripPinCommand(db: Db, actor: Actor, id: number, input: PinInput, options: RoutingOptions = {}) {
  const pin = await updateDayTripPin(db, actor, id, input)
  if (pin)
    await routeDayTrip(db, actor, pin.dayTripId, options)
  return pin
}

export async function deleteDayTripPinCommand(db: Db, actor: Actor, id: number, options: RoutingOptions = {}) {
  const dayTripId = await dayTripOfPin(db, id)
  const deleted = await deleteDayTripPin(db, actor, id)
  if (deleted && dayTripId)
    await routeDayTrip(db, actor, dayTripId, options)
  return deleted
}

export async function moveDayTripPinCommand(db: Db, actor: Actor, id: number, direction: 'up' | 'down', options: RoutingOptions = {}) {
  const moved = await moveDayTripPin(db, actor, id, direction)
  const dayTripId = moved && await dayTripOfPin(db, id)
  if (dayTripId)
    await routeDayTrip(db, actor, dayTripId, options)
  return moved
}

export interface RoutingOptions {
  route?: typeof route
}

// A leg by road follows the roads, and one on foot the trails, from its start through any points I dragged it through
// to its end. Anything else, or a way the service can't find, has no path and draws straight between its ends. A track
// I recorded is already the way I went
export async function routeLeg(db: Db, actor: Actor, leg: Leg, { route: find = route }: RoutingOptions = {}) {
  if (leg.recorded)
    return leg

  const profile = profileOf(await legMode(db, leg))
  const path = profile
    ? await find([
        [leg.fromLng, leg.fromLat],
        ...leg.via ?? [],
        [leg.toLng, leg.toLat],
      ], { profile })
    : null

  return await setLegRoute(db, actor, leg.id, { path }) ?? leg
}

export interface StretchInput extends Ladder {
  segment: Field
  stopId?: Field | number
  dayTripId?: Field | number
}

// A stretch of travel as the rungs I passed through, joined into legs in place of the ones it had. The stops it runs
// between stay where the itinerary has them, whatever the form sent. A place I typed in is looked up by name, and one the
// map can't find fails the lot, so a typo never quietly draws a straight line past it. One I dropped on the map is named
// from where it lies
export async function setStretchCommand(db: Db, actor: Actor, tripId: number, input: StretchInput, { geocode: find = geocode, reverseGeocode: name = reverseGeocode, pause = wait, route: router = route }: GeocodeOptions & RoutingOptions = {}) {
  const segment = choice(input.segment, SEGMENTS, 'errors.invalidSegment')
  if (!segment)
    throw new ValidationError('errors.invalidSegment')

  // Asked before the itinerary is read or anything is looked up, so another's trip reads the same as one that isn't there
  const trip = await editableTrip(db, actor, tripId)
  const itinerary = trip
    ? await db.select().from(stops).where(eq(stops.tripId, tripId)).orderBy(asc(stops.position))
    : []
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
  let dayTripId: number | null = null
  let fallback = trip.mode
  if (segment === 'day') {
    // A day trip sets out from wherever I say and ends wherever I say, so neither end is held in place
    dayTripId = await tripDayTripId(db, tripId, input.dayTripId)
    if (dayTripId === null)
      throw new ValidationError('errors.invalidDayTrip')

    const [dayTrip] = await db.select({ mode: dayTrips.mode }).from(dayTrips).where(eq(dayTrips.id, dayTripId))
    fallback = dayTrip?.mode ?? 'road'
  }
  else if (segment === 'arrive') {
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
  else if (segment === 'back') {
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

  // Only legs the actor may see can lend a new leg their roads. A hidden one named by its id would hand its path over
  const hidden = await legsHiddenIn(db, actor, tripId)
  const before = new Map((await legsOf(db, [tripId]))
    .filter(leg => leg.segment === segment && leg.stopId === stopId && leg.dayTripId === dayTripId && !hidden.has(leg.id))
    .map(leg => [leg.id, leg]))
  const chain = await replaceStretch(db, actor, tripId, segment, segment === 'day'
    ? dayTripId
    : stopId, ladderChain(points, input.legs.map((leg, index) => ({ ...leg, mode: modes[index] }))))

  if (!chain)
    throw new ValidationError('errors.invalidStop')

  // A leg whose ends, mode and bends didn't change keeps the roads it found, without asking the routing service again.
  // A recorded track is where I actually went, so it stays through a new mode or a nudged end
  const saved = []
  for (const [index, leg] of chain.entries()) {
    const track = tracks[index]
    if (track) {
      saved.push(await setLegRoute(db, actor, leg.id, {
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
      saved.push(await setLegRoute(db, actor, leg.id, {
        via: old.via,
        path: old.path,
        recorded: old.recorded,
        ascent: old.ascent,
      }) ?? leg)
      continue
    }

    const bent = await setLegRoute(db, actor, leg.id, {
      via: via.length
        ? via
        : null,
      path: null,
    }) ?? leg
    saved.push(await routeLeg(db, actor, bent, { route: router }))
  }
  return saved
}

export async function addJournalEntryCommand(db: Db, actor: Actor, tripId: number, input: JournalInput, { notify = true }: NotifyOptions = {}) {
  const entry = await addJournalEntry(db, actor, tripId, input)

  if (entry && notify) {
    await enqueue(db, {
      kind: 'journal',
      tripId,
      refId: entry.id,
      by: actor.id,
    })
  }
  return entry
}

// Each file is read only when its turn comes, so a big batch never sits in memory twice
// Undefined for a trip that isn't the actor's, before any file is read
// With before, the new photos go in ahead of that one, oldest first, in place of the end of the trip
export async function addPhotosCommand(db: Db, actor: Actor, storage: Storage, tripId: number, files: PhotoUpload[], input: PhotoInput = {}, { notify = true, before = null }: NotifyOptions & { before?: number | null } = {}) {
  if (!await editableTrip(db, actor, tripId))
    return undefined

  const added: Photo[] = []
  const failures: PhotoFailure[] = []

  for (const file of files) {
    try {
      const photo = await addPhoto(db, actor, storage, tripId, {
        buffer: Buffer.from(await file.arrayBuffer()),
        type: file.type,
        name: file.name,
      }, input)
      if (photo)
        added.push(photo)
    }
    catch (error) {
      if (!(error instanceof ValidationError))
        throw error
      failures.push({ name: file.name, key: error.key })
    }
  }

  await orderByTakenAt(db, actor, added)
  if (before !== null && added.length) {
    const order = await db.select({ id: photos.id }).from(photos).where(inArray(photos.id, added.map(photo => photo.id))).orderBy(asc(photos.position))
    await placePhotos(db, actor, tripId, order.map(photo => photo.id), { before })
  }

  // Followers hear about the photos they can go and look at. One kept private isn't news to anyone but me
  const shown = added.filter(photo => photo.visibility !== 'private').length
  if (notify && shown) {
    await enqueue(db, {
      kind: 'photos',
      tripId,
      count: shown,
      by: actor.id,
    })
  }
  return { added: added.length, failures }
}

// A place I picked off the map is coordinates with no name. The name comes off the map, and the country with it
// when I didn't give one. Null leaves the name as it was
async function nameFromMap(input: { lat?: Field | number, lng?: Field | number, country?: Field }, name?: typeof reverseGeocode) {
  if (blank(input.lat) || blank(input.lng))
    return null

  const named = await (name ?? reverseGeocode)(Number(input.lat), Number(input.lng))
  if (named && blank(input.country))
    input.country = named.country ?? ''
  return named?.place ?? ''
}

interface Spot {
  lat: number
  lng: number
  // The day it happens, as the site reckons today
  day: string
}

// A stop where I clicked on the map, arriving that day and named from where it lies. Without a name off the map it
// goes by its coordinates, so it's never blank
async function stopAt({ lat, lng, day }: Spot, name?: typeof reverseGeocode) {
  const stop: StopInput = {
    name: '',
    country: '',
    lat: lat.toFixed(4),
    lng: lng.toFixed(4),
    arriveOn: day,
  }
  stop.name = await nameFromMap(stop, name) || `${lat.toFixed(2)}, ${lng.toFixed(2)}`
  return stop
}

// A trip begun from a spot on the map: titled after the place, starting that day, private and quiet until I've
// filled it in
export async function startTripHereCommand(db: Db, owner: Actor, spot: Spot, { reverseGeocode: name }: GeocodeOptions = {}) {
  const stop = await stopAt(spot, name)
  const trip = await createTripCommand(db, owner, {
    title: String(stop.name),
    startDate: spot.day,
    visibility: 'private',
  }, { notify: false })
  await addStop(db, owner, trip.id, stop)
  return trip
}

export async function addStopHereCommand(db: Db, actor: Actor, tripId: number, spot: Spot, { reverseGeocode: name }: GeocodeOptions = {}) {
  if (!await editableTrip(db, actor, tripId))
    return undefined

  return addStop(db, actor, tripId, await stopAt(spot, name))
}

// Without coordinates a destination or a home is saved anyway, like a stop, and geocodeFailed says so
async function locatePlace(input: Pick<DestinationInput, 'name' | 'country' | 'lat' | 'lng'>, find: typeof geocode) {
  const place = await locate(input, input.name, input.country, find)
  if (place && blank(input.country))
    input.country = place.country ?? ''

  return place
}

export async function createDestinationCommand(db: Db, owner: Actor, input: DestinationInput, { geocode: find = geocode, reverseGeocode: name }: GeocodeOptions = {}) {
  if (blank(input.name))
    input.name = await nameFromMap(input, name) ?? input.name

  const place = await locatePlace(input, find)

  return {
    destination: await createDestination(db, owner, input),
    geocodeFailed: place === null,
  }
}

export async function updateDestinationCommand(db: Db, actor: Actor, id: number, input: DestinationInput, { geocode: find = geocode }: GeocodeOptions = {}) {
  if (!await findDestination(db, actor, id))
    return { destination: undefined, geocodeFailed: false }

  const place = await locatePlace(input, find)

  return {
    destination: await updateDestination(db, actor, id, input),
    geocodeFailed: place === null,
  }
}

export async function createHomeCommand(db: Db, owner: Actor, input: HomeInput, { geocode: find = geocode }: GeocodeOptions = {}) {
  const place = await locatePlace(input, find)

  return {
    home: await createHome(db, owner, input),
    geocodeFailed: place === null,
  }
}

export async function updateHomeCommand(db: Db, actor: Actor, id: number, input: HomeInput, { geocode: find = geocode }: GeocodeOptions = {}) {
  const place = await locatePlace(input, find)

  return {
    home: await updateHome(db, actor, id, input),
    geocodeFailed: place === null,
  }
}

// The new trip is created quietly and announced only once its stop is in and the destination points at it,
// so followers never get a link to an empty trip
export async function planDestinationCommand(db: Db, actor: Actor, id: number, target: PlanTarget, { notify = true, geocode: find = geocode }: NotifyOptions & GeocodeOptions = {}) {
  const destination = await findDestination(db, actor, id)
  if (!destination)
    return undefined

  if ('tripId' in target) {
    const planned = await planDestination(db, actor, id, target.tripId)
    const trip = await ownTrip(db, actor, target.tripId)
    if (!planned || !trip)
      return undefined

    if (notify)
      await enqueueDestination(db, planned)
    return { destination: planned, trip, geocodeFailed: false }
  }

  const trip = await createTripCommand(db, actor, {
    ...target.trip,
    title: optional(target.trip.title) ?? destination.name,
  }, { notify: false })
  const { geocodeFailed } = await addStopCommand(db, actor, trip.id, {
    name: destination.name,
    country: destination.country,
    lat: destination.lat,
    lng: destination.lng,
  }, { geocode: find })
  const planned = await planDestination(db, actor, id, trip.id)
  if (!planned)
    return undefined

  if (notify) {
    await notifyTripPublished(db, trip)
    await enqueueDestination(db, planned)
  }
  return { destination: planned, trip, geocodeFailed }
}
