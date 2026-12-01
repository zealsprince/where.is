import type { Locale } from '#lib/i18n/index.ts'
import type { Trip, User } from '#lib/server/db/schema.ts'
import type { Actions, PageServerLoad } from './$types'
import { resolve } from '$app/paths'
import { error, redirect } from '@sveltejs/kit'
import { and, asc, eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { currentStop, today, tripPhase } from '#lib/itinerary.ts'
import { dayTripsForTrip } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { journalEntries, stops, trips } from '#lib/server/db/schema.ts'
import { listHomes, placedHome } from '#lib/server/homes.ts'
import { drawableLeg, legsOf } from '#lib/server/legs.ts'
import { renderMarkdown } from '#lib/server/markdown.ts'
import { photosForTrip } from '#lib/server/photos.ts'
import { visiblePings } from '#lib/server/pings.ts'
import { follow, followsEverything, isFollowing, unfollow } from '#lib/server/subscriptions.ts'
import { tripVisibleTo } from '#lib/server/visibility.ts'

function visibleTrip(slug: string, user: User | null, locale: Locale) {
  const trip = db.select().from(trips).where(and(eq(trips.slug, slug), tripVisibleTo(user))).get()
  if (!trip)
    error(404, createT(locale)('errors.tripNotFound'))
  return trip
}

function followFor(user: User | null, tripId: number) {
  if (!user)
    return 'anonymous'
  if (user.role === 'owner')
    return 'owner'
  if (followsEverything(db, user.id))
    return 'everything'
  return isFollowing(db, user.id, tripId)
    ? 'following'
    : 'none'
}

export const load: PageServerLoad = ({ params, locals }) => {
  const trip = visibleTrip(params.slug, locals.user, locals.locale)

  const entries = db.select({
    id: journalEntries.id,
    date: journalEntries.date,
    title: journalEntries.title,
    body: journalEntries.body,
    stopName: stops.name,
  })
    .from(journalEntries)
    .leftJoin(stops, eq(stops.id, journalEntries.stopId))
    .where(eq(journalEntries.tripId, trip.id))
    .orderBy(asc(journalEntries.date), asc(journalEntries.id))
    .all()

  const itinerary = db.select().from(stops).where(eq(stops.tripId, trip.id)).orderBy(asc(stops.position)).all()
  const now = new Date()
  const day = today(now)
  const phase = tripPhase(trip, day, itinerary)

  return {
    trip,
    phase,
    stops: itinerary,
    // Only while the trip is underway, a stop with no departure would otherwise hold me there for good
    hereId: phase === 'now'
      ? currentStop(itinerary, day)?.id ?? null
      : null,
    dayTrips: dayTripsForTrip(db, trip.id),
    entries: entries.map(({ body, ...entry }) => ({
      ...entry,
      html: renderMarkdown(body),
    })),
    photos: photosForTrip(db, trip.id, locals.user),
    checkIns: visiblePings(db, locals.user, { tripId: trip.id }),
    now: now.toISOString(),
    follow: followFor(locals.user, trip.id),
    legs: legsOf(db, [trip.id])
      .filter(leg => locals.user || leg.segment === 'arrive')
      .map(drawableLeg),
    // Where it left from and came back to, for the dashed legs. Home only ever goes to signed-in readers
    home: locals.user
      ? tripHome(trip, day)
      : null,
  }
}

function tripHome(trip: { id: number, startDate: string, endDate: string | null, mode: Trip['mode'] }, day: string) {
  const moves = listHomes(db)
  return {
    tripId: trip.id,
    from: placedHome(moves, trip.startDate),
    to: trip.endDate && trip.endDate < day
      ? placedHome(moves, trip.endDate)
      : null,
    mode: trip.mode ?? undefined,
  }
}

function guest(locals: App.Locals) {
  if (!locals.user)
    redirect(303, resolve('/login'))
  return locals.user
}

export const actions: Actions = {
  follow: ({ params, locals }) => {
    const user = guest(locals)
    const trip = visibleTrip(params.slug, user, locals.locale)
    if (user.role !== 'owner')
      follow(db, user.id, trip.id)
  },
  unfollow: ({ params, locals }) => {
    const user = guest(locals)
    const trip = visibleTrip(params.slug, user, locals.locale)
    unfollow(db, user.id, trip.id)
  },
}
