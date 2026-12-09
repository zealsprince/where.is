import type { Locale } from '#lib/i18n/index.ts'
import type { SomedayPin } from '#lib/map/bounds.ts'
import type { User } from '#lib/server/db/schema.ts'
import type { Actions, PageServerLoad } from './$types'
import { Buffer } from 'node:buffer'
import { error, fail } from '@sveltejs/kit'
import { and, asc, desc, eq, notInArray } from 'drizzle-orm'
import { groupBy } from '#lib/group.ts'
import { createT } from '#lib/i18n/index.ts'
import { byPhase, currentStop, PHASES, today, tripPhase } from '#lib/itinerary.ts'
import { dayTripRoutes } from '#lib/map/bounds.ts'
import { PILE } from '#lib/photos.ts'
import { signedIn } from '#lib/server/auth/guard.ts'
import { addStopHereCommand, startTripHereCommand } from '#lib/server/commands.ts'
import { dayTripsWhere } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { photos, stops, trips } from '#lib/server/db/schema.ts'
import { findDestination, visibleDestinations } from '#lib/server/destinations.ts'
import { attempt, fields } from '#lib/server/form.ts'
import { homeOn, listHomes, placedHome } from '#lib/server/homes.ts'
import { drawableLeg, legsOf } from '#lib/server/legs.ts'
import { clearPortrait, portraitStamp, setPortrait } from '#lib/server/portrait.ts'
import { storage } from '#lib/server/storage/index.ts'
import { followDestination, followsEverything, isFollowingDestination, unfollowDestination } from '#lib/server/subscriptions.ts'
import { suggest, suggestionsBy, withdrawSuggestion } from '#lib/server/suggestions.ts'
import { ValidationError } from '#lib/server/trips.ts'
import { photoVisibleTo, tripVisibleTo, visibleVisibilities } from '#lib/server/visibility.ts'
import { whereabouts } from '#lib/server/whereabouts.ts'
import { simplify } from '#lib/simplify.ts'

const HOME_DETAIL = 0.001

const MAX_COUNTRIES = 3

async function somedayFollowFor(user: User | null) {
  if (!user)
    return 'anonymous'
  if (user.role === 'owner')
    return 'owner'
  if (await followsEverything(db, user.id))
    return 'everything'
  return 'reader'
}

