import type { Db } from './db/client.ts'
import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { subscriptions } from './db/schema.ts'

// A null trip id is the "every trip" subscription
function matches(userId: number, tripId: number | null) {
  return and(
    eq(subscriptions.userId, userId),
    tripId === null
      ? isNull(subscriptions.tripId)
      : eq(subscriptions.tripId, tripId),
  )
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
