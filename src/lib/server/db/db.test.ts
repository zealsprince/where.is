import { describe, expect, it } from 'vitest'
import { createDb } from './client.ts'
import { runMigrations } from './migrate.ts'
import { dayTripPins, dayTrips, journalEntries, notifications, stops, trips, users } from './schema.ts'
import { seed } from './seed.ts'

describe('seed', () => {
  it('inserts one trip with ordered stops and stays idempotent', () => {
    const db = createDb(':memory:')
    runMigrations(db)
    seed(db)
    seed(db)

    const allTrips = db.select().from(trips).all()
    expect(allTrips).toHaveLength(1)

    const tripStops = db.select().from(stops).orderBy(stops.position).all()
    expect(tripStops.length).toBeGreaterThanOrEqual(3)
    expect(tripStops.every(stop => stop.tripId === allTrips[0].id)).toBe(true)
    expect(tripStops.map(stop => stop.position)).toEqual(tripStops.map((_, i) => i + 1))
    expect(tripStops.map(stop => stop.name)).toEqual(['Porto', 'Coimbra', 'Lisbon'])

    const entries = db.select().from(journalEntries).orderBy(journalEntries.date).all()
    expect(entries).toHaveLength(2)
    expect(entries.every(entry => entry.tripId === allTrips[0].id)).toBe(true)
    expect(entries.map(entry => entry.stopId)).toEqual([tripStops[0].id, null])

    const seededDayTrips = db.select().from(dayTrips).all()
    expect(seededDayTrips).toHaveLength(1)
    expect(seededDayTrips[0]).toMatchObject({ stopId: tripStops[2].id, title: 'Out to Sintra', position: 1 })
    const pins = db.select().from(dayTripPins).orderBy(dayTripPins.position).all()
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
  it('let a notification go without a trip', () => {
    const db = createDb(':memory:')
    runMigrations(db)
    const user = db.insert(users).values({ email: 'guest@example.com' }).returning().get()
    const row = db.insert(notifications).values({
      userId: user.id,
      kind: 'destination',
      tripId: null,
      refId: 1,
    }).returning().get()
    expect(row.tripId).toBeNull()
    expect(db.select().from(notifications).all()).toHaveLength(1)
  })
})