export const load: PageServerLoad = async ({ locals }) => {
  const visible = tripVisibleTo(locals.user)
  const rows = await db.select({
    id: stops.id,
    tripId: stops.tripId,
    name: stops.name,
    country: stops.country,
    lat: stops.lat,
    lng: stops.lng,
    position: stops.position,
    arriveOn: stops.arriveOn,
    departOn: stops.departOn,
    arrivedBy: stops.arrivedBy,
    base: stops.base,
    stopover: stops.stopover,
  })
    .from(stops)
    .innerJoin(trips, eq(trips.id, stops.tripId))
    .where(visible)
    .orderBy(desc(trips.startDate), asc(stops.position))

  const stopsByTrip = groupBy(rows, row => row.tripId)
  const countries = new Map<number, string[]>()
  for (const { tripId, country } of rows) {
    const list = countries.get(tripId) ?? []
    if (country && !list.includes(country) && list.length < MAX_COUNTRIES)
      list.push(country)
    countries.set(tripId, list)
  }

  // A few of each trip's photos for the sidebar, so a trip shows something before it's opened. One held back from this
  // reader stays held back
  const shots = await db.select({ id: photos.id, tripId: photos.tripId, caption: photos.caption })
    .from(photos)
    .innerJoin(trips, eq(trips.id, photos.tripId))
    .where(and(visible, photoVisibleTo(locals.user)))
    .orderBy(asc(photos.position))

  const shotsByTrip = new Map<number, { photos: typeof shots, total: number }>()
  for (const shot of shots) {
    const entry = shotsByTrip.get(shot.tripId) ?? { photos: [], total: 0 }
    if (entry.photos.length < PILE)
      entry.photos.push(shot)
    entry.total++
    shotsByTrip.set(shot.tripId, entry)
  }

  // Day trips draw on the map but stay out of the legend and the country stamps
  const dayTrips = dayTripRoutes(await dayTripsWhere(db, visible))

  const visibleTrips = await db.select().from(trips).where(visible).orderBy(desc(trips.startDate))
  const tripsById = new Map(visibleTrips.map(trip => [trip.id, trip]))

  const now = new Date()
  const day = today(now)
  const stopsOf = (trip: { id: number }) => stopsByTrip.get(trip.id) ?? []

  // The dashed legs out from home and back. Home is only ever told to people who are signed in, and as coarsely as
  // the at home line has it. The way back waits until the trip is over
  const moves = locals.user
    ? await listHomes(db)
    : []
  const placed = (day: string | null) => placedHome(moves, day)

  const listed = visibleTrips.map(trip => ({
    ...trip,
    countries: countries.get(trip.id) ?? [],
    stops: stopsOf(trip),
    shots: shotsByTrip.get(trip.id) ?? { photos: [], total: 0 },
    homes: {
      from: placed(trip.startDate),
      to: trip.endDate && trip.endDate < day
        ? placed(trip.endDate)
        : null,
    },
  }))
  const phases = byPhase(listed, day, stopsOf)

  const home = await homeOn(db, day)

  // Trips this reader can't see still decide whether "at home" would be true
  const hiddenStops = await db.select({ tripId: stops.tripId, arriveOn: stops.arriveOn, departOn: stops.departOn }).from(stops)
  const hiddenUnderway = (await db.select({ id: trips.id, startDate: trips.startDate, endDate: trips.endDate })
    .from(trips)
    .where(notInArray(trips.visibility, visibleVisibilities(locals.user))))
    .some(trip => tripPhase(trip, day, hiddenStops.filter(stop => stop.tripId === trip.id)) === 'now')

  const follow = await somedayFollowFor(locals.user)
  const reader = follow === 'reader'
    ? locals.user
    : null
  const destinations = await visibleDestinations(db, locals.user)

  // A planned place links to its trip. Planned into a trip this reader can't see, it has to look exactly as it did
  // before: saying it's planned, or taking its pin and its follow button away, would give the trip away
  const tripOf = (tripId: number | null) => tripId === null
    ? undefined
    : tripsById.get(tripId)

  const someday = await Promise.all(destinations.map(async ({ id, name, country, note, tripId }) => {
    const trip = tripOf(tripId)

    return {
      id,
      name,
      country,
      note,
      planned: Boolean(trip),
      trip: trip
        ? { slug: trip.slug, title: trip.title }
        : null,
      following: Boolean(reader && !trip && await isFollowingDestination(db, reader.id, id)),
    }
  }))

  // Planned places are on the map already through their trip's stops
  const somedayPins = destinations.flatMap(({ id, name, lat, lng, tripId }): SomedayPin[] =>
    !tripOf(tripId) && lat !== null && lng !== null
      ? [
          { id, name, lat, lng },
        ]
      : [])

  return {
    // In the order the sidebar lists them. Only a trip that's underway has a stop I can be at
    trips: PHASES.flatMap(phase => phases[phase].map(trip => ({
      ...trip,
      phase,
      hereId: phase === 'now'
        ? currentStop(trip.stops, day)?.id ?? null
        : null,
    }))),
    whereabouts: whereabouts({
      phases,
      stopsOf,
      signedIn: Boolean(locals.user),
      hiddenUnderway,
      home,
      day,
    }),
    dayTrips,
    // The legs out from home and back start and end there, so only signed-in readers get them
    legs: (await legsOf(db, visibleTrips.map(trip => trip.id)))
      .filter(leg => locals.user || leg.segment === 'arrive')
      // The home map never zooms in past 11, where a thousandth of a degree is about a pixel and a half. Every trip's
      // roads at full detail came to about 20k points
      .map(leg => drawableLeg(leg.path
        ? {
            ...leg,
            path: simplify(leg.path, HOME_DETAIL),
          }
        : leg)),
    someday,
    somedayPins,
    somedayFollow: follow,
    portrait: await portraitStamp(db),
    // What this guest has put forward. I have the admin for that, and a visitor has to sign in first
    suggested: locals.user && (follow === 'reader' || follow === 'everything')
      ? await suggestionsBy(db, locals.user.id)
      : null,
    // For the passport. The same people who may be told I'm at home may know where that is
    home: locals.user && home
      ? { name: home.name, country: home.country }
      : null,
    now: now.toISOString(),
  }
}

