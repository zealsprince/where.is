import type { Db } from './db/client.ts'
import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { subscriptions } from './db/schema.ts'

// A null trip id is the "every trip" subscription, as long as it isn't a destination one
function matches(userId: number, tripId: number | null) {
  return and(
    eq(subscriptions.userId, userId),
    isNull(subscriptions.destinationId),
    tripId === null
      ? isNull(subscriptions.tripId)
      : eq(subscriptions.tripId, tripId),
  )
}

function matchesDestination(userId: number, destinationId: number) {
  return and(eq(subscriptions.userId, userId), eq(subscriptions.destinationId, destinationId))
}

export function isFollowing(db: Db, userId: number, tripId: number | null) {
  return Boolean(db.select({ id: subscriptions.id }).from(subscriptions).where(matches(userId, tripId)).get())
}

export function follow(db: Db, userId: number, tripId: number | null) {
  db.transaction((tx) => {
    if (tx.select({ id: subscriptions.id }).from(subscriptions).where(matches(userId, tripId)).get())
      return
    tx.insert(subscriptions).values({ userId, tripId }).run()
  })
}

export function unfollow(db: Db, userId: number, tripId: number | null) {
  db.delete(subscriptions).where(matches(userId, tripId)).run()
}

export function followedTripIds(db: Db, userId: number) {
  return db.select({ tripId: subscriptions.tripId })
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, userId), isNotNull(subscriptions.tripId)))
    .all()
    .map(row => row.tripId!)
}

export function followsEverything(db: Db, userId: number) {
  return isFollowing(db, userId, null)
}

export function isFollowingDestination(db: Db, userId: number, destinationId: number) {
  return Boolean(db.select({ id: subscriptions.id }).from(subscriptions).where(matchesDestination(userId, destinationId)).get())
}

export function followDestination(db: Db, userId: number, destinationId: number) {
  db.insert(subscriptions).values({ userId, destinationId }).onConflictDoNothing().run()
}

export function unfollowDestination(db: Db, userId: number, destinationId: number) {
  db.delete(subscriptions).where(matchesDestination(userId, destinationId)).run()
}

export function destinationFollowerIds(db: Pick<Db, 'select'>, destinationId: number) {
  return db.select({ userId: subscriptions.userId })
    .from(subscriptions)
    .where(eq(subscriptions.destinationId, destinationId))
    .all()
    .map(row => row.userId)
}
