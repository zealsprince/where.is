import type { MessageKey } from '#lib/i18n/index.ts'
import type { Db } from './db/client.ts'
import type { User } from './db/schema.ts'
import { asc, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { journalEntries, stops, trips } from './db/schema.ts'
import { testDb, testOwner } from './db/testing.ts'
import {
  addJournalEntry,
  addStop,
  createTrip,
  deleteJournalEntry,
  deleteStop,
  deleteTrip,
  moveStop,
  updateJournalEntry,
  updateStop,
  updateTrip,
  ValidationError,
} from './trips.ts'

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

async function names(tripId: number) {
  return db.select({ name: stops.name, position: stops.position })
    .from(stops)
    .where(eq(stops.tripId, tripId))
    .orderBy(asc(stops.position))
}

const updatedAt = async (id: number) => (await db.select({ updatedAt: trips.updatedAt }).from(trips).where(eq(trips.id, id)))[0]!.updatedAt

describe('trips', () => {
  it('creates with a unique slug, trimmed values and guests by default', async () => {
    const trip = await createTrip(db, owner, {
      title: '  Weekend in Zürich ',
      startDate: '2026-11-07',
      endDate: '',
      summary: ' ',
    })
    expect(trip).toMatchObject({
      title: 'Weekend in Zürich',
      slug: 'weekend-in-zuerich',
      visibility: 'guests',
      endDate: null,
      summary: null,
    })
    expect((await createTrip(db, owner, { title: 'Weekend in Zürich', startDate: '2026-11-07' })).slug).toBe('weekend-in-zuerich-2')
  })

  it('creates with the slug it\'s given, slugified the same way as an update', async () => {
    expect((await createTrip(db, owner, { title: 'Porto', slug: 'Porto 2024!', startDate: '2024-05-08' })).slug).toBe('porto-2024')
    await expectInvalid(() => createTrip(db, owner, { title: 'Porto', slug: '!!', startDate: '2024-05-08' }), 'errors.slugRequired')
  })

  it('rejects creating with a slug another trip uses', async () => {
    await createTrip(db, owner, { title: 'Lisbon', startDate: '2026-05-13' })
    await expectInvalid(() => createTrip(db, owner, { title: 'Porto', slug: 'lisbon', startDate: '2026-05-08' }), 'errors.slugTaken')
    expect(await db.select().from(trips)).toHaveLength(1)
  })

  it('updates fields and the slug', async () => {
    const trip = await createTrip(db, owner, { title: 'Porto', startDate: '2026-05-08' })
    const updated = await updateTrip(db, owner, trip.id, {
      title: 'Porto again',
      slug: 'Porto Again!',
      startDate: '2026-05-08',
      endDate: '2026-05-10',
      visibility: 'private',
    })
    expect(updated).toMatchObject({ slug: 'porto-again', visibility: 'private', endDate: '2026-05-10' })
    expect(updated!.updatedAt >= trip.updatedAt).toBe(true)
    expect(await updateTrip(db, owner, 999, { title: 'x', startDate: '2026-01-01' })).toBeUndefined()
  })

  it('rejects a slug another trip uses but keeps its own', async () => {
    await createTrip(db, owner, { title: 'Lisbon', startDate: '2026-05-13' })
    const trip = await createTrip(db, owner, { title: 'Porto', startDate: '2026-05-08' })
    await expectInvalid(() => updateTrip(db, owner, trip.id, { title: 'Porto', slug: 'lisbon', startDate: '2026-05-08' }), 'errors.slugTaken')
    await expectInvalid(() => updateTrip(db, owner, trip.id, { title: 'Porto', slug: '!!', startDate: '2026-05-08' }), 'errors.slugRequired')
    expect((await updateTrip(db, owner, trip.id, { title: 'Porto', slug: 'porto', startDate: '2026-05-08' }))?.slug).toBe('porto')
  })

  it('validates title, dates and visibility', async () => {
    await expectInvalid(() => createTrip(db, owner, { title: '  ', startDate: '2026-01-01' }), 'errors.titleRequired')
    await expectInvalid(() => createTrip(db, owner, { title: 'x', startDate: '' }), 'errors.startDateRequired')
    await expectInvalid(() => createTrip(db, owner, { title: 'x', startDate: '2026-02-30' }), 'errors.invalidDate')
    await expectInvalid(() => createTrip(db, owner, { title: 'x', startDate: '1/2/2026' }), 'errors.invalidDate')
    await expectInvalid(() => createTrip(db, owner, { title: 'x', startDate: '2026-01-02', endDate: '2026-01-01' }), 'errors.endBeforeStart')
    await expectInvalid(() => createTrip(db, owner, { title: 'x', startDate: '2026-01-01', visibility: 'friends' }), 'errors.invalidVisibility')
  })

  it('takes an ink and a stamp, leaves them unset when empty and refuses ones that don\'t exist', async () => {
    const trip = await createTrip(db, owner, {
      title: 'Porto',
      startDate: '2026-05-08',
      ink: 'teal',
      stamp: 'hex',
    })
    expect(trip).toMatchObject({ ink: 'teal', stamp: 'hex' })

    // An update that leaves them out or sends them empty hands the look back to the trip's id
    expect(await updateTrip(db, owner, trip.id, {
      title: 'Porto',
      startDate: '2026-05-08',
      ink: ' ',
      stamp: null,
    })).toMatchObject({ ink: null, stamp: null })
    expect(await createTrip(db, owner, { title: 'Lisbon', startDate: '2026-05-08' })).toMatchObject({ ink: null, stamp: null })

    await expectInvalid(() => createTrip(db, owner, { title: 'x', startDate: '2026-01-01', ink: 'neon' }), 'errors.invalidInk')
    await expectInvalid(() => createTrip(db, owner, { title: 'x', startDate: '2026-01-01', stamp: 'star' }), 'errors.invalidStamp')
  })

  it('keeps how I travelled on the trip and on a stop that went differently', async () => {
    const trip = await createTrip(db, owner, { title: 'Czechia', startDate: '2022-04-11', mode: 'train' })
    expect(trip.mode).toBe('train')
    expect((await createTrip(db, owner, { title: 'Porto', startDate: '2026-05-01' })).mode).toBeNull()

    const ferry = (await addStop(db, owner, trip.id, { name: 'Gdańsk', arrivedBy: 'ship' }))!
    expect(ferry.arrivedBy).toBe('ship')
    expect(((await addStop(db, owner, trip.id, { name: 'Brno', arrivedBy: '' }))!).arrivedBy).toBeNull()

    await expectInvalid(() => createTrip(db, owner, { title: 'x', startDate: '2026-01-01', mode: 'teleport' }), 'errors.invalidMode')
    await expectInvalid(() => addStop(db, owner, trip.id, { name: 'x', arrivedBy: 'bike' }), 'errors.invalidMode')
  })

  it('deletes with its stops and journal entries', async () => {
    const trip = await createTrip(db, owner, { title: 'Gone', startDate: '2026-01-01' })
    await addStop(db, owner, trip.id, { name: 'A' })
    await addJournalEntry(db, owner, trip.id, { date: '2026-01-01', body: 'Hi' })
    expect(await deleteTrip(db, owner, trip.id)).toBe(true)
    expect(await deleteTrip(db, owner, trip.id)).toBe(false)
    expect(await db.select().from(stops)).toHaveLength(0)
    expect(await db.select().from(journalEntries)).toHaveLength(0)
  })
})

describe('stops', () => {
  it('appends, updates and bumps the trip', async () => {
    const trip = await createTrip(db, owner, { title: 'Coast', startDate: '2026-05-08' })
    const porto = (await addStop(db, owner, trip.id, {
      name: ' Porto ',
      country: 'Portugal',
      lat: '41.15',
      lng: '-8.63',
    }))!
    await addStop(db, owner, trip.id, { name: 'Lisbon', lat: null, lng: null })
    expect(porto).toMatchObject({
      name: 'Porto',
      position: 1,
      lat: 41.15,
      lng: -8.63,
    })
    expect(await names(trip.id)).toEqual([
      { name: 'Porto', position: 1 },
      { name: 'Lisbon', position: 2 },
    ])

    const before = '2000-01-01T00:00:00.000Z'
    await db.update(trips).set({ updatedAt: before }).where(eq(trips.id, trip.id))
    expect(await updateStop(db, owner, porto.id, {
      name: 'Porto',
      note: 'Bridges',
      arriveOn: '2026-05-08',
      departOn: '2026-05-11',
    }))
      .toMatchObject({ note: 'Bridges', lat: null, position: 1 })
    expect(await updatedAt(trip.id) > before).toBe(true)
  })

  it('renumbers after a delete and swaps on move', async () => {
    const trip = await createTrip(db, owner, { title: 'Coast', startDate: '2026-05-08' })
    const added = []
    for (const name of ['A', 'B', 'C', 'D'])
      added.push((await addStop(db, owner, trip.id, { name }))!)
    const [a, b, c, d] = added
    expect(await deleteStop(db, owner, b.id)).toBe(true)
    expect(await names(trip.id)).toEqual([
      { name: 'A', position: 1 },
      { name: 'C', position: 2 },
      { name: 'D', position: 3 },
    ])

    expect(await moveStop(db, owner, d.id, 'up')).toBe(true)
    expect((await names(trip.id)).map(stop => stop.name)).toEqual(['A', 'D', 'C'])
    expect(await moveStop(db, owner, a.id, 'up')).toBe(false)
    expect(await moveStop(db, owner, c.id, 'down')).toBe(false)
    expect(await moveStop(db, owner, a.id, 'down')).toBe(true)
    expect(await names(trip.id)).toEqual([
      { name: 'D', position: 1 },
      { name: 'A', position: 2 },
      { name: 'C', position: 3 },
    ])
  })

  it('validates name, dates and coordinates', async () => {
    const trip = await createTrip(db, owner, { title: 'Coast', startDate: '2026-05-08' })
    await expectInvalid(() => addStop(db, owner, trip.id, { name: '' }), 'errors.nameRequired')
    await expectInvalid(() => addStop(db, owner, trip.id, { name: 'x', arriveOn: '2026-05-09', departOn: '2026-05-08' }), 'errors.endBeforeStart')
    await expectInvalid(() => addStop(db, owner, trip.id, { name: 'x', lat: '91', lng: '0' }), 'errors.invalidCoordinates')
    await expectInvalid(() => addStop(db, owner, trip.id, { name: 'x', lat: '0', lng: '-180.5' }), 'errors.invalidCoordinates')
    await expectInvalid(() => addStop(db, owner, trip.id, { name: 'x', lat: '10', lng: '' }), 'errors.invalidCoordinates')
    await expectInvalid(() => addStop(db, owner, trip.id, { name: 'x', lat: 'north', lng: '1' }), 'errors.invalidCoordinates')
    expect(await names(trip.id)).toHaveLength(0)
  })
})

describe('journal', () => {
  it('adds, updates and deletes entries, clearing the stop when it goes', async () => {
    const trip = await createTrip(db, owner, { title: 'Coast', startDate: '2026-05-08' })
    const porto = (await addStop(db, owner, trip.id, { name: 'Porto' }))!
    const entry = (await addJournalEntry(db, owner, trip.id, {
      date: '2026-05-08',
      title: ' ',
      stopId: String(porto.id),
      body: 'Arrived.',
    }))!
    expect(entry).toMatchObject({ title: null, stopId: porto.id, body: 'Arrived.' })

    const updated = await updateJournalEntry(db, owner, entry.id, {
      date: '2026-05-09',
      title: 'Day two',
      stopId: '',
      body: 'Rain.',
    })
    expect(updated).toMatchObject({ date: '2026-05-09', title: 'Day two', stopId: null })

    await updateJournalEntry(db, owner, entry.id, { date: '2026-05-09', stopId: porto.id, body: 'Rain.' })
    await deleteStop(db, owner, porto.id)
    expect((await db.select().from(journalEntries))[0]?.stopId).toBeNull()

    expect(await deleteJournalEntry(db, owner, entry.id)).toBe(true)
    expect(await deleteJournalEntry(db, owner, entry.id)).toBe(false)
    expect(await updateJournalEntry(db, owner, entry.id, { date: '2026-05-09', body: 'x' })).toBeUndefined()
  })

  it('validates date, body and the stop belonging to the trip', async () => {
    const trip = await createTrip(db, owner, { title: 'Coast', startDate: '2026-05-08' })
    const other = await createTrip(db, owner, { title: 'Elsewhere', startDate: '2026-06-01' })
    const stop = (await addStop(db, owner, other.id, { name: 'Far' }))!
    await expectInvalid(() => addJournalEntry(db, owner, trip.id, { date: '', body: 'x' }), 'errors.dateRequired')
    await expectInvalid(() => addJournalEntry(db, owner, trip.id, { date: '2026-05-08', body: ' ' }), 'errors.bodyRequired')
    await expectInvalid(() => addJournalEntry(db, owner, trip.id, { date: '2026-05-08', stopId: stop.id, body: 'x' }), 'errors.invalidStop')
  })
})
