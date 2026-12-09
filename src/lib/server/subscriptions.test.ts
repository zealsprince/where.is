import type { Db } from './db/client.ts'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { destinations, notifications, subscriptions, trips, users } from './db/schema.ts'
import { testDb, testOwner } from './db/testing.ts'
import { follow, followDestination, followsEverything, isFollowing, unfollow, unsubscribeAll, unsubscriber, unsubscribeToken } from './subscriptions.ts'

let db: Db
let ownerId: number
let userId: number
let tripIds: number[]

beforeEach(async () => {
  db = await testDb()
  ownerId = (await testOwner(db)).id
  userId = (await db.insert(users).values({ email: 'sam@example.com' }).returning())[0].id
  tripIds = (await db.insert(trips).values([
    {
      ownerId,
      slug: 'one',
      title: 'One',
      startDate: '2026-01-01',
    },
    {
      ownerId,
      slug: 'two',
      title: 'Two',
      startDate: '2026-02-01',
    },
  ]).returning()).map(trip => trip.id)
})

const rows = async () => await db.select().from(subscriptions).where(eq(subscriptions.userId, userId))

describe('subscriptions', () => {
  it('follows and unfollows a trip, both idempotent', async () => {
    await follow(db, userId, tripIds[0])
    await follow(db, userId, tripIds[0])
    expect(await rows()).toHaveLength(1)
    expect(await isFollowing(db, userId, tripIds[0])).toBe(true)
    expect(await isFollowing(db, userId, tripIds[1])).toBe(false)

    await unfollow(db, userId, tripIds[0])
    await unfollow(db, userId, tripIds[0])
    expect(await rows()).toHaveLength(0)
    expect(await isFollowing(db, userId, tripIds[0])).toBe(false)
  })

  it('keeps one everything row per user', async () => {
    await follow(db, userId, null)
    await follow(db, userId, null)
    await follow(db, userId, tripIds[1])
    expect(await rows()).toHaveLength(2)
    expect(await followsEverything(db, userId)).toBe(true)
    expect(await isFollowing(db, userId, tripIds[1])).toBe(true)

    await unfollow(db, userId, null)
    expect(await followsEverything(db, userId)).toBe(false)
    expect(await isFollowing(db, userId, tripIds[1])).toBe(true)
  })

  it('goes away with the trip', async () => {
    await follow(db, userId, tripIds[0])
    await db.delete(trips).where(eq(trips.id, tripIds[0]))
    expect(await rows()).toHaveLength(0)
  })
})

describe('unsubscribing by link', () => {
  it('hands out one token per user and keeps it', async () => {
    const token = await unsubscribeToken(db, userId)

    expect(token).toMatch(/^[\w-]{43}$/)
    expect(await unsubscribeToken(db, userId)).toBe(token)
    expect(await unsubscriber(db, token)).toEqual({ id: userId })
    expect(await unsubscriber(db, 'nope')).toBeUndefined()
  })

  it('drops every follow and whatever was still queued, and leaves other people alone', async () => {
    const [other] = await db.insert(users).values({ email: 'alex@example.com' }).returning()
    const [place] = await db.insert(destinations).values({ ownerId, name: 'Svalbard' }).returning()
    await follow(db, userId, null)
    await follow(db, userId, tripIds[0])
    await followDestination(db, userId, place.id)
    await follow(db, other.id, tripIds[0])
    await db.insert(notifications).values([
      { userId, kind: 'trip', tripId: tripIds[0] },
      {
        userId,
        kind: 'trip',
        tripId: tripIds[1],
        sentAt: '2026-05-01T10:00:00.000Z',
      },
      { userId: other.id, kind: 'trip', tripId: tripIds[0] },
    ])

    expect(await unsubscribeAll(db, await unsubscribeToken(db, userId))).toBe(true)

    expect(await rows()).toEqual([])
    expect(await db.select().from(subscriptions)).toHaveLength(1)
    expect(await db.select({ userId: notifications.userId, sentAt: notifications.sentAt }).from(notifications)).toEqual([
      { userId, sentAt: '2026-05-01T10:00:00.000Z' },
      { userId: other.id, sentAt: null },
    ])
  })

  it('does nothing for a token it does not know', async () => {
    await follow(db, userId, null)

    expect(await unsubscribeAll(db, 'nope')).toBe(false)
    expect(await rows()).toHaveLength(1)
  })
})
