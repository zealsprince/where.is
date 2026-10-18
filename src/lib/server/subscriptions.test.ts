import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDb } from './db/client.ts'
import { runMigrations } from './db/migrate.ts'
import { subscriptions, trips, users } from './db/schema.ts'
import { follow, followedTripIds, followsEverything, isFollowing, unfollow } from './subscriptions.ts'

let db: ReturnType<typeof createDb>
let userId: number
let tripIds: number[]

beforeEach(() => {
  db = createDb(':memory:')
  runMigrations(db)
  userId = db.insert(users).values({ email: 'sam@example.com' }).returning().get().id
  tripIds = db.insert(trips).values([
    { slug: 'one', title: 'One', startDate: '2026-01-01' },
    { slug: 'two', title: 'Two', startDate: '2026-02-01' },
  ]).returning().all().map(trip => trip.id)
})

const rows = () => db.select().from(subscriptions).where(eq(subscriptions.userId, userId)).all()

describe('subscriptions', () => {
  it('follows and unfollows a trip, both idempotent', () => {
    follow(db, userId, tripIds[0])
    follow(db, userId, tripIds[0])
    expect(rows()).toHaveLength(1)
    expect(isFollowing(db, userId, tripIds[0])).toBe(true)
    expect(isFollowing(db, userId, tripIds[1])).toBe(false)

    unfollow(db, userId, tripIds[0])
    unfollow(db, userId, tripIds[0])
    expect(rows()).toHaveLength(0)
    expect(isFollowing(db, userId, tripIds[0])).toBe(false)
  })

  it('keeps one everything row per user', () => {
    follow(db, userId, null)
    follow(db, userId, null)
    follow(db, userId, tripIds[1])
    expect(rows()).toHaveLength(2)
    expect(followsEverything(db, userId)).toBe(true)
    expect(followedTripIds(db, userId)).toEqual([tripIds[1]])

    unfollow(db, userId, null)
    expect(followsEverything(db, userId)).toBe(false)
    expect(followedTripIds(db, userId)).toEqual([tripIds[1]])
  })

  it('goes away with the trip', () => {
    follow(db, userId, tripIds[0])
    db.delete(trips).where(eq(trips.id, tripIds[0])).run()
    expect(rows()).toHaveLength(0)
  })
})
