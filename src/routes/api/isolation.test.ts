import type { User } from '#lib/server/db/schema.ts'
import { asc } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApiKey } from '#lib/server/auth/apikeys.ts'
import { addDayTrip, addDayTripPin } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { apiKeys, dayTripPins, dayTrips, destinations, journalEntries, legs, photos, stops, trips } from '#lib/server/db/schema.ts'
import { emptyDb, MATCHUPS, testGuest, testSides } from '#lib/server/db/testing.ts'
import { createDestination } from '#lib/server/destinations.ts'
import { addLeg } from '#lib/server/legs.ts'
import { setSpacesMode } from '#lib/server/policy.ts'
import { addJournalEntry, addStop, createTrip } from '#lib/server/trips.ts'
import * as dayTrip from './daytrips/[id]/+server.ts'
import * as dayTripMove from './daytrips/[id]/move/+server.ts'
import * as dayTripPinList from './daytrips/[id]/pins/+server.ts'
import * as entry from './entries/[id]/+server.ts'
import * as leg from './legs/[id]/+server.ts'
import * as legMove from './legs/[id]/move/+server.ts'
import * as photo from './photos/[id]/+server.ts'
import * as photoMove from './photos/[id]/move/+server.ts'
import * as pin from './pins/[id]/+server.ts'
import * as pinMove from './pins/[id]/move/+server.ts'
import * as somedayList from './someday/+server.ts'
import * as someday from './someday/[id]/+server.ts'
import * as somedayPlan from './someday/[id]/plan/+server.ts'
import * as stop from './stops/[id]/+server.ts'
import * as stopDayTrips from './stops/[id]/daytrips/+server.ts'
import * as stopMove from './stops/[id]/move/+server.ts'
import * as tripList from './trips/+server.ts'
import * as trip from './trips/[slug]/+server.ts'
import * as entryList from './trips/[slug]/entries/+server.ts'
import * as legList from './trips/[slug]/legs/+server.ts'
import * as photoList from './trips/[slug]/photos/+server.ts'
import * as stopList from './trips/[slug]/stops/+server.ts'

vi.mock('#lib/server/db/index.ts', async () => (await import('#lib/server/db/testing.ts')).testDbModule())
vi.mock('$app/env/private', () => ({
  OWNER_EMAIL: 'owner@example.com',
  ORIGIN: 'https://where.example',
  RESEND_API_KEY: undefined,
  ORS_API_KEY: undefined,
  EMAIL_FROM: 'test@example.com',
  PHOTOS_DIR: './data/test-photos',
  S3_BUCKET: undefined,
}))
vi.mock('#lib/server/geocode.ts', () => ({
  geocode: vi.fn(async () => null),
  reverseGeocode: vi.fn(async () => null),
}))
vi.mock('#lib/server/routing.ts', () => ({
  route: vi.fn(async () => null),
}))

// A's API key against B's things, for every pairing of the site's owner, a second owner made by hand and a traveller
// that MATCHUPS lists. Every call here is A's key reaching for one of B's things by its id or slug, and has to get the
// answer a missing one gets

let a: User
let b: User
let guestOfB: User
let theirs: Awaited<ReturnType<typeof world>>

async function world(owner: User) {
  const shown = await createTrip(db, owner, {
    title: 'B open',
    slug: 'b-open',
    startDate: '2026-04-01',
    visibility: 'public',
  })
  const kept = await createTrip(db, owner, {
    title: 'B guests',
    slug: 'b-guests',
    startDate: '2026-05-01',
    visibility: 'guests',
  })
  const first = (await addStop(db, owner, kept.id, { name: 'Porto', lat: 41.15, lng: -8.61 }))!
  const second = (await addStop(db, owner, kept.id, { name: 'Lisbon', lat: 38.72, lng: -9.14 }))!
  const route = (await addLeg(db, owner, kept.id, {
    segment: 'out',
    fromName: 'Home',
    fromLat: 53.08,
    fromLng: 8.81,
    toName: 'Porto',
    toLat: 41.15,
    toLng: -8.61,
  }))!
  const written = (await addJournalEntry(db, owner, kept.id, { date: '2026-05-02', body: 'B wrote this' }))!
  const day = (await addDayTrip(db, owner, first.id, { title: 'Sintra' }))!
  const dropped = (await addDayTripPin(db, owner, day.id, { name: 'Pena', lat: 38.79, lng: -9.39 }))!
  const place = await createDestination(db, owner, { name: 'Svalbard', visibility: 'guests' })

  // A row with no file behind it, so nothing here writes to the photo folder
  const [shot] = await db.insert(photos).values({
    tripId: kept.id,
    position: 1,
    width: 4,
    height: 3,
  }).returning()

  return {
    shown,
    kept,
    first,
    second,
    route,
    written,
    day,
    dropped,
    place,
    shot,
  }
}

