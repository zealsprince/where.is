import type { Locale } from '#lib/i18n/index.ts'
import type { SomedayPin } from '#lib/map/bounds.ts'
import type { Home } from '#lib/server/db/schema.ts'
import type { Viewer } from '#lib/server/policy.ts'
import type { Actions, PageServerLoad } from './$types'
import { Buffer } from 'node:buffer'
import { resolve } from '$app/paths'
import { error, fail, redirect } from '@sveltejs/kit'
import { and, asc, desc, eq, inArray, not } from 'drizzle-orm'
import { FILTER_KEYS } from '#lib/filters.ts'
import { groupBy } from '#lib/group.ts'
import { createT } from '#lib/i18n/index.ts'
import { byPhase, currentStop, PHASES, today, tripPhase } from '#lib/itinerary.ts'
import { dayTripRoutes } from '#lib/map/bounds.ts'
import { PILE } from '#lib/photos.ts'
import { signedIn } from '#lib/server/auth/guard.ts'
import { addStopHereCommand, startTripHereCommand } from '#lib/server/commands.ts'
import { dayTripsWhere } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { photos, destinations as places, stops, trips } from '#lib/server/db/schema.ts'
import { readableDestination, visibleDestinations } from '#lib/server/destinations.ts'
import { attempt, fields } from '#lib/server/form.ts'
import { homeOn, listHomes, placedHome } from '#lib/server/homes.ts'
import { feedCursor, landingFeed, landingMap, landingTravellers } from '#lib/server/landing.ts'
import { drawableLeg, legsOf } from '#lib/server/legs.ts'
import { canAskForSpace, canAskToBeGuest, canEditDestination, canOpenSpace, canSeeHomesOf, canWithdrawSpaceRequest, isGuestOf, isSiteOwner, isSpaceOwner, legsShownTo, photosReadableBy, signUpsOpen, spacesMode, spacesOffered, tripsReadableBy } from '#lib/server/policy.ts'
import { clearPortrait, portraitStamp, setPortrait } from '#lib/server/portrait.ts'
import { inSpace, movedSpaceParam, spaceOf, spaceParamFor, spaceShown } from '#lib/server/spaces.ts'
import { storage } from '#lib/server/storage/index.ts'
import { followDestination, followsEverything, isFollowingDestination, unfollowDestination } from '#lib/server/subscriptions.ts'
import { suggest, suggestionsBy, withdrawSuggestion } from '#lib/server/suggestions.ts'
import { editableTrip, ValidationError } from '#lib/server/trips.ts'
import { whereabouts } from '#lib/server/whereabouts.ts'
import { simplify } from '#lib/simplify.ts'

const HOME_DETAIL = 0.001

const MAX_COUNTRIES = 3

// The home page is its space's owner's, so being them is what makes it 'owner' here
async function somedayFollowFor(user: Viewer, ownerId: number) {
  if (!user)
    return 'anonymous'
  if (isSpaceOwner(user, ownerId))
    return 'owner'
  if (await followsEverything(db, user.id, ownerId))
    return 'everything'
  return 'reader'
}

// Mine at the root, a traveller's under /@handle. A space that isn't there or isn't open is a 404 like any page
async function spaceFor(params: { space?: string }, locale: Locale) {
  const space = await spaceOf(db, params.space)
  if (!space)
    error(404, createT(locale)('errors.notFound'))
  return space
}

// The site's own front page, at the root once my space has moved out to /@handle
async function landing(user: Viewer, before: string | null) {
  const now = new Date()

  return {
    first: before === null,
    feed: await landingFeed(db, user, today(now), before),
    travellers: await landingTravellers(db, user, today(now)),
    // The map is for the top of the feed. Further back it would only be drawn again
    map: before === null
      ? await landingMap(db, user, today(now))
      : { travellers: [], featured: [], legs: [] },
    // The way in to a space of one's own, as far as this reader could go with it
    mode: spacesMode(),
    offered: spacesOffered(),
    signUps: await signUpsOpen(db),
    own: user && isSpaceOwner(user, user.id)
      ? (await spaceParamFor(db, user.id)) ?? null
      : null,
    canStart: canAskForSpace(user) || canOpenSpace(user),
    waiting: canWithdrawSpaceRequest(user),
  }
}

