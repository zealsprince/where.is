import type { Locale } from '#lib/i18n/index.ts'
import type { SomedayPin } from '#lib/map/bounds.ts'
import type { Home } from '#lib/server/db/schema.ts'
import type { Viewer } from '#lib/server/policy.ts'
import type { Actions, PageServerLoad } from './$types'
import { Buffer } from 'node:buffer'
import { error, fail } from '@sveltejs/kit'
import { and, asc, desc, eq, not } from 'drizzle-orm'
import { groupBy } from '#lib/group.ts'
import { createT } from '#lib/i18n/index.ts'
import { byPhase, currentStop, PHASES, today, tripPhase } from '#lib/itinerary.ts'
import { dayTripRoutes } from '#lib/map/bounds.ts'
import { PILE } from '#lib/photos.ts'
import { signedIn } from '#lib/server/auth/guard.ts'
import { siteOwner } from '#lib/server/auth/owner.ts'
import { addStopHereCommand, startTripHereCommand } from '#lib/server/commands.ts'
import { dayTripsWhere } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { photos, stops, trips } from '#lib/server/db/schema.ts'
import { readableDestination, visibleDestinations } from '#lib/server/destinations.ts'
import { attempt, fields } from '#lib/server/form.ts'
import { homeOn, listHomes, placedHome } from '#lib/server/homes.ts'
import { drawableLeg, legsOf } from '#lib/server/legs.ts'
import { canEditDestination, canSeeHomesOf, isGuestOf, isSiteOwner, photosReadableBy, tripsReadableBy } from '#lib/server/policy.ts'
import { clearPortrait, portraitStamp, setPortrait } from '#lib/server/portrait.ts'
import { storage } from '#lib/server/storage/index.ts'
import { followDestination, followsEverything, isFollowingDestination, unfollowDestination } from '#lib/server/subscriptions.ts'
import { suggest, suggestionsBy, withdrawSuggestion } from '#lib/server/suggestions.ts'
import { editableTrip, ValidationError } from '#lib/server/trips.ts'
import { whereabouts } from '#lib/server/whereabouts.ts'
import { simplify } from '#lib/simplify.ts'

const HOME_DETAIL = 0.001

const MAX_COUNTRIES = 3

// The home page is the site owner's, so being them is what makes it 'owner' here
async function somedayFollowFor(user: Viewer) {
  if (!user)
    return 'anonymous'
  if (isSiteOwner(user))
    return 'owner'
  if (await followsEverything(db, user.id))
    return 'everything'
  return 'reader'
}

export const load: PageServerLoad = async ({ locals }) => {
  const visible = tripsReadableBy(locals.user)
  const owner = await siteOwner(db)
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
    .where(and(visible, photosReadableBy(locals.user)))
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

  // The dashed legs out from home and back. A home is only ever told to its owner and their guests, and as coarsely
  // as the at home line has it. The way back waits until the trip is over
  const movesOf = new Map<number, Home[]>()
  for (const ownerId of new Set(visibleTrips.map(trip => trip.ownerId))) {
    if (await canSeeHomesOf(db, locals.user, ownerId))
      movesOf.set(ownerId, await listHomes(db, ownerId))
  }

  const listed = visibleTrips.map((trip) => {
    const placed = (day: string | null) => placedHome(movesOf.get(trip.ownerId) ?? [], day)

    return {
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
    }
  })
  const phases = byPhase(listed, day, stopsOf)

  // Where I am is about me, so only my own trips and my own home go into it
  const seesHome = Boolean(owner && await canSeeHomesOf(db, locals.user, owner.id))
  const home = owner
    ? await homeOn(db, owner.id, day)
    : undefined
  const mine = byPhase(listed.filter(trip => trip.ownerId === owner?.id), day, stopsOf)

  // Trips of mine this reader can't see still decide whether "at home" would be true
  const hidden = owner
    ? await db.select({ id: trips.id, startDate: trips.startDate, endDate: trips.endDate })
        .from(trips)
        .where(and(eq(trips.ownerId, owner.id), not(visible)))
    : []
  const hiddenStops = await db.select({ tripId: stops.tripId, arriveOn: stops.arriveOn, departOn: stops.departOn }).from(stops)
  const hiddenUnderway = hidden.some(trip => tripPhase(trip, day, hiddenStops.filter(stop => stop.tripId === trip.id)) === 'now')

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
      phases: mine,
      stopsOf,
      signedIn: seesHome,
      hiddenUnderway,
      home,
      day,
    }),
    dayTrips,
    // The legs out from home and back start and end there, so only those who may know that home get them
    legs: (await legsOf(db, visibleTrips.map(trip => trip.id)))
      .filter(leg => leg.segment === 'arrive' || movesOf.has(tripsById.get(leg.tripId)!.ownerId))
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
    suggested: locals.user && owner && (follow === 'reader' || follow === 'everything')
      ? await suggestionsBy(db, locals.user.id, owner.id)
      : null,
    // For the passport. The same people who may be told I'm at home may know where that is
    home: seesHome && home
      ? { name: home.name, country: home.country }
      : null,
    now: now.toISOString(),
  }
}

async function visibleDestination(request: Request, user: Viewer, locale: Locale) {
  const id = Number((await request.formData()).get('destinationId'))
  const destination = Number.isInteger(id)
    ? await readableDestination(db, user, id)
    : undefined
  if (!destination)
    error(404, createT(locale)('errors.destinationNotFound'))
  return destination
}

// Where I right-clicked on the map. Mine alone, whatever anyone else posts
// Editing from the home page is mine alone. Anyone else gets a 403, whatever they post
function mine(locals: App.Locals) {
  const user = locals.user
  if (!user || !isSiteOwner(user))
    error(403, createT(locals.locale)('errors.forbidden'))
  return user
}

async function ownSpot(request: Request, locals: App.Locals) {
  const user = mine(locals)

  const form = await request.formData()
  const [lat, lng] = [
    Number(form.get('lat')),
    Number(form.get('lng')),
  ]
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    error(400, createT(locals.locale)('errors.invalidCoordinates'))

  return {
    user,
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
    const { user, spot } = await ownSpot(request, locals)
    const trip = await startTripHereCommand(db, user, spot)
    return { tripId: trip.id }
  },
  addStop: async ({ request, locals }) => {
    const { user, form, spot } = await ownSpot(request, locals)
    const trip = await editableTrip(db, user, Number(form.get('tripId')))
    const stop = trip && await addStopHereCommand(db, user, trip.id, spot)
    if (!trip || !stop)
      error(404, createT(locals.locale)('errors.tripNotFound'))

    return { stop: stop.name, trip: trip.title }
  },
  follow: async ({ request, locals }) => {
    const user = signedIn(locals)
    const destination = await visibleDestination(request, user, locals.locale)

    // Once it's planned the trip carries the news, so there's nothing left to wait for. A trip this reader can't see
    // carries nothing to them, and a follow button that quietly did nothing would say why
    const planned = destination.tripId !== null
      && Boolean((await db.select({ id: trips.id }).from(trips).where(and(eq(trips.id, destination.tripId), tripsReadableBy(user))))[0])
    if (!canEditDestination(user, destination) && !planned)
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

    // Nothing for me to ask of myself. The box is mine, so only someone I've let in can put a place in it
    const owner = await siteOwner(db)
    if (!owner || !await isGuestOf(db, user, owner.id))
      return

    const made = await attempt(locals.locale, 'suggest', values, () => suggest(db, user.id, owner.id, {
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