type Handler = (event: never) => Response | Promise<Response>

async function call(handler: Handler, params: Record<string, string> = {}, body?: unknown, user: User = a) {
  const request = new Request('http://where.example/api', body === undefined
    ? {}
    : {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
  const response = await handler({
    request,
    params,
    locals: { user, locale: 'en' },
  } as never)
  return {
    status: response.status,
    body: response.status === 204
      ? null
      : await response.json(),
  }
}

async function everything() {
  const tables = {
    trips,
    stops,
    legs,
    journalEntries,
    photos,
    dayTrips,
    dayTripPins,
    destinations,
    apiKeys,
  }
  const rows: Record<string, unknown[]> = {}
  for (const [name, table] of Object.entries(tables))
    rows[name] = await db.select().from(table).orderBy(asc(table.id))
  return rows
}

describe.each(MATCHUPS)('$a against $b', (matchup) => {
  beforeAll(async () => {
    await emptyDb(db)
    ;({ a, b } = await testSides(db, matchup))
    guestOfB = await testGuest(db, b.id, 'guest-b@example.com')
    await createApiKey(db, b.id, 'B laptop')
    theirs = await world(b)
  })

  afterAll(() => setSpacesMode('off'))

  describe('the API against another owner\'s things', () => {
    it('answers 404 for every one of B\'s records and changes nothing', async () => {
      const before = await everything()
      const t = theirs
      const id = (row: { id: number }) => ({
        id: String(row.id),
      })
      const up = { direction: 'up' }

      const calls: [string, Handler, Record<string, string>, unknown?][] = [
        [
          'GET trip',
          trip.GET,
          { slug: t.kept.slug },
        ],
        [
          'GET public trip',
          trip.GET,
          { slug: t.shown.slug },
        ],
        [
          'PATCH trip',
          trip.PATCH,
          { slug: t.kept.slug },
          { title: 'Mine now' },
        ],
        [
          'DELETE trip',
          trip.DELETE,
          { slug: t.kept.slug },
        ],
        [
          'POST stop',
          stopList.POST,
          { slug: t.kept.slug },
          { name: 'Planted' },
        ],
        [
          'POST entry',
          entryList.POST,
          { slug: t.kept.slug },
          { date: '2026-05-03', body: 'Planted' },
        ],
        [
          'POST leg',
          legList.POST,
          { slug: t.kept.slug },
          {
            segment: 'out',
            fromName: 'X',
            fromLat: 1,
            fromLng: 1,
            toName: 'Y',
            toLat: 2,
            toLng: 2,
          },
        ],
        [
          'POST photos',
          photoList.POST,
          { slug: t.kept.slug },
          {},
        ],
        [
          'PATCH stop',
          stop.PATCH,
          id(t.first),
          { name: 'Renamed' },
        ],
        [
          'DELETE stop',
          stop.DELETE,
          id(t.first),
        ],
        [
          'move stop',
          stopMove.POST,
          id(t.second),
          up,
        ],
        [
          'POST day trip',
          stopDayTrips.POST,
          id(t.first),
          { title: 'Planted' },
        ],
        [
          'PATCH leg',
          leg.PATCH,
          id(t.route),
          { label: 'Mine now' },
        ],
        [
          'DELETE leg',
          leg.DELETE,
          id(t.route),
        ],
        [
          'move leg',
          legMove.POST,
          id(t.route),
          up,
        ],
        [
          'PATCH entry',
          entry.PATCH,
          id(t.written),
          { body: 'Rewritten' },
        ],
        [
          'DELETE entry',
          entry.DELETE,
          id(t.written),
        ],
        [
          'PATCH photo',
          photo.PATCH,
          id(t.shot),
          { caption: 'Mine now' },
        ],
        [
          'PUT photo',
          photo.PUT,
          id(t.shot),
          {},
        ],
        [
          'DELETE photo',
          photo.DELETE,
          id(t.shot),
        ],
        [
          'move photo',
          photoMove.POST,
          id(t.shot),
          up,
        ],
        [
          'PATCH day trip',
          dayTrip.PATCH,
          id(t.day),
          { title: 'Renamed' },
        ],
        [
          'DELETE day trip',
          dayTrip.DELETE,
          id(t.day),
        ],
        [
          'move day trip',
          dayTripMove.POST,
          id(t.day),
          up,
        ],
        [
          'POST pin',
          dayTripPinList.POST,
          id(t.day),
          { name: 'Planted', lat: 1, lng: 1 },
        ],
        [
          'PATCH pin',
          pin.PATCH,
          id(t.dropped),
          { name: 'Moved' },
        ],
        [
          'DELETE pin',
          pin.DELETE,
          id(t.dropped),
        ],
        [
          'move pin',
          pinMove.POST,
          id(t.dropped),
          up,
        ],
        [
          'PATCH place',
          someday.PATCH,
          id(t.place),
          { name: 'Mine now' },
        ],
        [
          'DELETE place',
          someday.DELETE,
          id(t.place),
        ],
        [
          'plan place',
          somedayPlan.POST,
          id(t.place),
          { title: 'Stolen', startDate: '2026-09-01' },
        ],
      ]

      for (const [name, handler, params, body] of calls)
        expect((await call(handler, params, body)).status, name).toBe(404)

      expect(await everything()).toEqual(before)
    })

    it('lists none of B\'s trips or places', async () => {
      const listed = await call(tripList.GET)
      // A's key works, so every 404 above is the policy and not a key turned away
      expect(listed.status).toBe(200)
      const slugs = listed.body.map((row: { slug: string }) => row.slug)
      expect(slugs).not.toContain(theirs.shown.slug)
      expect(slugs).not.toContain(theirs.kept.slug)

      const places = await call(somedayList.GET)
      expect(places.body.map((row: { id: number }) => row.id)).not.toContain(theirs.place.id)
    })

    it('won\'t plan a place of A\'s into a trip of B\'s, and answers as it would for a slug nobody has', async () => {
      const mine = await createDestination(db, a, { name: 'Kyoto' })
      const before = await everything()

      const into = await call(somedayPlan.POST, {
        id: String(mine.id),
      }, { tripSlug: theirs.kept.slug })
      const nowhere = await call(somedayPlan.POST, {
        id: String(mine.id),
      }, { tripSlug: 'no-such-trip' })
      expect(into).toEqual(nowhere)
      expect(into.status).toBe(400)

      expect(await everything()).toEqual(before)
    })

    // Slugs are each owner's own, so B's slug is free for A. The PUT makes A a trip and leaves B's be, and answers
    // as it would for a slug nobody has, so it tells A nothing about B
    it('won\'t take over B\'s slug with a PUT, nor say B has it', async () => {
      const before = await everything()

      const put = await call(trip.PUT, { slug: theirs.kept.slug }, { title: 'Mine now', startDate: '2026-05-01', notify: false })
      expect(put.status).toBe(201)
      expect(put.body).toMatchObject({ slug: theirs.kept.slug, ownerId: a.id, title: 'Mine now' })

      const after = await everything()
      expect(after.trips.filter(row => (row as { id: number }).id !== put.body.id)).toEqual(before.trips)
      expect({ ...after, trips: [] }).toEqual({ ...before, trips: [] })

      const fresh = await call(trip.PUT, { slug: 'nobody-has-this' }, { title: 'Mine now', startDate: '2026-05-01', notify: false })
      expect(fresh.status).toBe(put.status)
      expect(Object.keys(fresh.body).sort()).toEqual(Object.keys(put.body).sort())
    })

    it('turns away B\'s guest and anyone who can\'t own things', async () => {
      expect((await call(trip.GET, { slug: theirs.shown.slug }, undefined, guestOfB)).status).toBe(401)
      expect((await call(tripList.GET, {}, undefined, guestOfB)).status).toBe(401)
    })
  })
})
