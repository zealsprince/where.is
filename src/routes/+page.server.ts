import type { Locale } from '#lib/i18n/index.ts'
import type { Pin, SomedayPin } from '#lib/map/bounds.ts'
import type { User } from '#lib/server/db/schema.ts'
import type { Actions, PageServerLoad } from './$types'
import { resolve } from '$app/paths'
import { error, redirect } from '@sveltejs/kit'
import { asc, desc, eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { dayTripRoutes } from '#lib/map/bounds.ts'
import { dayTripsWhere } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { stops, trips } from '#lib/server/db/schema.ts'
import { findDestination, visibleDestinations } from '#lib/server/destinations.ts'
import { latestPing } from '#lib/server/pings.ts'
import { followDestination, followsEverything, isFollowingDestination, unfollowDestination } from '#lib/server/subscriptions.ts'
import { tripVisibleTo, visibleVisibilities } from '#lib/server/visibility.ts'

const MAX_COUNTRIES = 3

function somedayFollowFor(user: User | null) {
  if (!user)
    return 'anonymous'
  if (user.role === 'owner')
    return 'owner'
  if (followsEverything(db, user.id))
    return 'everything'
  return 'reader'
}

export const load: PageServerLoad = ({ locals }) => {
  const visible = tripVisibleTo(locals.user)
  const rows = db.select({
    id: stops.id,
    tripId: stops.tripId,
    name: stops.name,
    country: stops.country,
    lat: stops.lat,
    lng: stops.lng,
    position: stops.position,
  })
    .from(stops)
    .innerJoin(trips, eq(trips.id, stops.tripId))
    .where(visible)
    .orderBy(desc(trips.startDate), asc(stops.position))
    .all()

  const pins: Pin[] = []
  const countries = new Map<number, string[]>()
  for (const { country, lat, lng, ...stop } of rows) {
    if (lat !== null && lng !== null)
      pins.push({ ...stop, lat, lng })
    const list = countries.get(stop.tripId) ?? []
    if (country && !list.includes(country) && list.length < MAX_COUNTRIES)
      list.push(country)
    countries.set(stop.tripId, list)
  }

  // Day trips draw on the map but stay out of the legend and the country stamps
  const dayTrips = dayTripRoutes(dayTripsWhere(db, visible))

  const visibleTrips = db.select().from(trips).where(visible).orderBy(desc(trips.startDate)).all()
  const tripsById = new Map(visibleTrips.map(trip => [trip.id, trip]))

  const follow = somedayFollowFor(locals.user)
  const reader = follow === 'reader'
    ? locals.user
    : null
  const destinations = visibleDestinations(db, locals.user)

  // A planned place links to its trip, unless that trip is hidden from this reader
  const someday = destinations.map(({ id, name, country, note, tripId }) => {
    const trip = tripId === null
      ? undefined
      : tripsById.get(tripId)

    return {
      id,
      name,
      country,
      note,
      planned: tripId !== null,
      trip: trip
        ? { slug: trip.slug, title: trip.title }
        : null,
      following: Boolean(reader && tripId === null && isFollowingDestination(db, reader.id, id)),
    }
  })

  // Planned places are on the map already through their trip's stops
  const somedayPins = destinations.flatMap(({ id, name, lat, lng, tripId }): SomedayPin[] =>
    tripId === null && lat !== null && lng !== null
      ? [
          { id, name, lat, lng },
        ]
      : [])

  return {
    trips: visibleTrips.map(trip => ({
      ...trip,
      countries: countries.get(trip.id) ?? [],
    })),
    pins,
    dayTrips,
    someday,
    somedayPins,
    somedayFollow: follow,
    ping: latestPing(db, locals.user),
    now: new Date().toISOString(),
  }
}

function guest(locals: App.Locals) {
  if (!locals.user)
    redirect(303, resolve('/login'))
  return locals.user
}

async function visibleDestination(request: Request, user: User, locale: Locale) {
  const id = Number((await request.formData()).get('destinationId'))
  const destination = Number.isInteger(id)
    ? findDestination(db, id)
    : undefined
  if (!destination || !visibleVisibilities(user).includes(destination.visibility))
    error(404, createT(locale)('errors.destinationNotFound'))
  return destination
}

export const actions: Actions = {
  follow: async ({ request, locals }) => {
    const user = guest(locals)
    const destination = await visibleDestination(request, user, locals.locale)

    // Once it's planned the trip carries the news, so there's nothing left to wait for
    if (user.role !== 'owner' && destination.tripId === null)
      followDestination(db, user.id, destination.id)
  },
  unfollow: async ({ request, locals }) => {
    const user = guest(locals)
    const destination = await visibleDestination(request, user, locals.locale)
    unfollowDestination(db, user.id, destination.id)
  },
}
