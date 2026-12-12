import type { Actions, PageServerLoad } from './$types'
import { and, asc, desc, eq, inArray, isNotNull, lte, or, sql } from 'drizzle-orm'
import { groupBy } from '#lib/group.ts'
import { today } from '#lib/itinerary.ts'
import { countryTally } from '#lib/passport.ts'
import { signedIn } from '#lib/server/auth/guard.ts'
import { db } from '#lib/server/db/index.ts'
import { alias, destinations, stops, subscriptions, trips } from '#lib/server/db/schema.ts'
import { leaveTrip, tripsOn } from '#lib/server/members.ts'
import { destinationsReadableBy, hasSpacePage, isSiteOwner, isTraveller, sharesSite, standingOf, tripsReadableBy } from '#lib/server/policy.ts'
import { followableSpaces, spaceOf, spaceParamsFor } from '#lib/server/spaces.ts'
import { followEverything, unfollow, unfollowDestination, unfollowEverything } from '#lib/server/subscriptions.ts'

export const load: PageServerLoad = async ({ locals }) => {
  const user = signedIn(locals)

  // The trip a followed place got planned into, joined a second time next to the followed trip
  const planned = alias(trips, 'planned')

  // One pass over the subscriptions: a row is either a trip or a someday place
  const subscribed = await db.select({
    trip: {
      id: trips.id,
      ownerId: trips.ownerId,
      slug: trips.slug,
      title: trips.title,
    },
    destination: {
      id: destinations.id,
      name: destinations.name,
      country: destinations.country,
    },
    plannedSlug: planned.slug,
    plannedOwnerId: planned.ownerId,
  })
    .from(subscriptions)
    .leftJoin(trips, eq(trips.id, subscriptions.tripId))
    .leftJoin(destinations, eq(destinations.id, subscriptions.destinationId))
    .leftJoin(planned, and(eq(planned.id, destinations.tripId), tripsReadableBy(user, planned)))
    .where(and(
      eq(subscriptions.userId, user.id),
      or(
        and(isNotNull(subscriptions.tripId), tripsReadableBy(user)),
        and(isNotNull(subscriptions.destinationId), destinationsReadableBy(user)),
      ),
    ))
    // Spelled out because Postgres sorts nulls to the other end from SQLite
    .orderBy(sql`${desc(trips.startDate)} nulls last`, asc(destinations.name))

  // Whose trips stamp this passport. On a site that's mine alone it's a reader's booklet of my trips, as far as
  // they're let in on them. Where the site is shared a passport is its holder's own, and someone who keeps no trips
  // has no stamps page at all. A trip stamps it once it has begun
  const keeps = isSiteOwner(user) || isTraveller(user)
  const stamped = sharesSite()
    ? keeps
      ? eq(trips.ownerId, user.id)
      : null
    : tripsReadableBy(user)

  const visible = stamped
    ? await db.select({ id: trips.id, startDate: trips.startDate })
        .from(trips)
        .where(and(stamped, lte(trips.startDate, today())))
        .orderBy(desc(trips.startDate))
    : []
  const rows = visible.length
    ? await db.select({ tripId: stops.tripId, country: stops.country })
        .from(stops)
        .where(inArray(stops.tripId, visible.map(trip => trip.id)))
    : []
  const tagged = await tripsOn(db, user)
  const spaceOfOwner = await spaceParamsFor(db, [
    ...subscribed.flatMap(row => [row.trip?.ownerId ?? null, row.plannedOwnerId]),
    ...tagged.map(trip => trip.ownerId),
  ].filter(id => id !== null))

  const countriesOf = groupBy(rows.filter(row => row.country), row => row.tripId, row => row.country!)
  const visited = visible.map(trip => ({ startDate: trip.startDate, countries: countriesOf.get(trip.id) ?? [] }))

  return {
    profile: {
      email: user.email,
      name: user.name,
      // Owner, guest, or someone who signed up and is nobody's guest yet
      role: await standingOf(db, user),
      // Postcards are for the people I write about my trips to, so the passport doesn't offer them to me
      owner: isSiteOwner(user),
      createdAt: user.createdAt,
    },
    // The passport's stamps: a country for every place stopped at on those trips. None, where there's no stamps page
    stamps: stamped
      ? countryTally(visited)
      : null,
    tripCount: visible.length,
    // A follow of everything is one space's: mine, or a traveller's
    everything: await followableSpaces(db, user),
    // The trips someone put me on, which I can take myself off
    tagged: tagged.map(({ ownerId, ...trip }) => ({
      ...trip,
      space: spaceOfOwner(ownerId),
    })),
    // A space of their own, had or to be had. Nothing at all while spaces are off
    space: hasSpacePage(user)
      ? {
          handle: isTraveller(user)
            ? user.handle
            : null,
        }
      : null,
    followed: subscribed.flatMap(({ trip }) => trip
      ? [
          {
            id: trip.id,
            slug: trip.slug,
            title: trip.title,
            space: spaceOfOwner(trip.ownerId),
          },
        ]
      : []),
    someday: subscribed.flatMap(({ destination, plannedSlug, plannedOwnerId }) => destination
      ? [
          {
            ...destination,
            plannedSlug,
            plannedSpace: spaceOfOwner(plannedOwnerId),
          },
        ]
      : []),
  }
}

// The space a follow of everything names, by its handle or none for mine. One that isn't open names nothing, and
// nobody follows their own
async function namedSpace(request: Request, user: App.Locals['user'] & object) {
  const handle = String((await request.formData()).get('space') ?? '')
  const space = await spaceOf(db, handle || undefined)
  return space && space.owner.id !== user.id
    ? space
    : null
}

export const actions: Actions = {
  followAll: async ({ request, locals }) => {
    const user = signedIn(locals)
    const space = await namedSpace(request, user)
    if (space)
      await followEverything(db, user.id, space.owner.id)
  },
  unfollowAll: async ({ request, locals }) => {
    const user = signedIn(locals)
    const space = await namedSpace(request, user)
    if (space)
      await unfollowEverything(db, user.id, space.owner.id)
  },
  unfollow: async ({ request, locals }) => {
    const user = signedIn(locals)
    const tripId = Number((await request.formData()).get('tripId'))
    if (Number.isInteger(tripId))
      await unfollow(db, user.id, tripId)
  },
  leave: async ({ request, locals }) => {
    const user = signedIn(locals)
    const tripId = Number((await request.formData()).get('tripId'))
    if (Number.isInteger(tripId))
      await leaveTrip(db, user, tripId)
  },
  unfollowSomeday: async ({ request, locals }) => {
    const user = signedIn(locals)
    const destinationId = Number((await request.formData()).get('destinationId'))
    if (Number.isInteger(destinationId))
      await unfollowDestination(db, user.id, destinationId)
  },
}
