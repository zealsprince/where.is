import type { Place } from './geocode.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addDayTripPinCommand,
  addJournalEntryCommand,
  addPhotosCommand,
  addStopCommand,
  createPingCommand,
  createTripCommand,
  updateTripCommand,
} from './commands.ts'
import { addDayTrip } from './daytrips.ts'
import { createDb } from './db/client.ts'
import { runMigrations } from './db/migrate.ts'
import { notifications, users } from './db/schema.ts'
import { createLocalStorage } from './storage/client.ts'
import { follow } from './subscriptions.ts'
import { addStop, createTrip, ValidationError } from './trips.ts'

vi.mock('$app/env/private', () => ({
  ORIGIN: 'https://where.example',
  OWNER_EMAIL: 'owner@example.com',
  RESEND_API_KEY: undefined,
  EMAIL_FROM: 'test@example.com',
}))

let db: ReturnType<typeof createDb>

beforeEach(() => {
  db = createDb(':memory:')
  runMigrations(db)

  // Following everything puts the guest on the list for every trip and ping that isn't private
  const guest = db.insert(users).values({ email: 'guest@example.com' }).returning().get()
  follow(db, guest.id, null)
})

const outbox = () => db.select({ kind: notifications.kind, refId: notifications.refId, count: notifications.count }).from(notifications).all()

function geocoder(place: Place | null) {
  const queries: string[] = []
  const geocode = async (query: string) => {
    queries.push(query)
    return place
  }
  return { queries, geocode }
}

const porto = { lat: 41.15, lng: -8.61, country: 'Portugal' }

describe('createTripCommand', () => {
  it('tells followers about a trip that isn\'t private', () => {
    createTripCommand(db, { title: 'Hidden', startDate: '2026-05-01', visibility: 'private' })
    expect(outbox()).toEqual([])

    createTripCommand(db, { title: 'Portugal', startDate: '2026-05-01' })
    expect(outbox().map(row => row.kind)).toEqual(['trip'])
  })

  it('stays quiet when notify is off', () => {
    const trip = createTripCommand(db, { title: 'Portugal', startDate: '2026-05-01' }, { notify: false })
    expect(trip.title).toBe('Portugal')
    expect(outbox()).toEqual([])
  })
})

describe('updateTripCommand', () => {
  it('tells followers only when a private trip goes visible', () => {
    const trip = createTrip(db, { title: 'Portugal', startDate: '2026-05-01', visibility: 'private' })

    updateTripCommand(db, trip.id, { title: 'Portugal', startDate: '2026-05-01', visibility: 'private' })
    expect(outbox()).toEqual([])

    expect(updateTripCommand(db, trip.id, { title: 'Portugal', startDate: '2026-05-01', visibility: 'guests' })?.visibility).toBe('guests')
    expect(outbox().map(row => row.kind)).toEqual(['trip'])

    updateTripCommand(db, trip.id, { title: 'Portugal', startDate: '2026-05-01', visibility: 'public' })
    expect(outbox()).toHaveLength(1)
  })

  it('stays quiet on the transition when notify is off', () => {
    const trip = createTrip(db, { title: 'Portugal', startDate: '2026-05-01', visibility: 'private' })
    updateTripCommand(db, trip.id, { title: 'Portugal', startDate: '2026-05-01', visibility: 'guests' }, { notify: false })
    expect(outbox()).toEqual([])
  })
})

describe('addStopCommand', () => {
  let tripId: number

  beforeEach(() => {
    tripId = createTrip(db, { title: 'Portugal', startDate: '2026-05-01' }).id
  })

  it('fills the coordinates and country from the geocoder', async () => {
    const { queries, geocode } = geocoder(porto)
    const { stop, geocodeFailed } = await addStopCommand(db, tripId, { name: ' Porto ', country: '' }, { geocode })

    expect(queries).toEqual(['Porto'])
    expect(stop).toMatchObject({
      name: 'Porto',
      lat: 41.15,
      lng: -8.61,
      country: 'Portugal',
    })
    expect(geocodeFailed).toBe(false)
  })

  it('reports geocodeFailed when the geocoder finds nothing and saves the stop anyway', async () => {
    const { queries, geocode } = geocoder(null)
    const { stop, geocodeFailed } = await addStopCommand(db, tripId, { name: 'Porto', country: 'Portugal' }, { geocode })

    expect(queries).toEqual(['Porto, Portugal'])
    expect(stop).toMatchObject({ lat: null, lng: null })
    expect(geocodeFailed).toBe(true)
  })

  it('skips geocoding when coordinates are given', async () => {
    const { queries, geocode } = geocoder(porto)
    const { stop, geocodeFailed } = await addStopCommand(db, tripId, { name: 'Porto', lat: '41.1', lng: '-8.6' }, { geocode })

    expect(queries).toEqual([])
    expect(stop).toMatchObject({ lat: 41.1, lng: -8.6, country: null })
    expect(geocodeFailed).toBe(false)
  })

  it('leaves the found place on the input when validation fails', async () => {
    const { geocode } = geocoder(porto)
    const input = {
      name: 'Porto',
      country: '',
      lat: '',
      lng: '',
      arriveOn: 'soon',
    }

    await expect(addStopCommand(db, tripId, input, { geocode })).rejects.toBeInstanceOf(ValidationError)
    expect(input).toMatchObject({ lat: '41.15', lng: '-8.61', country: 'Portugal' })
  })
})

