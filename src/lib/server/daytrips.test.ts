import type { MessageKey } from '#lib/i18n/index.ts'
import type { Db } from './db/client.ts'
import type { User } from './db/schema.ts'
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
import { dayTripPins, dayTrips, trips } from './db/schema.ts'
import { testDb, testOwner } from './db/testing.ts'
import { addStop, createTrip, deleteStop, ValidationError } from './trips.ts'

let db: Db
let owner: User

beforeEach(async () => {
  db = await testDb()
  owner = await testOwner(db)
})

async function expectInvalid(run: () => unknown, key: MessageKey) {
  try {
    await run()
  }
  catch (error) {
    expect(error).toBeInstanceOf(ValidationError)
    expect((error as ValidationError).key).toBe(key)
    return
  }
  throw new Error(`expected ${key}`)
}

const updatedAt = async (id: number) => (await db.select({ updatedAt: trips.updatedAt }).from(trips).where(eq(trips.id, id)))[0]!.updatedAt

const BEFORE = '2000-01-01T00:00:00.000Z'

async function age(id: number) {
  await db.update(trips).set({ updatedAt: BEFORE }).where(eq(trips.id, id))
}

async function titles(stopId: number) {
  return db.select({ title: dayTrips.title, position: dayTrips.position })
    .from(dayTrips)
    .where(eq(dayTrips.stopId, stopId))
    .orderBy(asc(dayTrips.position))
}

async function pinNames(dayTripId: number) {
  return db.select({ name: dayTripPins.name, position: dayTripPins.position })
    .from(dayTripPins)
    .where(eq(dayTripPins.dayTripId, dayTripId))
    .orderBy(asc(dayTripPins.position))
}

async function setup() {
  const trip = await createTrip(db, owner, { title: 'Coast', startDate: '2026-05-08' })
  const porto = (await addStop(db, owner, trip.id, { name: 'Porto' }))!
  const lisbon = (await addStop(db, owner, trip.id, { name: 'Lisbon', country: 'Portugal' }))!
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
  it('adds in order with trimmed values and bumps the trip', async () => {
    const { trip, lisbon } = await setup()
    await age(trip.id)
    const sintra = await addDayTrip(db, owner, lisbon.id, { title: ' Out to Sintra ', date: '2026-05-14', note: ' ' })
    await addDayTrip(db, owner, lisbon.id, { title: 'Cascais' })
    expect(sintra).toMatchObject({
      title: 'Out to Sintra',
      date: '2026-05-14',
      note: null,
      position: 1,
    })
    expect(await titles(lisbon.id)).toEqual([
      { title: 'Out to Sintra', position: 1 },
      { title: 'Cascais', position: 2 },
    ])
    expect(await updatedAt(trip.id) > BEFORE).toBe(true)
    expect(await addDayTrip(db, owner, 999, { title: 'Nowhere' })).toBeUndefined()
  })

  it('updates and bumps the trip', async () => {
    const { trip, lisbon } = await setup()
    const dayTrip = (await addDayTrip(db, owner, lisbon.id, { title: 'Sintra' }))!
    await age(trip.id)
    expect(await updateDayTrip(db, owner, dayTrip.id, { title: 'Sintra', note: 'Palaces' })).toMatchObject({ note: 'Palaces', position: 1 })
    expect(await updatedAt(trip.id) > BEFORE).toBe(true)
    expect(await updateDayTrip(db, owner, 999, { title: 'x' })).toBeUndefined()
  })

  it('validates title and date', async () => {
    const { lisbon } = await setup()
    await expectInvalid(() => addDayTrip(db, owner, lisbon.id, { title: ' ' }), 'errors.titleRequired')
    await expectInvalid(() => addDayTrip(db, owner, lisbon.id, { title: 'x', date: '2026-02-30' }), 'errors.invalidDate')
    expect(await titles(lisbon.id)).toHaveLength(0)
  })

  it('renumbers after a delete and swaps on move', async () => {
    const { trip, lisbon } = await setup()
    const added = []
    for (const title of ['A', 'B', 'C', 'D'])
      added.push((await addDayTrip(db, owner, lisbon.id, { title }))!)
    const [a, b, c, d] = added
    await age(trip.id)
    expect(await deleteDayTrip(db, owner, b.id)).toBe(true)
    expect(await deleteDayTrip(db, owner, b.id)).toBe(false)
    expect(await updatedAt(trip.id) > BEFORE).toBe(true)
    expect(await titles(lisbon.id)).toEqual([
      { title: 'A', position: 1 },
      { title: 'C', position: 2 },
      { title: 'D', position: 3 },
    ])

    expect(await moveDayTrip(db, owner, d.id, 'up')).toBe(true)
    expect(await moveDayTrip(db, owner, a.id, 'up')).toBe(false)
    expect(await moveDayTrip(db, owner, c.id, 'down')).toBe(false)
    expect(await moveDayTrip(db, owner, a.id, 'down')).toBe(true)
    expect((await titles(lisbon.id)).map(row => row.title)).toEqual(['D', 'A', 'C'])
  })

  it('keeps the order separate per stop', async () => {
    const { porto, lisbon } = await setup()
    const first = (await addDayTrip(db, owner, porto.id, { title: 'Braga' }))!
    await addDayTrip(db, owner, lisbon.id, { title: 'Sintra' })
    expect(await moveDayTrip(db, owner, first.id, 'down')).toBe(false)
    expect(await titles(lisbon.id)).toEqual([
      { title: 'Sintra', position: 1 },
    ])
  })

  it('goes with its stop, pins and all', async () => {
    const { lisbon } = await setup()
    const dayTrip = (await addDayTrip(db, owner, lisbon.id, { title: 'Sintra' }))!
    await addDayTripPin(db, owner, dayTrip.id, pin('Sintra'))
    await deleteStop(db, owner, lisbon.id)
    expect(await db.select().from(dayTrips)).toHaveLength(0)
    expect(await db.select().from(dayTripPins)).toHaveLength(0)
  })
})

