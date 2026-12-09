import type { SQL } from 'drizzle-orm'
import type { PgTable } from 'drizzle-orm/pg-core'
import type { PageServerLoad } from './$types'
import { and, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import { today, tripPhase } from '#lib/itinerary.ts'
import { admin } from '#lib/server/auth/guard.ts'
import { db } from '#lib/server/db/index.ts'
import { apiKeys, destinations, guests, invites, notifications, stops, trips, users } from '#lib/server/db/schema.ts'
import { MAX_ATTEMPTS } from '#lib/server/notifications.ts'
import { photoRoom } from '#lib/server/photos.ts'
import { apiKeysEditableBy, canManageTravellers, canRunOutbox, destinationsEditableBy, guestsEditableBy, invitesEditableBy, tripsEditableBy } from '#lib/server/policy.ts'

export const load: PageServerLoad = async ({ locals }) => {
  const user = admin(locals)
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
  }).from(trips).where(tripsEditableBy(user)).orderBy(desc(trips.startDate))
  const dated = allTrips.length
    ? await db.select({ tripId: stops.tripId, arriveOn: stops.arriveOn, departOn: stops.departOn })
        .from(stops)
        .where(inArray(stops.tripId, allTrips.map(trip => trip.id)))
    : []
  const phased = allTrips.map(trip => ({
    ...trip,
    phase: tripPhase(trip, day, dated.filter(stop => stop.tripId === trip.id)),
  }))

  // Postcards about my own trips and places
  const unsent = and(isNull(notifications.sentAt), or(
    sql`${notifications.tripId} in (select ${trips.id} from ${trips} where ${tripsEditableBy(user)})`,
    and(eq(notifications.kind, 'destination'), sql`${notifications.refId} in (select ${destinations.id} from ${destinations} where ${destinationsEditableBy(user)})`),
  ))

  // A space with a limit says how close to it it is. Mine has none
  const room = await photoRoom(db, user.id)

  return {
    now: now.toISOString(),
    photos: room.limit === null
      ? null
      : { used: room.used, limit: room.limit },
    trips: {
      total: allTrips.length,
      underway: phased.find(trip => trip.phase === 'now')?.title ?? null,
      next: phased.findLast(trip => trip.phase === 'next')?.title ?? null,
    },
    someday: {
      total: await total(destinations, destinationsEditableBy(user)),
      planned: await total(destinations, and(destinationsEditableBy(user), isNotNull(destinations.tripId))),
    },
    guests: await total(guests, guestsEditableBy(user)),
    openInvites: await total(invites, and(invitesEditableBy(user), isNull(invites.usedAt), or(isNull(invites.expiresAt), gt(invites.expiresAt, now.toISOString())))),
    // The outbox is the site's, so a traveller's overview leaves it out
    notifications: canRunOutbox(user)
      ? {
          waiting: await total(notifications, and(unsent, lt(notifications.attempts, MAX_ATTEMPTS))),
          gaveUp: await total(notifications, and(unsent, gte(notifications.attempts, MAX_ATTEMPTS))),
        }
      : null,
    activeKeys: await total(apiKeys, and(apiKeysEditableBy(user), isNull(apiKeys.revokedAt))),
    travellers: canManageTravellers(user)
      ? await total(users, eq(users.space, 'active'))
      : 0,
  }
}
