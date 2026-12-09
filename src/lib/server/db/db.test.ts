import type { DatabaseSync } from 'node:sqlite'
import { eq } from 'drizzle-orm'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { migrate } from 'drizzle-orm/node-sqlite/migrator'
import { describe, expect, it } from 'vitest'
import { createDb, openedAs } from './client.ts'
import { runMigrations } from './migrate.ts'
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

// The migration that took slugs per owner rebuilds trips, and a rebuild with foreign keys on empties every table that
// cascades off it. These start from a database as it stood the migration before, holding a trip with one of everything
describe.runIf(TEST_DB === 'sqlite')('rebuilding trips', () => {
  const REBUILD = '20261209181609_trip_slug_per_owner'

  async function beforeRebuild() {
    const db = createDb(':memory:')
    const { client } = openedAs(db) as { client: DatabaseSync }

    // Applied the way drizzle's migrator does it, with the bookkeeping it reads, and foreign keys on as createDb leaves them
    client.exec('CREATE TABLE "__drizzle_migrations" (id INTEGER PRIMARY KEY, hash text NOT NULL, created_at numeric, name text, applied_at TEXT)')
    for (const migration of readMigrationFiles({ migrationsFolder: 'drizzle' }).filter(each => each.name < REBUILD)) {
      for (const statement of migration.sql)
        client.exec(statement)
      client.prepare('INSERT INTO "__drizzle_migrations" (hash, created_at, name, applied_at) VALUES (?, ?, ?, ?)')
        .run(migration.hash, migration.folderMillis, migration.name, new Date().toISOString())
    }
    expect(client.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 })

    // Seeded in plain SQL, since the schema in the code has moved on past the tables as they stood here
    const insert = (statement: string, ...values: (string | number)[]) => Number(client.prepare(`${statement} RETURNING id`).get(...values)!.id)
    const owner = {
      id: insert('INSERT INTO users (email, role) VALUES (?, ?)', 'a@example.com', 'owner'),
    }
    const guest = insert('INSERT INTO users (email) VALUES (?)', 'guest@example.com')
    const trip = {
      id: insert('INSERT INTO trips (ownerId, slug, title, startDate) VALUES (?, ?, ?, ?)', owner.id, 'porto-2026', 'Porto', '2026-05-01'),
    }
    const stop = insert('INSERT INTO stops (tripId, position, name) VALUES (?, 1, ?)', trip.id, 'Porto')
    insert('INSERT INTO legs (tripId, segment, stopId, position, fromName, fromLat, fromLng, toName, toLat, toLng) VALUES (?, ?, ?, 1, ?, 0, 0, ?, 41.1, -8.6)', trip.id, 'arrive', stop, 'Home', 'Porto')
    const dayTrip = insert('INSERT INTO day_trips (stopId, position, title) VALUES (?, 1, ?)', stop, 'Out to Braga')
    insert('INSERT INTO day_trip_pins (dayTripId, position, name, lat, lng) VALUES (?, 1, ?, 41.5, -8.4)', dayTrip, 'Braga')
    const entry = insert('INSERT INTO journal_entries (tripId, stopId, date, body) VALUES (?, ?, ?, ?)', trip.id, stop, '2026-05-01', 'Arrived')
    insert('INSERT INTO photos (tripId, stopId, entryId, position, width, height) VALUES (?, ?, ?, 1, 4, 3)', trip.id, stop, entry)
    insert('INSERT INTO destinations (ownerId, name, tripId) VALUES (?, ?, ?)', owner.id, 'Porto', trip.id)
    insert('INSERT INTO subscriptions (userId, tripId) VALUES (?, ?)', guest, trip.id)
    insert('INSERT INTO notifications (userId, kind, tripId) VALUES (?, ?, ?)', guest, 'trip', trip.id)
    insert('INSERT INTO trip_members (tripId, userId) VALUES (?, ?)', trip.id, guest)

    return { db, client, owner, trip }
  }

  function children(client: DatabaseSync) {
    const rows = (table: string) => Number(client.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n)
    return {
      trips: rows('trips'),
      stops: rows('stops'),
      legs: rows('legs'),
      dayTrips: rows('day_trips'),
      pins: rows('day_trip_pins'),
      entries: rows('journal_entries'),
      photos: rows('photos'),
      subscriptions: rows('subscriptions'),
      notifications: rows('notifications'),
      members: rows('trip_members'),
      planned: client.prepare('SELECT tripId FROM destinations').all().map(row => row.tripId),
    }
  }

  const everything = (tripId: number) => ({
    trips: 1,
    stops: 1,
    legs: 1,
    dayTrips: 1,
    pins: 1,
    entries: 1,
    photos: 1,
    subscriptions: 1,
    notifications: 1,
    members: 1,
    planned: [tripId],
  })

  it('keeps everything hanging off a trip, and makes slugs one owner\'s', async () => {
    const { db, client, owner, trip } = await beforeRebuild()

    await runMigrations(db)

    expect(children(client)).toEqual(everything(trip.id))
    expect(client.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 })
    expect(client.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    expect(client.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' })

    // Deleting the trip still cascades, so the children point at the rebuilt table
    const other = await testOwner(db, 'other@example.com')
    await db.insert(trips).values({
      ownerId: other.id,
      slug: 'porto-2026',
      title: 'Also Porto',
      startDate: '2026-06-01',
    })
    await expect(db.insert(trips).values({
      ownerId: owner.id,
      slug: 'porto-2026',
      title: 'Porto again',
      startDate: '2026-07-01',
    })).rejects.toThrow()

    await db.delete(trips).where(eq(trips.id, trip.id))
    expect((await db.select().from(stops)).length).toBe(0)
  })

  it('does nothing the second time', async () => {
    const { db, client, trip } = await beforeRebuild()

    await runMigrations(db)
    await runMigrations(db)

    expect(children(client)).toEqual(everything(trip.id))
  })

  // What runMigrations guards against: the migrator run straight on a connection with foreign keys on. The migration
  // refuses and rolls back, where the rebuild on its own would empty every table above
  it('refuses to rebuild with foreign keys on', async () => {
    const { client, trip } = await beforeRebuild()

    expect(() => migrate(drizzle({ client }), { migrationsFolder: 'drizzle' })).toThrow()

    expect(children(client)).toEqual(everything(trip.id))
    expect(client.prepare('SELECT name FROM "__drizzle_migrations" WHERE name = ?').get(REBUILD)).toBeUndefined()
  })
})
