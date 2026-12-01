import type { MessageKey } from '#lib/i18n/index.ts'
import { asc, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDb } from './db/client.ts'
import { runMigrations } from './db/migrate.ts'
import { journalEntries, stops, trips } from './db/schema.ts'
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

function names(tripId: number) {
  return db.select({ name: stops.name, position: stops.position })
    .from(stops)
    .where(eq(stops.tripId, tripId))
    .orderBy(asc(stops.position))
    .all()
}

const updatedAt = (id: number) => db.select({ updatedAt: trips.updatedAt }).from(trips).where(eq(trips.id, id)).get()!.updatedAt

describe('trips', () => {
  it('creates with a unique slug, trimmed values and guests by default', () => {
    const trip = createTrip(db, {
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
    expect(createTrip(db, { title: 'Weekend in Zürich', startDate: '2026-11-07' }).slug).toBe('weekend-in-zuerich-2')
  })

  it('creates with the slug it\'s given, slugified the same way as an update', () => {
    expect(createTrip(db, { title: 'Porto', slug: 'Porto 2024!', startDate: '2024-05-08' }).slug).toBe('porto-2024')
    expectInvalid(() => createTrip(db, { title: 'Porto', slug: '!!', startDate: '2024-05-08' }), 'errors.slugRequired')
  })

  it('rejects creating with a slug another trip uses', () => {
    createTrip(db, { title: 'Lisbon', startDate: '2026-05-13' })
    expectInvalid(() => createTrip(db, { title: 'Porto', slug: 'lisbon', startDate: '2026-05-08' }), 'errors.slugTaken')
    expect(db.select().from(trips).all()).toHaveLength(1)
  })

  it('updates fields and the slug', () => {
    const trip = createTrip(db, { title: 'Porto', startDate: '2026-05-08' })
    const updated = updateTrip(db, trip.id, {
      title: 'Porto again',
      slug: 'Porto Again!',
      startDate: '2026-05-08',
      endDate: '2026-05-10',
      visibility: 'private',
    })
    expect(updated).toMatchObject({ slug: 'porto-again', visibility: 'private', endDate: '2026-05-10' })
    expect(updated!.updatedAt >= trip.updatedAt).toBe(true)
    expect(updateTrip(db, 999, { title: 'x', startDate: '2026-01-01' })).toBeUndefined()
  })

  it('rejects a slug another trip uses but keeps its own', () => {
    createTrip(db, { title: 'Lisbon', startDate: '2026-05-13' })
    const trip = createTrip(db, { title: 'Porto', startDate: '2026-05-08' })
    expectInvalid(() => updateTrip(db, trip.id, { title: 'Porto', slug: 'lisbon', startDate: '2026-05-08' }), 'errors.slugTaken')
    expectInvalid(() => updateTrip(db, trip.id, { title: 'Porto', slug: '!!', startDate: '2026-05-08' }), 'errors.slugRequired')
    expect(updateTrip(db, trip.id, { title: 'Porto', slug: 'porto', startDate: '2026-05-08' })?.slug).toBe('porto')
  })

  it('validates title, dates and visibility', () => {
    expectInvalid(() => createTrip(db, { title: '  ', startDate: '2026-01-01' }), 'errors.titleRequired')
    expectInvalid(() => createTrip(db, { title: 'x', startDate: '' }), 'errors.startDateRequired')
    expectInvalid(() => createTrip(db, { title: 'x', startDate: '2026-02-30' }), 'errors.invalidDate')
    expectInvalid(() => createTrip(db, { title: 'x', startDate: '1/2/2026' }), 'errors.invalidDate')
    expectInvalid(() => createTrip(db, { title: 'x', startDate: '2026-01-02', endDate: '2026-01-01' }), 'errors.endBeforeStart')
    expectInvalid(() => createTrip(db, { title: 'x', startDate: '2026-01-01', visibility: 'friends' }), 'errors.invalidVisibility')
  })

  it('takes an ink and a stamp, leaves them unset when empty and refuses ones that don\'t exist', () => {
    const trip = createTrip(db, {
      title: 'Porto',
      startDate: '2026-05-08',
      ink: 'teal',
      stamp: 'hex',
    })
    expect(trip).toMatchObject({ ink: 'teal', stamp: 'hex' })

    // An update that leaves them out or sends them empty hands the look back to the trip's id
    expect(updateTrip(db, trip.id, {
      title: 'Porto',
      startDate: '2026-05-08',
      ink: ' ',
      stamp: null,
    })).toMatchObject({ ink: null, stamp: null })
    expect(createTrip(db, { title: 'Lisbon', startDate: '2026-05-08' })).toMatchObject({ ink: null, stamp: null })

    expectInvalid(() => createTrip(db, { title: 'x', startDate: '2026-01-01', ink: 'neon' }), 'errors.invalidInk')
    expectInvalid(() => createTrip(db, { title: 'x', startDate: '2026-01-01', stamp: 'star' }), 'errors.invalidStamp')
  })

  it('keeps how I travelled on the trip and on a stop that went differently', () => {
    const trip = createTrip(db, { title: 'Czechia', startDate: '2022-04-11', mode: 'train' })
    expect(trip.mode).toBe('train')
    expect(createTrip(db, { title: 'Porto', startDate: '2026-05-01' }).mode).toBeNull()

    const ferry = addStop(db, trip.id, { name: 'Gdańsk', arrivedBy: 'ship' })
    expect(ferry.arrivedBy).toBe('ship')
    expect(addStop(db, trip.id, { name: 'Brno', arrivedBy: '' }).arrivedBy).toBeNull()

    expectInvalid(() => createTrip(db, { title: 'x', startDate: '2026-01-01', mode: 'teleport' }), 'errors.invalidMode')
    expectInvalid(() => addStop(db, trip.id, { name: 'x', arrivedBy: 'bike' }), 'errors.invalidMode')
  })

  it('deletes with its stops and journal entries', () => {
    const trip = createTrip(db, { title: 'Gone', startDate: '2026-01-01' })
    addStop(db, trip.id, { name: 'A' })
    addJournalEntry(db, trip.id, { date: '2026-01-01', body: 'Hi' })
    expect(deleteTrip(db, trip.id)).toBe(true)
    expect(deleteTrip(db, trip.id)).toBe(false)
    expect(db.select().from(stops).all()).toHaveLength(0)
    expect(db.select().from(journalEntries).all()).toHaveLength(0)
  })
})

describe('stops', () => {
  it('appends, updates and bumps the trip', () => {
    const trip = createTrip(db, { title: 'Coast', startDate: '2026-05-08' })
    const porto = addStop(db, trip.id, {
      name: ' Porto ',
      country: 'Portugal',
      lat: '41.15',
      lng: '-8.63',
    })
    addStop(db, trip.id, { name: 'Lisbon', lat: null, lng: null })
    expect(porto).toMatchObject({
      name: 'Porto',
      position: 1,
      lat: 41.15,
      lng: -8.63,
    })
    expect(names(trip.id)).toEqual([
      { name: 'Porto', position: 1 },
      { name: 'Lisbon', position: 2 },
    ])

    const before = '2000-01-01T00:00:00.000Z'
    db.update(trips).set({ updatedAt: before }).where(eq(trips.id, trip.id)).run()
    expect(updateStop(db, porto.id, {
      name: 'Porto',
      note: 'Bridges',
      arriveOn: '2026-05-08',
      departOn: '2026-05-11',
    }))
      .toMatchObject({ note: 'Bridges', lat: null, position: 1 })
    expect(updatedAt(trip.id) > before).toBe(true)
  })

  it('renumbers after a delete and swaps on move', () => {
    const trip = createTrip(db, { title: 'Coast', startDate: '2026-05-08' })
    const [a, b, c, d] = ['A', 'B', 'C', 'D'].map(name => addStop(db, trip.id, { name }))
    expect(deleteStop(db, b.id)).toBe(true)
    expect(names(trip.id)).toEqual([
      { name: 'A', position: 1 },
      { name: 'C', position: 2 },
      { name: 'D', position: 3 },
    ])

    expect(moveStop(db, d.id, 'up')).toBe(true)
    expect(names(trip.id).map(stop => stop.name)).toEqual(['A', 'D', 'C'])
    expect(moveStop(db, a.id, 'up')).toBe(false)
    expect(moveStop(db, c.id, 'down')).toBe(false)
    expect(moveStop(db, a.id, 'down')).toBe(true)
    expect(names(trip.id)).toEqual([
      { name: 'D', position: 1 },
      { name: 'A', position: 2 },
      { name: 'C', position: 3 },
    ])
  })

  it('validates name, dates and coordinates', () => {
    const trip = createTrip(db, { title: 'Coast', startDate: '2026-05-08' })
    expectInvalid(() => addStop(db, trip.id, { name: '' }), 'errors.nameRequired')
    expectInvalid(() => addStop(db, trip.id, { name: 'x', arriveOn: '2026-05-09', departOn: '2026-05-08' }), 'errors.endBeforeStart')
    expectInvalid(() => addStop(db, trip.id, { name: 'x', lat: '91', lng: '0' }), 'errors.invalidCoordinates')
    expectInvalid(() => addStop(db, trip.id, { name: 'x', lat: '0', lng: '-180.5' }), 'errors.invalidCoordinates')
    expectInvalid(() => addStop(db, trip.id, { name: 'x', lat: '10', lng: '' }), 'errors.invalidCoordinates')
    expectInvalid(() => addStop(db, trip.id, { name: 'x', lat: 'north', lng: '1' }), 'errors.invalidCoordinates')
    expect(names(trip.id)).toHaveLength(0)
  })
})

describe('journal', () => {
  it('adds, updates and deletes entries, clearing the stop when it goes', () => {
    const trip = createTrip(db, { title: 'Coast', startDate: '2026-05-08' })
    const porto = addStop(db, trip.id, { name: 'Porto' })
    const entry = addJournalEntry(db, trip.id, {
      date: '2026-05-08',
      title: ' ',
      stopId: String(porto.id),
      body: 'Arrived.',
    })
    expect(entry).toMatchObject({ title: null, stopId: porto.id, body: 'Arrived.' })

    const updated = updateJournalEntry(db, entry.id, {
      date: '2026-05-09',
      title: 'Day two',
      stopId: '',
      body: 'Rain.',
    })
    expect(updated).toMatchObject({ date: '2026-05-09', title: 'Day two', stopId: null })

    updateJournalEntry(db, entry.id, { date: '2026-05-09', stopId: porto.id, body: 'Rain.' })
    deleteStop(db, porto.id)
    expect(db.select().from(journalEntries).get()?.stopId).toBeNull()

    expect(deleteJournalEntry(db, entry.id)).toBe(true)
    expect(deleteJournalEntry(db, entry.id)).toBe(false)
    expect(updateJournalEntry(db, entry.id, { date: '2026-05-09', body: 'x' })).toBeUndefined()
  })

  it('validates date, body and the stop belonging to the trip', () => {
    const trip = createTrip(db, { title: 'Coast', startDate: '2026-05-08' })
    const other = createTrip(db, { title: 'Elsewhere', startDate: '2026-06-01' })
    const stop = addStop(db, other.id, { name: 'Far' })
    expectInvalid(() => addJournalEntry(db, trip.id, { date: '', body: 'x' }), 'errors.dateRequired')
    expectInvalid(() => addJournalEntry(db, trip.id, { date: '2026-05-08', body: ' ' }), 'errors.bodyRequired')
    expectInvalid(() => addJournalEntry(db, trip.id, { date: '2026-05-08', stopId: stop.id, body: 'x' }), 'errors.invalidStop')
  })
})
