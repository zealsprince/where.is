import { describe, expect, it } from 'vitest'
import { dayTripPins, dayTrips, journalEntries, notifications, stops, trips, users } from './schema.ts'
import { seed } from './seed.ts'
import { TEST_DB, testDb, testOwner } from './testing.ts'

describe('seed', () => {
  it('inserts one trip with ordered stops and stays idempotent', async () => {
    const db = await testDb()
    const owner = await testOwner(db)
    await seed(db, owner.id)
    await seed(db, owner.id)

    const allTrips = await db.select().from(trips)
    expect(allTrips).toHaveLength(1)

    const tripStops = await db.select().from(stops).orderBy(stops.position)
    expect(tripStops.length).toBeGreaterThanOrEqual(3)
    expect(tripStops.every(stop => stop.tripId === allTrips[0].id)).toBe(true)
    expect(tripStops.map(stop => stop.position)).toEqual(tripStops.map((_, i) => i + 1))
    expect(tripStops.map(stop => stop.name)).toEqual(['Porto', 'Coimbra', 'Lisbon'])

    const entries = await db.select().from(journalEntries).orderBy(journalEntries.date)
    expect(entries).toHaveLength(2)
    expect(entries.every(entry => entry.tripId === allTrips[0].id)).toBe(true)
    expect(entries.map(entry => entry.stopId)).toEqual([tripStops[0].id, null])

    const seededDayTrips = await db.select().from(dayTrips)
    expect(seededDayTrips).toHaveLength(1)
    expect(seededDayTrips[0]).toMatchObject({ stopId: tripStops[2].id, title: 'Out to Sintra', position: 1 })
    const pins = await db.select().from(dayTripPins).orderBy(dayTripPins.position)
    expect(pins.map(({ name, lat, lng, position, dayTripId }) => ({ name, lat, lng, position, dayTripId }))).toEqual([
      {
        name: 'Sintra',
        lat: 38.7971,
        lng: -9.3904,
        position: 1,
        dayTripId: seededDayTrips[0].id,
      },
      {
        name: 'Cabo da Roca',
        lat: 38.7804,
        lng: -9.4989,
        position: 2,
        dayTripId: seededDayTrips[0].id,
      },
    ])
  })
})

describe('migrations', () => {
  it('let a notification go without a trip', async () => {
    const db = await testDb()
    const [user] = await db.insert(users).values({ email: 'guest@example.com' }).returning()
    const [row] = await db.insert(notifications).values({
      userId: user.id,
      kind: 'destination',
      tripId: null,
      refId: 1,
    }).returning()
    expect(row.tripId).toBeNull()
    expect(await db.select().from(notifications)).toHaveLength(1)
  })
})

describe('transactions', () => {
  it('keep a write from elsewhere out while they wait on something', async () => {
    const db = await testDb()
    let opened!: () => void
    let resume!: () => void
    const open = new Promise<void>(resolve => opened = resolve)
    const paused = new Promise<void>(resolve => resume = resolve)

    const failing = db.transaction(async (tx) => {
      await tx.insert(users).values({ email: 'inside@example.com' })
      opened()
      await paused
      throw new Error('rolled back')
    })

    // Sent while the transaction is open, and has to outlive its rollback
    await open
    const outside = db.insert(users).values({ email: 'outside@example.com' }).execute()
    await new Promise(resolve => setTimeout(resolve, 20))
    resume()

    await expect(failing).rejects.toThrow('rolled back')
    await outside
    expect(await db.select({ email: users.email }).from(users)).toEqual([
      { email: 'outside@example.com' },
    ])
  })

  // Postgres runs them side by side on connections of their own. SQLite has the one connection, so they take turns
  it.runIf(TEST_DB === 'sqlite')('take turns on SQLite', async () => {
    const db = await testDb()
    const order: string[] = []

    const step = (name: string) => db.transaction(async (tx) => {
      order.push(`${name} begins`)
      await tx.insert(users).values({ email: `${name}@example.com` })
      await new Promise(resolve => setTimeout(resolve, 5))
      order.push(`${name} ends`)
    })

    await Promise.all([
      step('a'),
      step('b'),
    ])
    expect(order).toEqual([
      'a begins',
      'a ends',
      'b begins',
      'b ends',
    ])
  })
})