async function visibleDestination(request: Request, user: User, locale: Locale) {
  const id = Number((await request.formData()).get('destinationId'))
  const destination = Number.isInteger(id)
    ? await findDestination(db, id)
    : undefined
  if (!destination || !visibleVisibilities(user).includes(destination.visibility))
    error(404, createT(locale)('errors.destinationNotFound'))
  return destination
}

// Where I right-clicked on the map. Mine alone, whatever anyone else posts
// Editing from the home page is mine alone. Anyone else gets a 403, whatever they post
function mine(locals: App.Locals) {
  if (locals.user?.role !== 'owner')
    error(403, createT(locals.locale)('errors.forbidden'))
}

async function ownSpot(request: Request, locals: App.Locals) {
  mine(locals)

  const form = await request.formData()
  const [lat, lng] = [
    Number(form.get('lat')),
    Number(form.get('lng')),
  ]
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    error(400, createT(locals.locale)('errors.invalidCoordinates'))

  return {
    form,
    spot: {
      lat,
      lng,
      day: today(new Date()),
    },
  }
}

export const actions: Actions = {
  portrait: async ({ request, locals }) => {
    mine(locals)

    const file = (await request.formData()).get('portrait')
    if (!(file instanceof File) || file.size === 0) {
      return fail(400, {
        scope: 'portrait',
        error: createT(locals.locale)('errors.photoFailed'),
      })
    }

    try {
      await setPortrait(db, storage, {
        buffer: Buffer.from(await file.arrayBuffer()),
        type: file.type,
      })
    }
    catch (problem) {
      if (!(problem instanceof ValidationError))
        throw problem
      return fail(400, {
        scope: 'portrait',
        error: createT(locals.locale)(problem.key),
      })
    }
  },
  dropPortrait: async ({ locals }) => {
    mine(locals)
    await clearPortrait(db, storage)
  },
  startTrip: async ({ request, locals }) => {
    const { spot } = await ownSpot(request, locals)
    const trip = await startTripHereCommand(db, spot)
    return { tripId: trip.id }
  },
  addStop: async ({ request, locals }) => {
    const { form, spot } = await ownSpot(request, locals)
    const [trip] = await db.select({ id: trips.id, title: trips.title }).from(trips).where(eq(trips.id, Number(form.get('tripId'))))
    if (!trip)
      error(404, createT(locals.locale)('errors.tripNotFound'))

    const stop = await addStopHereCommand(db, trip.id, spot)
    return { stop: stop.name, trip: trip.title }
  },
  follow: async ({ request, locals }) => {
    const user = signedIn(locals)
    const destination = await visibleDestination(request, user, locals.locale)

    // Once it's planned the trip carries the news, so there's nothing left to wait for. A trip this reader can't see
    // carries nothing to them, and a follow button that quietly did nothing would say why
    const planned = destination.tripId !== null
      && Boolean((await db.select({ id: trips.id }).from(trips).where(and(eq(trips.id, destination.tripId), tripVisibleTo(user))))[0])
    if (user.role !== 'owner' && !planned)
      await followDestination(db, user.id, destination.id)
  },
  unfollow: async ({ request, locals }) => {
    const user = signedIn(locals)
    const destination = await visibleDestination(request, user, locals.locale)
    await unfollowDestination(db, user.id, destination.id)
  },
  suggest: async ({ request, locals }) => {
    const user = signedIn(locals)
    const form = await request.formData()
    const values = fields(form, ['place'])

    // Nothing for me to ask of myself
    if (user.role === 'owner')
      return

    const made = await attempt(locals.locale, 'suggest', values, () => suggest(db, user.id, {
      place: values.place,
      together: form.has('together'),
    }))
    if (!made.ok)
      return made.failure

    return { scope: 'suggest', suggested: true }
  },
  withdraw: async ({ request, locals }) => {
    const user = signedIn(locals)
    const id = Number((await request.formData()).get('id'))
    if (Number.isInteger(id))
      await withdrawSuggestion(db, user.id, id)
  },
}
