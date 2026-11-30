import type { MessageKey } from '#lib/i18n/index.ts'
import type { User } from './db/schema.ts'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDb } from './db/client.ts'
import { runMigrations } from './db/migrate.ts'
import { pings, trips, users } from './db/schema.ts'
import { createPing, deletePing, latestPing, updatePing, visiblePings } from './pings.ts'
import { addStop, createTrip, ValidationError } from './trips.ts'

let db: ReturnType<typeof createDb>
let owner: User
let guest: User

beforeEach(() => {
  db = createDb(':memory:')
  runMigrations(db)
  owner = db.insert(users).values({ email: 'owner@example.com', role: 'owner' }).returning().get()
  guest = db.insert(users).values({ email: 'guest@example.com' }).returning().get()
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

const lisbon = {
  place: 'Lisbon',
  country: 'Portugal',
  lat: '38.72',
  lng: '-9.14',
}

describe('createPing', () => {
  it('stores a ping with defaults', () => {
    const before = new Date().toISOString()
    const ping = createPing(db, { ...lisbon, note: '  ' })
    expect(ping).toMatchObject({
      place: 'Lisbon',
      country: 'Portugal',
      lat: 38.72,
      lng: -9.14,
      note: null,
      visibility: 'guests',
      tripId: null,
      stopId: null,
    })
    expect(ping.pingedAt >= before).toBe(true)
  })

  it('validates its fields', () => {
    expectInvalid(() => createPing(db, { ...lisbon, place: ' ' }), 'errors.placeRequired')
    expectInvalid(() => createPing(db, { ...lisbon, lat: '', lng: '' }), 'errors.pingNeedsCoordinates')
    expectInvalid(() => createPing(db, { ...lisbon, lng: '' }), 'errors.invalidCoordinates')
    expectInvalid(() => createPing(db, { ...lisbon, lat: '91' }), 'errors.invalidCoordinates')
    expectInvalid(() => createPing(db, { ...lisbon, visibility: 'friends' }), 'errors.invalidVisibility')
    expectInvalid(() => createPing(db, { ...lisbon, pingedAt: 'yesterday' }), 'errors.invalidTimestamp')
    expectInvalid(() => createPing(db, { ...lisbon, tripId: '99' }), 'errors.tripNotFound')
    expectInvalid(() => createPing(db, { ...lisbon, stopId: '1' }), 'errors.invalidStop')
  })

  it('reads a zoneless time in the zone the browser says it is in', () => {
    // Tbilisi is four hours ahead, which getTimezoneOffset reports as -240
    expect(createPing(db, { ...lisbon, pingedAt: '2026-05-14T18:30', utcOffset: '-240' }).pingedAt).toBe('2026-05-14T14:30:00.000Z')
    expect(createPing(db, { ...lisbon, pingedAt: '2026-05-14T18:30', utcOffset: '300' }).pingedAt).toBe('2026-05-14T23:30:00.000Z')

    // A time that names its zone keeps it
    expect(createPing(db, { ...lisbon, pingedAt: '2026-05-14T18:30:00Z', utcOffset: '-240' }).pingedAt).toBe('2026-05-14T18:30:00.000Z')
    expect(createPing(db, { ...lisbon, pingedAt: '2026-05-14T18:30:00+02:00', utcOffset: '-240' }).pingedAt).toBe('2026-05-14T16:30:00.000Z')

    expectInvalid(() => createPing(db, { ...lisbon, pingedAt: '2026-05-14T18:30', utcOffset: 'east' }), 'errors.invalidTimestamp')
    expectInvalid(() => createPing(db, { ...lisbon, pingedAt: '2026-05-14T18:30', utcOffset: '9000' }), 'errors.invalidTimestamp')
  })

  it('takes a timestamp and a stop of its trip', () => {
    const trip = createTrip(db, { title: 'Portugal', startDate: '2026-05-01' })
    const other = createTrip(db, { title: 'Elsewhere', startDate: '2026-06-01' })
    const stop = addStop(db, trip.id, { name: 'Lisbon' })
    const ping = createPing(db, {
      ...lisbon,
      tripId: String(trip.id),
      stopId: String(stop.id),
      pingedAt: '2026-05-14T18:30:00Z',
    })
    expect(ping).toMatchObject({ tripId: trip.id, stopId: stop.id, pingedAt: '2026-05-14T18:30:00.000Z' })
    expectInvalid(() => createPing(db, {
      ...lisbon,
      tripId: String(other.id),
      stopId: String(stop.id),
    }), 'errors.invalidStop')
  })
})

describe('updatePing and deletePing', () => {
  it('edits and removes', () => {
    const ping = createPing(db, lisbon)
    expect(updatePing(db, ping.id, { ...lisbon, place: 'Belém', visibility: 'public' })).toMatchObject({ place: 'Belém', visibility: 'public' })
    expect(updatePing(db, 999, lisbon)).toBeUndefined()
    expect(deletePing(db, ping.id)).toBe(true)
    expect(deletePing(db, ping.id)).toBe(false)
  })

  it('goes with its trip when the trip is deleted', () => {
    const trip = createTrip(db, { title: 'Portugal', startDate: '2026-05-01' })
    const ping = createPing(db, {
      ...lisbon,
      tripId: String(trip.id),
    })
    db.delete(trips).where(eq(trips.id, trip.id)).run()
    expect(db.select().from(pings).where(eq(pings.id, ping.id)).get()).toBeUndefined()
  })
})

describe('visiblePings', () => {
  beforeEach(() => {
    createPing(db, {
      ...lisbon,
      note: 'Pastéis',
      visibility: 'public',
      pingedAt: '2026-05-01T10:00:00Z',
    })
    createPing(db, {
      place: 'Berlin',
      country: 'Germany',
      lat: '52.52',
      lng: '13.4',
      visibility: 'guests',
      pingedAt: '2026-05-02T10:00:00Z',
    })
    createPing(db, {
      place: 'Home',
      lat: '45',
      lng: '-75',
      visibility: 'private',
      pingedAt: '2026-05-03T10:00:00Z',
    })
  })

  it('shows anonymous viewers public pings with only the country and the time', () => {
    expect(visiblePings(db, null)).toEqual([
      {
        id: 1,
        place: null,
        country: 'Portugal',
        lat: null,
        lng: null,
        note: null,
        pingedAt: '2026-05-01T10:00:00.000Z',
        tripSlug: null,
        tripTitle: null,
        redacted: true,
      },
    ])
  })

  it('shows guests public and guest pings in full, newest first', () => {
    const rows = visiblePings(db, guest)
    expect(rows.map(row => row.place)).toEqual(['Berlin', 'Lisbon'])
    expect(rows[1]).toMatchObject({
      lat: 38.72,
      lng: -9.14,
      note: 'Pastéis',
      redacted: false,
    })
    expect(latestPing(db, guest)?.place).toBe('Berlin')
  })

  it('shows the owner everything', () => {
    expect(visiblePings(db, owner).map(row => row.place)).toEqual(['Home', 'Berlin', 'Lisbon'])
    expect(visiblePings(db, owner, { limit: 1 })).toHaveLength(1)
  })

  it('has nothing for anonymous viewers when nothing is public', () => {
    db.update(pings).set({ visibility: 'guests' }).run()
    expect(latestPing(db, null)).toBeNull()
  })

  it('hides pings of a trip the viewer can\'t see, whatever the ping says', () => {
    const hidden = createTrip(db, { title: 'Secret', startDate: '2026-05-01', visibility: 'private' })
    const forGuests = createTrip(db, { title: 'Guests', startDate: '2026-05-01', visibility: 'guests' })
    createPing(db, {
      place: 'Hideout',
      lat: '1',
      lng: '1',
      visibility: 'public',
      tripId: String(hidden.id),
      pingedAt: '2026-05-04T10:00:00Z',
    })
    createPing(db, {
      place: 'Camp',
      country: 'Chile',
      lat: '2',
      lng: '2',
      visibility: 'public',
      tripId: String(forGuests.id),
      pingedAt: '2026-05-05T10:00:00Z',
    })

    expect(visiblePings(db, null).map(row => row.country)).toEqual(['Portugal'])
    expect(visiblePings(db, guest).map(row => row.place)).toEqual(['Camp', 'Berlin', 'Lisbon'])
    expect(visiblePings(db, guest, { tripId: forGuests.id })).toMatchObject([
      { place: 'Camp', tripSlug: forGuests.slug, tripTitle: 'Guests' },
    ])
    expect(visiblePings(db, guest, { tripId: hidden.id })).toEqual([])
    expect(visiblePings(db, owner, { tripId: hidden.id }).map(row => row.place)).toEqual(['Hideout'])
  })
})