describe('day trip pins', () => {
  it('appends, updates, renumbers and moves, bumping the trip each time', async () => {
    const { trip, lisbon } = await setup()
    const dayTrip = (await addDayTrip(db, owner, lisbon.id, { title: 'Sintra' }))!
    const added = []
    for (const name of ['A', 'B', 'C'])
      added.push((await addDayTripPin(db, owner, dayTrip.id, pin(name)))!)
    const [a, b, c] = added
    expect(a).toMatchObject({
      name: 'A',
      position: 1,
      lat: 38.8,
      lng: -9.4,
      note: null,
    })
    expect((await pinNames(dayTrip.id)).map(row => row.position)).toEqual([1, 2, 3])

    await age(trip.id)
    expect(await updateDayTripPin(db, owner, a.id, {
      ...pin('A', 38.79, -9.39),
      note: 'Pena',
    })).toMatchObject({ lat: 38.79, note: 'Pena' })
    expect(await updatedAt(trip.id) > BEFORE).toBe(true)

    await age(trip.id)
    expect(await moveDayTripPin(db, owner, c.id, 'up')).toBe(true)
    expect(await updatedAt(trip.id) > BEFORE).toBe(true)
    expect(await moveDayTripPin(db, owner, a.id, 'up')).toBe(false)
    expect((await pinNames(dayTrip.id)).map(row => row.name)).toEqual(['A', 'C', 'B'])

    await age(trip.id)
    expect(await deleteDayTripPin(db, owner, a.id)).toBe(true)
    expect(await deleteDayTripPin(db, owner, a.id)).toBe(false)
    expect(await updatedAt(trip.id) > BEFORE).toBe(true)
    expect(await pinNames(dayTrip.id)).toEqual([
      { name: 'C', position: 1 },
      { name: 'B', position: 2 },
    ])
    expect(await addDayTripPin(db, owner, 999, pin('x'))).toBeUndefined()
    expect(await moveDayTripPin(db, owner, b.id, 'down')).toBe(false)
  })

  it('needs a name and both coordinates', async () => {
    const { lisbon } = await setup()
    const dayTrip = (await addDayTrip(db, owner, lisbon.id, { title: 'Sintra' }))!
    await expectInvalid(() => addDayTripPin(db, owner, dayTrip.id, { name: ' ', lat: '1', lng: '1' }), 'errors.nameRequired')
    await expectInvalid(() => addDayTripPin(db, owner, dayTrip.id, { name: 'x', lat: '', lng: '' }), 'errors.pinNeedsCoordinates')
    await expectInvalid(() => addDayTripPin(db, owner, dayTrip.id, { name: 'x', lat: '1', lng: '' }), 'errors.invalidCoordinates')
    await expectInvalid(() => addDayTripPin(db, owner, dayTrip.id, { name: 'x', lat: '91', lng: '1' }), 'errors.invalidCoordinates')
    expect(await pinNames(dayTrip.id)).toHaveLength(0)
  })

  it('tells which trip a day trip or pin belongs to', async () => {
    const { trip, lisbon } = await setup()
    const other = await createTrip(db, owner, { title: 'Elsewhere', startDate: '2026-06-01' })
    const dayTrip = (await addDayTrip(db, owner, lisbon.id, { title: 'Sintra' }))!
    const sintra = (await addDayTripPin(db, owner, dayTrip.id, pin('Sintra')))!
    expect(await dayTripInTrip(db, dayTrip.id, trip.id)).toBe(true)
    expect(await dayTripInTrip(db, dayTrip.id, other.id)).toBe(false)
    expect(await pinInTrip(db, sintra.id, trip.id)).toBe(true)
    expect(await pinInTrip(db, sintra.id, other.id)).toBe(false)
    expect(await pinInTrip(db, 999, trip.id)).toBe(false)
  })
})

describe('dayTripsForTrip', () => {
  it('groups day trips by stop with labelled pins in order', async () => {
    const { trip, porto, lisbon } = await setup()
    const other = await createTrip(db, owner, { title: 'Elsewhere', startDate: '2026-06-01' })
    const far = (await addStop(db, owner, other.id, { name: 'Far' }))!
    await addDayTrip(db, owner, far.id, { title: 'Not here' })

    const sintra = (await addDayTrip(db, owner, lisbon.id, { title: 'Sintra' }))!
    const cascais = (await addDayTrip(db, owner, lisbon.id, { title: 'Cascais' }))!
    await addDayTrip(db, owner, lisbon.id, { title: 'Nothing pinned yet' })
    await addDayTripPin(db, owner, sintra.id, pin('Sintra'))
    await addDayTripPin(db, owner, sintra.id, pin('Cabo da Roca'))
    await addDayTripPin(db, owner, cascais.id, pin('Cascais'))
    await moveDayTrip(db, owner, cascais.id, 'up')

    const result = await dayTripsForTrip(db, trip.id)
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
    expect(await dayTripsForTrip(db, 999)).toEqual({})
  })
})