describe('addDayTripPinCommand', () => {
  it('looks the pin up next to its base stop', async () => {
    const tripId = createTrip(db, { title: 'Portugal', startDate: '2026-05-01' }).id
    const lisbon = addStop(db, tripId, { name: 'Lisbon', country: 'Portugal' })
    const sintra = addDayTrip(db, lisbon.id, { title: 'Sintra' })!
    const { queries, geocode } = geocoder({ lat: 38.79, lng: -9.39, country: 'Portugal' })

    const { pin, geocodeFailed } = await addDayTripPinCommand(db, sintra.id, { name: 'Pena Palace', lat: '', lng: '' }, { geocode })
    expect(queries).toEqual(['Pena Palace, Portugal'])
    expect(pin).toMatchObject({ lat: 38.79, lng: -9.39 })
    expect(geocodeFailed).toBe(false)
  })
})

describe('addJournalEntryCommand', () => {
  it('queues the entry for followers unless notify is off', () => {
    const tripId = createTrip(db, { title: 'Portugal', startDate: '2026-05-01' }).id

    addJournalEntryCommand(db, tripId, { date: '2026-05-02', body: 'Quiet' }, { notify: false })
    expect(outbox()).toEqual([])

    const entry = addJournalEntryCommand(db, tripId, { date: '2026-05-03', body: 'Loud' })
    expect(outbox()).toEqual([
      { kind: 'journal', refId: entry.id, count: 1 },
    ])
  })
})

describe('addPhotosCommand', () => {
  let root: string
  let tripId: number

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'commands-'))
    tripId = createTrip(db, { title: 'Portugal', startDate: '2026-05-01' }).id
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  async function photo(name: string) {
    const buffer = await sharp({
      create: {
        width: 40,
        height: 30,
        channels: 3,
        background: '#4a7',
      },
    }).jpeg().toBuffer()
    return new File([
      new Uint8Array(buffer),
    ], name, { type: 'image/jpeg' })
  }

  it('adds what it can, reports the rest by key and queues one notification with the count', async () => {
    const files = [
      await photo('one.jpg'),
      new File(['not a photo'], 'notes.txt', { type: 'text/plain' }),
      await photo('two.jpg'),
    ]
    const { added, failures } = await addPhotosCommand(db, createLocalStorage(root), tripId, files)

    expect(added).toBe(2)
    expect(failures).toEqual([
      { name: 'notes.txt', key: 'errors.photoType' },
    ])
    expect(outbox()).toEqual([
      { kind: 'photos', refId: null, count: 2 },
    ])
  })

  it('stays quiet when notify is off', async () => {
    const { added } = await addPhotosCommand(db, createLocalStorage(root), tripId, [await photo('one.jpg')], {}, { notify: false })

    expect(added).toBe(1)
    expect(outbox()).toEqual([])
  })
})

describe('createPingCommand', () => {
  it('geocodes the place and queues the ping for followers', async () => {
    const { queries, geocode } = geocoder(porto)
    const { ping, geocodeFailed } = await createPingCommand(db, { place: 'Porto', lat: '', lng: '' }, { geocode })

    expect(queries).toEqual(['Porto'])
    expect(ping).toMatchObject({ lat: 41.15, lng: -8.61, country: 'Portugal' })
    expect(geocodeFailed).toBe(false)
    expect(outbox()).toEqual([
      { kind: 'ping', refId: ping.id, count: 1 },
    ])
  })

  it('stays quiet when notify is off', async () => {
    await createPingCommand(db, { place: 'Porto', lat: '41.15', lng: '-8.61' }, { notify: false })
    expect(outbox()).toEqual([])
  })
})