export const load: PageServerLoad = async ({ locals, params, url }) => {
  if (!params.space) {
    const moved = await movedSpaceParam(db)

    // An old link to my map with its filters on still lands on my map
    if (moved && FILTER_KEYS.some(key => url.searchParams.has(key)))
      redirect(302, `${resolve('/[[space=space]]', { space: moved })}?${url.searchParams}`)

    if (moved) {
      return {
        landing: await landing(locals.user, feedCursor(url.searchParams.get('before'))),
      }
    }
  }

  const space = await spaceFor(params, locals.locale)
  const owner = space.owner
  const visible = and(inSpace(space, trips.ownerId), tripsReadableBy(locals.user))!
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

  // The dashed legs out from home and back. A home is only ever told to whoever its owner's setting lets know it, and
  // as coarsely as the at home line has it. The way back waits until the trip is over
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
  const seesHome = await canSeeHomesOf(db, locals.user, owner.id)
  const home = await homeOn(db, owner.id, day)
  const mine = byPhase(listed.filter(trip => trip.ownerId === owner.id), day, stopsOf)

  // Trips of mine this reader can't see still decide whether "at home" would be true
  const hidden = await db.select({ id: trips.id, startDate: trips.startDate, endDate: trips.endDate })
    .from(trips)
    .where(and(eq(trips.ownerId, owner.id), not(visible)))
  const hiddenStops = hidden.length
    ? await db.select({ tripId: stops.tripId, arriveOn: stops.arriveOn, departOn: stops.departOn })
        .from(stops)
        .where(inArray(stops.tripId, hidden.map(trip => trip.id)))
    : []
  const hiddenUnderway = hidden.some(trip => tripPhase(trip, day, hiddenStops.filter(stop => stop.tripId === trip.id)) === 'now')

  const follow = await somedayFollowFor(locals.user, owner.id)
  const reader = follow === 'reader'
    ? locals.user
    : null
  const destinations = await visibleDestinations(db, locals.user, inSpace(space, places.ownerId))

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
    landing: null,
    // The site owner's space, wherever it lives. The passport photo and the letter are theirs
    site: isSiteOwner(owner),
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
      seesHome,
      hiddenUnderway,
      home,
      day,
    }),
    dayTrips,
    // The legs out from home and back start and end there. Whoever may not know that home gets them without the legs
    // that touch it
    legs: (await legsShownTo(db, locals.user, visibleTrips, await legsOf(db, visibleTrips.map(trip => trip.id))))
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
    // The passport photo and the letter are the site's, mine alone. A traveller's space has neither
    portrait: isSiteOwner(owner)
      ? await portraitStamp(db)
      : null,
    // For display only, every action asks the policy again
    mine: isSpaceOwner(locals.user, owner.id),
    space: spaceShown(space),
    // Someone signed in who isn't let in here yet, and could ask to be
    knock: await canAskToBeGuest(db, locals.user, owner.id),
    // What this guest has put forward. I have the admin for that, and a visitor has to sign in first
    suggested: locals.user && (follow === 'reader' || follow === 'everything')
      ? await suggestionsBy(db, locals.user.id, owner.id)
      : null,
    // For the passport. The same people who may be told I'm at home may know where that is
    home: seesHome && home
      ? { name: home.name, country: home.country }
      : null,
    // What the letter may promise this reader: the gold pin only when it can ever show for them, and the Someday list
    // only when there's something on it they can see
    letter: {
      pin: Boolean(seesHome && home && home.lat !== null && home.lng !== null),
      someday: destinations.length > 0,
    },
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

// Editing from the home page is for whoever's space it is. Anyone else gets a 403, whatever they post
async function mine(locals: App.Locals, params: { space?: string }) {
  const space = await spaceFor(params, locals.locale)
  const user = locals.user
  if (!user || !isSpaceOwner(user, space.owner.id))
    error(403, createT(locals.locale)('errors.forbidden'))
  return { user, space }
}

// The passport photo is the site's, so only mine, on my own space wherever it lives
async function mineOnSite(locals: App.Locals, params: { space?: string }) {
  const { user, space } = await mine(locals, params)
  if (!isSiteOwner(space.owner) || !isSiteOwner(user))
    error(403, createT(locals.locale)('errors.forbidden'))
}

// Where I right-clicked on the map. Mine alone, whatever anyone else posts
async function ownSpot(request: Request, locals: App.Locals, params: { space?: string }) {
  const { user } = await mine(locals, params)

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
  portrait: async ({ request, locals, params }) => {
    await mineOnSite(locals, params)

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
  dropPortrait: async ({ locals, params }) => {
    await mineOnSite(locals, params)
    await clearPortrait(db, storage)
  },
  startTrip: async ({ request, locals, params }) => {
    const { user, spot } = await ownSpot(request, locals, params)
    const trip = await startTripHereCommand(db, user, spot)
    return { tripId: trip.id }
  },
  addStop: async ({ request, locals, params }) => {
    const { user, form, spot } = await ownSpot(request, locals, params)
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
  suggest: async ({ request, locals, params }) => {
    const user = signedIn(locals)
    const { owner } = await spaceFor(params, locals.locale)
    const form = await request.formData()
    const values = fields(form, ['place'])

    // Nothing for me to ask of myself. The box is mine, so only someone I've let in can put a place in it
    if (!await isGuestOf(db, user, owner.id))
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
