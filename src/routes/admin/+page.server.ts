import type { SQL } from 'drizzle-orm'
import type { PgTable } from 'drizzle-orm/pg-core'
import type { PageServerLoad } from './$types'
import { and, count, desc, eq, gt, gte, isNotNull, isNull, lt, or } from 'drizzle-orm'
import { today, tripPhase } from '#lib/itinerary.ts'
import { db } from '#lib/server/db/index.ts'
import { apiKeys, destinations, invites, notifications, stops, trips, users } from '#lib/server/db/schema.ts'
import { MAX_ATTEMPTS } from '#lib/server/notifications.ts'

export const load: PageServerLoad = async () => {
  const now = new Date()
  const day = today(now)
  const total = async (table: PgTable, where?: SQL) =>
    (await db.select({
      total: count(),
    }).from(table).where(where))[0]?.total ?? 0

  // Newest first, so the trip that's underway is the first match and the next one up is the last
  const allTrips = await db.select({
    id: trips.id,
    title: trips.title,
    startDate: trips.startDate,
    endDate: trips.endDate,
  }).from(trips).orderBy(desc(trips.startDate))
  const dated = await db.select({ tripId: stops.tripId, arriveOn: stops.arriveOn, departOn: stops.departOn }).from(stops)
  const phased = allTrips.map(trip => ({
    ...trip,
    phase: tripPhase(trip, day, dated.filter(stop => stop.tripId === trip.id)),
  }))

  const unsent = isNull(notifications.sentAt)

  return {
    now: now.toISOString(),
    trips: {
      total: allTrips.length,
      underway: phased.find(trip => trip.phase === 'now')?.title ?? null,
      next: phased.findLast(trip => trip.phase === 'next')?.title ?? null,
    },
    someday: {
      total: await total(destinations),
      planned: await total(destinations, isNotNull(destinations.tripId)),
    },
    guests: await total(users, eq(users.role, 'guest')),
    openInvites: await total(invites, and(isNull(invites.usedAt), or(isNull(invites.expiresAt), gt(invites.expiresAt, now.toISOString())))),
    notifications: {
      waiting: await total(notifications, and(unsent, lt(notifications.attempts, MAX_ATTEMPTS))),
      gaveUp: await total(notifications, and(unsent, gte(notifications.attempts, MAX_ATTEMPTS))),
    },
    activeKeys: await total(apiKeys, isNull(apiKeys.revokedAt)),
  }
}
