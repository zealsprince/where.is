import type { MessageKey } from '#lib/i18n/index.ts'
import { asc, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addDayTrip,
  addDayTripPin,
  dayTripInTrip,
  dayTripsForTrip,
  deleteDayTrip,
  deleteDayTripPin,
  moveDayTrip,
  moveDayTripPin,
  pinInTrip,
  updateDayTrip,
  updateDayTripPin,
} from './daytrips.ts'
import { createDb } from './db/client.ts'
import { runMigrations } from './db/migrate.ts'
import { dayTripPins, dayTrips, trips } from './db/schema.ts'
import { addStop, createTrip, deleteStop, ValidationError } from './trips.ts'

let db: ReturnType<typeof createDb>

beforeEach(() => {
  db = createDb(':memory:')
  runMigrations(db)
})

function expectInvalid(run: () => unknown, key: MessageKey) {
  try {
    run()
  }
  catch (error) {
    expect(error).toBeInstanceOf(ValidationError)
    expect((error as ValidationError).key).toBe(key)
    return
  }
  throw new Error(`expected ${key}`)
}

const updatedAt = (id: number) => db.select({ updatedAt: trips.updatedAt }).from(trips).where(eq(trips.id, id)).get()!.updatedAt

const BEFORE = '2000-01-01T00:00:00.000Z'

function age(id: number) {
  db.update(trips).set({ updatedAt: BEFORE }).where(eq(trips.id, id)).run()
}

function titles(stopId: number) {
  return db.select({ title: dayTrips.title, position: dayTrips.position })
    .from(dayTrips)
    .where(eq(dayTrips.stopId, stopId))
    .orderBy(asc(dayTrips.position))
    .all()
}

function pinNames(dayTripId: number) {
  return db.select({ name: dayTripPins.name, position: dayTripPins.position })
    .from(dayTripPins)
    .where(eq(dayTripPins.dayTripId, dayTripId))
    .orderBy(asc(dayTripPins.position))
    .all()
}

function setup() {
  const trip = createTrip(db, { title: 'Coast', startDate: '2026-05-08' })
  const porto = addStop(db, trip.id, { name: 'Porto' })
  const lisbon = addStop(db, trip.id, { name: 'Lisbon', country: 'Portugal' })
  return { trip, porto, lisbon }
}

function pin(name: string, lat = 38.8, lng = -9.4) {
  return {
    name,
    lat: String(lat),
    lng: String(lng),
  }
}

describe('day trips', () => {
  it('adds in order with trimmed values and bumps the trip', () => {
    const { trip, lisbon } = setup()
    age(trip.id)
    const sintra = addDayTrip(db, lisbon.id, { title: ' Out to Sintra ', date: '2026-05-14', note: ' ' })
    addDayTrip(db, lisbon.id, { title: 'Cascais' })
    expect(sintra).toMatchObject({
      title: 'Out to Sintra',
      date: '2026-05-14',
      note: null,
      position: 1,
    })
    expect(titles(lisbon.id)).toEqual([
      { title: 'Out to Sintra', position: 1 },
      { title: 'Cascais', position: 2 },
    ])
    expect(updatedAt(trip.id) > BEFORE).toBe(true)
    expect(addDayTrip(db, 999, { title: 'Nowhere' })).toBeUndefined()
  })

  it('updates and bumps the trip', () => {
    const { trip, lisbon } = setup()
    const dayTrip = addDayTrip(db, lisbon.id, { title: 'Sintra' })!
    age(trip.id)
    expect(updateDayTrip(db, dayTrip.id, { title: 'Sintra', note: 'Palaces' })).toMatchObject({ note: 'Palaces', position: 1 })
    expect(updatedAt(trip.id) > BEFORE).toBe(true)
    expect(updateDayTrip(db, 999, { title: 'x' })).toBeUndefined()
  })

  it('validates title and date', () => {
    const { lisbon } = setup()
    expectInvalid(() => addDayTrip(db, lisbon.id, { title: ' ' }), 'errors.titleRequired')
    expectInvalid(() => addDayTrip(db, lisbon.id, { title: 'x', date: '2026-02-30' }), 'errors.invalidDate')
    expect(titles(lisbon.id)).toHaveLength(0)
  })

  it('renumbers after a delete and swaps on move', () => {
    const { trip, lisbon } = setup()
    const [a, b, c, d] = ['A', 'B', 'C', 'D'].map(title => addDayTrip(db, lisbon.id, { title })!)
    age(trip.id)
    expect(deleteDayTrip(db, b.id)).toBe(true)
    expect(deleteDayTrip(db, b.id)).toBe(false)
    expect(updatedAt(trip.id) > BEFORE).toBe(true)
    expect(titles(lisbon.id)).toEqual([
      { title: 'A', position: 1 },
      { title: 'C', position: 2 },
      { title: 'D', position: 3 },
    ])

    expect(moveDayTrip(db, d.id, 'up')).toBe(true)
    expect(moveDayTrip(db, a.id, 'up')).toBe(false)
    expect(moveDayTrip(db, c.id, 'down')).toBe(false)
    expect(moveDayTrip(db, a.id, 'down')).toBe(true)
    expect(titles(lisbon.id).map(row => row.title)).toEqual(['D', 'A', 'C'])
  })

  it('keeps the order separate per stop', () => {
    const { porto, lisbon } = setup()
    const first = addDayTrip(db, porto.id, { title: 'Braga' })!
    addDayTrip(db, lisbon.id, { title: 'Sintra' })
    expect(moveDayTrip(db, first.id, 'down')).toBe(false)
    expect(titles(lisbon.id)).toEqual([
      { title: 'Sintra', position: 1 },
    ])
  })

  it('goes with its stop, pins and all', () => {
    const { lisbon } = setup()
    const dayTrip = addDayTrip(db, lisbon.id, { title: 'Sintra' })!
    addDayTripPin(db, dayTrip.id, pin('Sintra'))
    deleteStop(db, lisbon.id)
    expect(db.select().from(dayTrips).all()).toHaveLength(0)
    expect(db.select().from(dayTripPins).all()).toHaveLength(0)
  })
})

