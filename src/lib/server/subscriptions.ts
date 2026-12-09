import type { Db } from './db/client.ts'
import { and, eq, isNull } from 'drizzle-orm'
import { generateToken } from './auth/tokens.ts'
import { notifications, subscriptions, users } from './db/schema.ts'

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

export async function isFollowing(db: Db, userId: number, tripId: number | null) {
  return Boolean((await db.select({ id: subscriptions.id }).from(subscriptions).where(matches(userId, tripId)))[0])
}

export async function follow(db: Db, userId: number, tripId: number | null) {
  await db.transaction(async (tx) => {
    if ((await tx.select({ id: subscriptions.id }).from(subscriptions).where(matches(userId, tripId)))[0])
      return
    await tx.insert(subscriptions).values({ userId, tripId })
  })
}

export async function unfollow(db: Db, userId: number, tripId: number | null) {
  await db.delete(subscriptions).where(matches(userId, tripId))
}

export async function followsEverything(db: Db, userId: number) {
  return isFollowing(db, userId, null)
}

export async function isFollowingDestination(db: Db, userId: number, destinationId: number) {
  return Boolean((await db.select({ id: subscriptions.id }).from(subscriptions).where(matchesDestination(userId, destinationId)))[0])
}

export async function followDestination(db: Pick<Db, 'insert'>, userId: number, destinationId: number) {
  await db.insert(subscriptions).values({ userId, destinationId }).onConflictDoNothing()
}

export async function unfollowDestination(db: Db, userId: number, destinationId: number) {
  await db.delete(subscriptions).where(matchesDestination(userId, destinationId))
}

export async function destinationFollowerIds(db: Pick<Db, 'select'>, destinationId: number) {
  return (await db.select({ userId: subscriptions.userId })
    .from(subscriptions)
    .where(eq(subscriptions.destinationId, destinationId)))
    .map(row => row.userId)
}

// Made the first time a postcard goes out to someone, then reused in every one after it
export async function unsubscribeToken(db: Db, userId: number) {
  const existing = (await db.select({ token: users.unsubscribeToken }).from(users).where(eq(users.id, userId)))[0]?.token
  if (existing)
    return existing

  const token = generateToken()
  await db.update(users).set({ unsubscribeToken: token }).where(eq(users.id, userId))
  return token
}

export async function unsubscriber(db: Db, token: string) {
  return (await db.select({ id: users.id }).from(users).where(eq(users.unsubscribeToken, token)))[0]
}

// Every follow goes, trips and someday places alike, and so does whatever was still waiting to be sent
export async function unsubscribeAll(db: Db, token: string) {
  return db.transaction(async (tx) => {
    const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.unsubscribeToken, token))
    if (!user)
      return false

    await tx.delete(subscriptions).where(eq(subscriptions.userId, user.id))
    await tx.delete(notifications).where(and(eq(notifications.userId, user.id), isNull(notifications.sentAt)))
    return true
  })
}
