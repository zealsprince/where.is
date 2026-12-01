import type { Actions, PageServerLoad } from './$types'
import { resolve } from '$app/paths'
import { redirect } from '@sveltejs/kit'
import { and, asc, desc, eq, inArray, isNotNull, or } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import { countryTally } from '#lib/passport.ts'
import { db } from '#lib/server/db/index.ts'
import { destinations, stops, subscriptions, trips } from '#lib/server/db/schema.ts'
import { follow, followsEverything, unfollow, unfollowDestination } from '#lib/server/subscriptions.ts'
import { destinationVisibleTo, tripVisibleTo, visibleVisibilities } from '#lib/server/visibility.ts'

function signedIn(locals: App.Locals) {
  if (!locals.user)
    redirect(303, resolve('/login'))
  return locals.user
}

// The trip a followed place got planned into, joined a second time next to the followed trip
const planned = alias(trips, 'planned')

export const load: PageServerLoad = ({ locals }) => {
  const user = signedIn(locals)

  // One pass over the subscriptions: a row is either a trip or a someday place
  const subscribed = db.select({
    trip: {
      id: trips.id,
      slug: trips.slug,
      title: trips.title,
    },
    destination: {
      id: destinations.id,
      name: destinations.name,
      country: destinations.country,
    },
    plannedSlug: planned.slug,
  })
    .from(subscriptions)
    .leftJoin(trips, eq(trips.id, subscriptions.tripId))
    .leftJoin(destinations, eq(destinations.id, subscriptions.destinationId))
    .leftJoin(planned, and(eq(planned.id, destinations.tripId), inArray(planned.visibility, visibleVisibilities(user))))
    .where(and(
      eq(subscriptions.userId, user.id),
      or(
        and(isNotNull(subscriptions.tripId), tripVisibleTo(user)),
        and(isNotNull(subscriptions.destinationId), destinationVisibleTo(user)),
      ),
    ))
    .orderBy(desc(trips.startDate), asc(destinations.name))
    .all()

  const visible = db.select({ id: trips.id, startDate: trips.startDate })
    .from(trips)
    .where(tripVisibleTo(user))
    .orderBy(desc(trips.startDate))
    .all()
  const countriesOf = new Map<number, string[]>()
  if (visible.length) {
    const rows = db.select({ tripId: stops.tripId, country: stops.country })
      .from(stops)
      .where(inArray(stops.tripId, visible.map(trip => trip.id)))
      .all()
    for (const { tripId, country } of rows) {
      if (country) {
        countriesOf.set(tripId, [
          ...countriesOf.get(tripId) ?? [],
          country,
        ])
      }
    }
  }
  const visited = visible.map(trip => ({ startDate: trip.startDate, countries: countriesOf.get(trip.id) ?? [] }))

  return {
    profile: {
      email: user.email,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt,
    },
    // The passport's stamps: a country for every place I've stopped on a trip this reader can see
    stamps: countryTally(visited),
    tripCount: visible.length,
    followsEverything: followsEverything(db, user.id),
    followed: subscribed.flatMap(({ trip }) => trip
      ? [trip]
      : []),
    someday: subscribed.flatMap(({ destination, plannedSlug }) => destination
      ? [
          { ...destination, plannedSlug },
        ]
      : []),
  }
}

export const actions: Actions = {
  followAll: ({ locals }) => {
    follow(db, signedIn(locals).id, null)
  },
  unfollowAll: ({ locals }) => {
    unfollow(db, signedIn(locals).id, null)
  },
  unfollow: async ({ request, locals }) => {
    const user = signedIn(locals)
    const tripId = Number((await request.formData()).get('tripId'))
    if (Number.isInteger(tripId))
      unfollow(db, user.id, tripId)
  },
  unfollowSomeday: async ({ request, locals }) => {
    const user = signedIn(locals)
    const destinationId = Number((await request.formData()).get('destinationId'))
    if (Number.isInteger(destinationId))
      unfollowDestination(db, user.id, destinationId)
  },
}