describe('day trip pins', () => {
  it('appends, updates, renumbers and moves, bumping the trip each time', () => {
    const { trip, lisbon } = setup()
    const dayTrip = addDayTrip(db, lisbon.id, { title: 'Sintra' })!
    const [a, b, c] = ['A', 'B', 'C'].map(name => addDayTripPin(db, dayTrip.id, pin(name))!)
    expect(a).toMatchObject({
      name: 'A',
      position: 1,
      lat: 38.8,
      lng: -9.4,
      note: null,
    })
    expect(pinNames(dayTrip.id).map(row => row.position)).toEqual([1, 2, 3])

    age(trip.id)
    expect(updateDayTripPin(db, a.id, {
      ...pin('A', 38.79, -9.39),
      note: 'Pena',
    })).toMatchObject({ lat: 38.79, note: 'Pena' })
    expect(updatedAt(trip.id) > BEFORE).toBe(true)

    age(trip.id)
    expect(moveDayTripPin(db, c.id, 'up')).toBe(true)
    expect(updatedAt(trip.id) > BEFORE).toBe(true)
    expect(moveDayTripPin(db, a.id, 'up')).toBe(false)
    expect(pinNames(dayTrip.id).map(row => row.name)).toEqual(['A', 'C', 'B'])

    age(trip.id)
    expect(deleteDayTripPin(db, a.id)).toBe(true)
    expect(deleteDayTripPin(db, a.id)).toBe(false)
    expect(updatedAt(trip.id) > BEFORE).toBe(true)
    expect(pinNames(dayTrip.id)).toEqual([
      { name: 'C', position: 1 },
      { name: 'B', position: 2 },
    ])
    expect(addDayTripPin(db, 999, pin('x'))).toBeUndefined()
    expect(moveDayTripPin(db, b.id, 'down')).toBe(false)
  })

  it('needs a name and both coordinates', () => {
    const { lisbon } = setup()
    const dayTrip = addDayTrip(db, lisbon.id, { title: 'Sintra' })!
    expectInvalid(() => addDayTripPin(db, dayTrip.id, { name: ' ', lat: '1', lng: '1' }), 'errors.nameRequired')
    expectInvalid(() => addDayTripPin(db, dayTrip.id, { name: 'x', lat: '', lng: '' }), 'errors.pinNeedsCoordinates')
    expectInvalid(() => addDayTripPin(db, dayTrip.id, { name: 'x', lat: '1', lng: '' }), 'errors.invalidCoordinates')
    expectInvalid(() => addDayTripPin(db, dayTrip.id, { name: 'x', lat: '91', lng: '1' }), 'errors.invalidCoordinates')
    expect(pinNames(dayTrip.id)).toHaveLength(0)
  })

  it('tells which trip a day trip or pin belongs to', () => {
    const { trip, lisbon } = setup()
    const other = createTrip(db, { title: 'Elsewhere', startDate: '2026-06-01' })
    const dayTrip = addDayTrip(db, lisbon.id, { title: 'Sintra' })!
    const sintra = addDayTripPin(db, dayTrip.id, pin('Sintra'))!
    expect(dayTripInTrip(db, dayTrip.id, trip.id)).toBe(true)
    expect(dayTripInTrip(db, dayTrip.id, other.id)).toBe(false)
    expect(pinInTrip(db, sintra.id, trip.id)).toBe(true)
    expect(pinInTrip(db, sintra.id, other.id)).toBe(false)
    expect(pinInTrip(db, 999, trip.id)).toBe(false)
  })
})

describe('dayTripsForTrip', () => {
  it('groups day trips by stop with labelled pins in order', () => {
    const { trip, porto, lisbon } = setup()
    const other = createTrip(db, { title: 'Elsewhere', startDate: '2026-06-01' })
    const far = addStop(db, other.id, { name: 'Far' })
    addDayTrip(db, far.id, { title: 'Not here' })

    const sintra = addDayTrip(db, lisbon.id, { title: 'Sintra' })!
    const cascais = addDayTrip(db, lisbon.id, { title: 'Cascais' })!
    addDayTrip(db, lisbon.id, { title: 'Nothing pinned yet' })
    addDayTripPin(db, sintra.id, pin('Sintra'))
    addDayTripPin(db, sintra.id, pin('Cabo da Roca'))
    addDayTripPin(db, cascais.id, pin('Cascais'))
    moveDayTrip(db, cascais.id, 'up')

    const result = dayTripsForTrip(db, trip.id)
    expect(Object.keys(result)).toEqual([
      String(lisbon.id),
    ])
    expect(result[porto.id]).toBeUndefined()
    expect(result[lisbon.id].map(dayTrip => ({
      title: dayTrip.title,
      pins: dayTrip.pins.map(({ name, label }) => `${label} ${name}`),
    }))).toEqual([
      {
        title: 'Cascais',
        pins: ['2a Cascais'],
      },
      {
        title: 'Sintra',
        pins: ['2b Sintra', '2c Cabo da Roca'],
      },
      { title: 'Nothing pinned yet', pins: [] },
    ])
    expect(dayTripsForTrip(db, 999)).toEqual({})
  })
})
