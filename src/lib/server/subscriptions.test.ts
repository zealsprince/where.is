import type { Db } from './db/client.ts'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { removeGuest } from './auth/guests.ts'
import { ensureOwner } from './auth/owner.ts'
import { destinations, guests, notifications, subscriptions, trips, users } from './db/schema.ts'
import { testDb, testGuest, testOwner, testTraveller } from './db/testing.ts'
import { recipientsFor } from './notifications.ts'
import { setSpacesMode } from './policy.ts'
import { deleteSpace, followableSpaces } from './spaces.ts'
import { createLocalStorage } from './storage/client.ts'
import { follow, followDestination, followEverything, followsEverything, isFollowing, unfollow, unfollowEverything, unsubscribeAll, unsubscriber, unsubscribeToken } from './subscriptions.ts'

vi.mock('$app/env/private', () => ({
  ORIGIN: 'https://where.example',
  OWNER_EMAIL: 'owner@example.com',
  RESEND_API_KEY: undefined,
  EMAIL_FROM: 'test@example.com',
}))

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
    await followEverything(db, userId, ownerId)
    await followEverything(db, userId, ownerId)
    await follow(db, userId, tripIds[1])
    expect(await rows()).toHaveLength(2)
    expect(await followsEverything(db, userId, ownerId)).toBe(true)
    expect(await isFollowing(db, userId, tripIds[1])).toBe(true)

    await unfollowEverything(db, userId, ownerId)
    expect(await followsEverything(db, userId, ownerId)).toBe(false)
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
    await followEverything(db, userId, ownerId)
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
    await followEverything(db, userId, ownerId)

    expect(await unsubscribeAll(db, 'nope')).toBe(false)
    expect(await rows()).toHaveLength(1)
  })
})

describe('following everything in one space', () => {
  let sam: Awaited<ReturnType<typeof testTraveller>>
  let theirs: number

  beforeEach(async () => {
    setSpacesMode('invite')
    sam = await testTraveller(db, 'traveller@example.com', 'sam')
    theirs = (await db.insert(trips).values({
      ownerId: sam.id,
      slug: 'three',
      title: 'Three',
      startDate: '2026-03-01',
      visibility: 'public',
    }).returning())[0].id
    await db.update(trips).set({ visibility: 'public' })
  })

  afterEach(() => setSpacesMode('off'))

  const hears = async (tripId: number) => (await recipientsFor(db, tripId)).map(row => row.id)

  it('hears about the space it was chosen in and no other', async () => {
    await followEverything(db, userId, ownerId)
    expect(await hears(tripIds[0])).toContain(userId)
    expect(await hears(theirs)).not.toContain(userId)

    await unfollowEverything(db, userId, ownerId)
    await followEverything(db, userId, sam.id)
    expect(await hears(tripIds[0])).not.toContain(userId)
    expect(await hears(theirs)).toContain(userId)
    expect(await followsEverything(db, userId, ownerId)).toBe(false)
  })

  it('offers mine, and a traveller\'s once I\'m their guest or already follow them, never my own', async () => {
    const reader = { id: userId, role: 'guest' as const }
    expect(await followableSpaces(db, reader)).toEqual([
      { handle: null, name: null, following: false },
    ])

    await db.insert(guests).values({ ownerId: sam.id, guestId: userId })
    await followEverything(db, userId, sam.id)
    expect(await followableSpaces(db, reader)).toEqual([
      { handle: null, name: null, following: false },
      { handle: 'sam', name: null, following: true },
    ])
    expect((await followableSpaces(db, sam)).map(space => space.handle)).toEqual([null])

    // Off, there's mine and nothing else
    setSpacesMode('off')
    expect((await followableSpaces(db, reader)).map(space => space.handle)).toEqual([null])
  })

  it('goes when the traveller shows the follower out, and leaves mine', async () => {
    await testGuest(db, sam.id, 'both@example.com')
    const [both] = await db.select().from(users).where(eq(users.email, 'both@example.com'))
    await db.insert(guests).values({ ownerId, guestId: both.id })
    await followEverything(db, both.id, ownerId)
    await followEverything(db, both.id, sam.id)

    await removeGuest(db, sam, both.id)
    expect(await followsEverything(db, both.id, sam.id)).toBe(false)
    expect(await followsEverything(db, both.id, ownerId)).toBe(true)
  })

  it('keeps a traveller\'s account and trips when the only host they have shows them out', async () => {
    const [owner] = await db.select().from(users).where(eq(users.id, ownerId))
    await db.insert(guests).values({ ownerId, guestId: sam.id })

    // Deleting the account would trip over the trips that name it, and take the whole removal down with it
    expect(await removeGuest(db, owner, sam.id)).toMatchObject({ id: sam.id })

    expect(await db.select({ id: guests.id }).from(guests).where(eq(guests.guestId, sam.id))).toEqual([])
    expect(await db.select({ space: users.space }).from(users).where(eq(users.id, sam.id))).toEqual([
      { space: 'active' },
    ])
    expect(await db.select({ slug: trips.slug }).from(trips).where(eq(trips.ownerId, sam.id))).toEqual([
      { slug: 'three' },
    ])
  })

  it('goes with the space when it\'s deleted', async () => {
    await followEverything(db, userId, sam.id)
    await followEverything(db, userId, ownerId)
    const [owner] = await db.select().from(users).where(eq(users.id, ownerId))

    await deleteSpace(db, owner, createLocalStorage('/nonexistent'), sam.id, 'sam')
    expect(await db.select({ spaceId: subscriptions.spaceId }).from(subscriptions)).toEqual([
      { spaceId: ownerId },
    ])
  })

  it('moves to the new owner when the site is handed over', async () => {
    await followEverything(db, userId, ownerId)
    await followEverything(db, userId, sam.id)
    const next = await ensureOwner(db, 'next@example.com')

    expect(await followsEverything(db, userId, next.id)).toBe(true)
    expect(await followsEverything(db, userId, sam.id)).toBe(true)
  })
})
