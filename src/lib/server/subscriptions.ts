import type { Db } from './db/client.ts'
import { and, eq, isNull } from 'drizzle-orm'
import { generateToken } from './auth/tokens.ts'
import { notifications, subscriptions, users } from './db/schema.ts'

function matches(userId: number, tripId: number) {
  return and(eq(subscriptions.userId, userId), eq(subscriptions.tripId, tripId))
}

// The row with neither a trip nor a place follows everything in one space, the one spaceId names. A space is its
// owner's user id, mine included
export function followsAll(spaceId?: number) {
  return and(
    isNull(subscriptions.tripId),
    isNull(subscriptions.destinationId),
    spaceId === undefined
      ? undefined
      : eq(subscriptions.spaceId, spaceId),
  )!
}

function matchesAll(userId: number, spaceId: number) {
  return and(eq(subscriptions.userId, userId), followsAll(spaceId))
}

function matchesDestination(userId: number, destinationId: number) {
  return and(eq(subscriptions.userId, userId), eq(subscriptions.destinationId, destinationId))
}

export async function isFollowing(db: Db, userId: number, tripId: number) {
  return Boolean((await db.select({ id: subscriptions.id }).from(subscriptions).where(matches(userId, tripId)))[0])
}

export async function follow(db: Db, userId: number, tripId: number) {
  await db.insert(subscriptions).values({ userId, tripId }).onConflictDoNothing()
}

export async function unfollow(db: Db, userId: number, tripId: number) {
  await db.delete(subscriptions).where(matches(userId, tripId))
}

export async function followsEverything(db: Pick<Db, 'select'>, userId: number, spaceId: number) {
  return Boolean((await db.select({ id: subscriptions.id }).from(subscriptions).where(matchesAll(userId, spaceId)))[0])
}

// SQLite lets more than one null through a unique index, so the code keeps it to one row a space
export async function followEverything(db: Db, userId: number, spaceId: number) {
  await db.transaction(async (tx) => {
    if (await followsEverything(tx, userId, spaceId))
      return
    await tx.insert(subscriptions).values({ userId, spaceId })
  })
}

export async function unfollowEverything(db: Db, userId: number, spaceId: number) {
  await db.delete(subscriptions).where(matchesAll(userId, spaceId))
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
