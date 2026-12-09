import { eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ensureOwner } from '#lib/server/auth/owner.ts'
import { db } from '#lib/server/db/index.ts'
import { destinations, notifications, stops as stopRows, trips, users } from '#lib/server/db/schema.ts'
import { testGuest } from '#lib/server/db/testing.ts'
import { geocode } from '#lib/server/geocode.ts'
import { route } from '#lib/server/routing.ts'
import { followDestination, followEverything } from '#lib/server/subscriptions.ts'
import * as leg from './legs/[id]/+server.ts'
import * as somedayList from './someday/+server.ts'
import * as someday from './someday/[id]/+server.ts'
import * as somedayPlan from './someday/[id]/plan/+server.ts'
import * as stop from './stops/[id]/+server.ts'
import * as stopMove from './stops/[id]/move/+server.ts'
import * as tripList from './trips/+server.ts'
import * as trip from './trips/[slug]/+server.ts'
import * as entries from './trips/[slug]/entries/+server.ts'
import * as legList from './trips/[slug]/legs/+server.ts'
import * as stops from './trips/[slug]/stops/+server.ts'

// Postcards are switched off on the site. These tests keep them working for when they're back
vi.mock('#lib/postcards.ts', () => ({ POSTCARDS: true }))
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
  geocode: vi.fn(),
}))

vi.mock('#lib/server/routing.ts', () => ({
  route: vi.fn(async () => [
    [8.81, 53.08],
    [9.5, 53.3],
    [10.01, 53.55],
  ]),
}))

let owner: Awaited<ReturnType<typeof ensureOwner>>
let follower: typeof users.$inferSelect

beforeAll(async () => {
  owner = await ensureOwner(db, 'owner@example.com')

  // Following everything puts the guest on the list, so anything that notifies shows up in the outbox
  const guest = await testGuest(db, owner.id, 'guest@example.com')
  await followEverything(db, guest.id, owner.id)
  follower = await testGuest(db, owner.id, 'sam@example.com')
})

beforeEach(async () => {
  await db.delete(notifications)
  await db.delete(trips)
  await db.delete(destinations)
  vi.mocked(geocode).mockClear()
})

const outbox = async () => await db.select({ kind: notifications.kind }).from(notifications)

type Handler = (event: never) => Response | Promise<Response>

function call(handler: Handler, params: Record<string, string> = {}, body?: unknown) {
  const request = new Request('http://where.example/api', body === undefined
    ? {}
    : {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
  const event = {
    request,
    params,
    locals: { user: owner, locale: 'en' },
  }
  return handler(event as never)
}

async function read(response: Response) {
  const body = response.status === 204
    ? null
    : await response.json()
  return { status: response.status, body }
}

describe('legs', () => {
  it('routes a leg by road along the roads, and drops the path once it goes by ship', async () => {
    await call(trip.PUT, { slug: 'north' }, { title: 'North', startDate: '2026-05-01', notify: false })
    const ends = {
      segment: 'out',
      fromName: 'Bremen',
      fromLat: 53.08,
      fromLng: 8.81,
      toName: 'Hamburg',
      toLat: 53.55,
      toLng: 10.01,
    }

    const created = await read(await call(legList.POST, { slug: 'north' }, { ...ends, mode: 'road' }))
    expect(created.status).toBe(201)
    expect(created.body.path).toEqual([
      [8.81, 53.08],
      [9.5, 53.3],
      [10.01, 53.55],
    ])
    expect(vi.mocked(route)).toHaveBeenLastCalledWith([
      [8.81, 53.08],
      [10.01, 53.55],
    ], { profile: 'driving-car' })

    const patched = await read(await call(leg.PATCH, {
      id: String(created.body.id),
    }, { mode: 'ship' }))
    expect(patched.body).toMatchObject({ mode: 'ship', path: null })
  })
})

describe('trips', () => {
  it('creates a trip and lists it', async () => {
    const created = await read(await call(tripList.POST, {}, { title: 'Portugal', startDate: '2026-05-01', notify: false }))
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({ slug: 'portugal', title: 'Portugal', visibility: 'guests' })
    expect(await outbox()).toEqual([])

    const listed = await read(await call(tripList.GET))
    expect(listed.body).toEqual([
      expect.objectContaining({ slug: 'portugal', title: 'Portugal' }),
    ])
  })

  it('answers a validation error with its key and message', async () => {
    const { status, body } = await read(await call(tripList.POST, {}, { title: 'Portugal' }))
    expect(status).toBe(400)
    expect(body.error).toBe('errors.startDateRequired')
    expect(typeof body.message).toBe('string')
  })

  it('upserts by slug, creating once and updating after', async () => {
    const first = await read(await call(trip.PUT, { slug: 'lisbon-2024' }, { title: 'Lisbon', startDate: '2024-03-01', notify: false }))
    expect(first.status).toBe(201)
    expect(first.body).toMatchObject({ slug: 'lisbon-2024', title: 'Lisbon' })

    const second = await read(await call(trip.PUT, { slug: 'lisbon-2024' }, { title: 'Lisbon again', startDate: '2024-03-01', notify: false }))
    expect(second.status).toBe(200)
    expect(second.body).toMatchObject({ id: first.body.id, slug: 'lisbon-2024', title: 'Lisbon again' })

    expect(await db.select().from(trips)).toHaveLength(1)
    expect(await outbox()).toEqual([])
  })

  it('patches only the fields sent and stays quiet when told', async () => {
    await call(trip.PUT, { slug: 'lisbon-2024' }, {
      title: 'Lisbon',
      summary: 'Trams.',
      startDate: '2024-03-01',
      visibility: 'private',
      notify: false,
    })

    const patched = await read(await call(trip.PATCH, { slug: 'lisbon-2024' }, { visibility: 'public', notify: false }))
    expect(patched.status).toBe(200)
    expect(patched.body).toMatchObject({
      slug: 'lisbon-2024',
      title: 'Lisbon',
      summary: 'Trams.',
      startDate: '2024-03-01',
      visibility: 'public',
    })
    expect(await outbox()).toEqual([])

    const cleared = await read(await call(trip.PATCH, { slug: 'lisbon-2024' }, { summary: null }))
    expect(cleared.body).toMatchObject({ title: 'Lisbon', summary: null, visibility: 'public' })
    expect((await call(trip.PATCH, { slug: 'nowhere' }, { title: 'x' })).status).toBe(404)
  })

  it('refuses to create under a slug that isn\'t one', async () => {
    const { status, body } = await read(await call(trip.PUT, { slug: 'Not A Slug' }, { title: 'Lisbon', startDate: '2024-03-01' }))
    expect(status).toBe(400)
    expect(body.error).toBe('bad_request')
    expect(await db.select().from(trips)).toEqual([])
  })

  it('answers 404 for an unknown slug', async () => {
    const { status, body } = await read(await call(trip.GET, { slug: 'nowhere' }))
    expect(status).toBe(404)
    expect(body).toEqual({ error: 'not_found' })
  })

  it('returns the trip with its stops and entries, then deletes it', async () => {
    await call(trip.PUT, { slug: 'porto' }, { title: 'Porto', startDate: '2026-05-01', notify: false })

    const porto = await read(await call(stops.POST, { slug: 'porto' }, {
      name: 'Porto',
      lat: 41.15,
      lng: -8.61,
      country: 'Portugal',
    }))
    expect(porto.status).toBe(201)
    expect(porto.body).toMatchObject({
      name: 'Porto',
      lat: 41.15,
      lng: -8.61,
      position: 1,
      geocodeFailed: false,
    })
    expect(geocode).not.toHaveBeenCalled()

    const entry = await read(await call(entries.POST, { slug: 'porto' }, {
      date: '2026-05-02',
      body: 'Tiles everywhere.',
      stopId: porto.body.id,
      notify: false,
    }))
    expect(entry.status).toBe(201)
    expect(entry.body).toMatchObject({ stopId: porto.body.id, body: 'Tiles everywhere.' })
    expect(await outbox()).toEqual([])

    const details = await read(await call(trip.GET, { slug: 'porto' }))
    expect(details.body).toMatchObject({
      slug: 'porto',
      stops: [
        { id: porto.body.id, name: 'Porto', dayTrips: [] },
      ],
      entries: [
        { id: entry.body.id },
      ],
      photos: [],
    })

    expect((await call(trip.DELETE, { slug: 'porto' })).status).toBe(204)
    expect(await db.select().from(trips)).toEqual([])
    expect((await call(trip.GET, { slug: 'porto' })).status).toBe(404)
  })

  it('notifies for a journal entry unless told not to', async () => {
    await call(trip.PUT, { slug: 'porto' }, { title: 'Porto', startDate: '2026-05-01', notify: false })

    await call(entries.POST, { slug: 'porto' }, { date: '2026-05-02', body: 'Quiet.', notify: false })
    expect(await outbox()).toEqual([])

    await call(entries.POST, { slug: 'porto' }, { date: '2026-05-03', body: 'Loud.' })
    expect(await outbox()).toEqual([
      { kind: 'journal' },
    ])
  })
})

describe('stops', () => {
  it('patches only the fields sent and moves within the trip', async () => {
    await call(trip.PUT, { slug: 'porto' }, { title: 'Porto', startDate: '2026-05-01', notify: false })
    const first = await read(await call(stops.POST, { slug: 'porto' }, { name: 'Porto', lat: 41.15, lng: -8.61 }))
    await call(stops.POST, { slug: 'porto' }, { name: 'Braga', lat: 41.55, lng: -8.42 })

    const patched = await read(await call(stop.PATCH, {
      id: String(first.body.id),
    }, { note: 'Rainy' }))
    expect(patched.status).toBe(200)
    expect(patched.body).toMatchObject({
      name: 'Porto',
      lat: 41.15,
      lng: -8.61,
      note: 'Rainy',
      geocodeFailed: false,
    })
    expect(geocode).not.toHaveBeenCalled()

    // Cleared coordinates get looked up again by the stop's name
    vi.mocked(geocode).mockResolvedValueOnce({ lat: 41.16, lng: -8.62, country: 'Portugal' })
    const relocated = await read(await call(stop.PATCH, {
      id: String(first.body.id),
    }, { lat: null, lng: null }))
    expect(geocode).toHaveBeenCalledWith('Porto')
    expect(relocated.body).toMatchObject({
      lat: 41.16,
      lng: -8.62,
      country: 'Portugal',
      geocodeFailed: false,
    })

    const moved = await read(await call(stopMove.POST, {
      id: String(first.body.id),
    }, { direction: 'down' }))
    expect(moved.status).toBe(200)
    expect(moved.body).toMatchObject({ id: first.body.id, position: 2 })

    expect((await call(stopMove.POST, {
      id: String(first.body.id),
    }, { direction: 'sideways' })).status).toBe(400)
    expect((await call(stop.PATCH, { id: 'abc' }, { note: 'x' })).status).toBe(404)
    expect((await call(stop.DELETE, { id: '999' })).status).toBe(404)
    expect((await call(stop.DELETE, {
      id: String(first.body.id),
    })).status).toBe(204)
  })
})

describe('someday', () => {
  const helsinki = {
    name: 'Helsinki',
    country: 'Finland',
    lat: 60.17,
    lng: 24.94,
  }

  const queued = async () => await db.select({ email: users.email, kind: notifications.kind })
    .from(notifications)
    .innerJoin(users, eq(users.id, notifications.userId))

  it('creates a destination and lists it', async () => {
    const created = await read(await call(somedayList.POST, {}, { ...helsinki, note: 'Sauna' }))
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({
      ...helsinki,
      note: 'Sauna',
      visibility: 'public',
      tripId: null,
      geocodeFailed: false,
    })
    expect(geocode).not.toHaveBeenCalled()

    const listed = await read(await call(somedayList.GET))
    expect(listed.body).toEqual([
      expect.objectContaining({ id: created.body.id, name: 'Helsinki', tripSlug: null }),
    ])

    const missing = await read(await call(somedayList.POST, {}, { country: 'Finland' }))
    expect(missing.status).toBe(400)
    expect(missing.body.error).toBe('errors.nameRequired')
  })

  it('patches only the fields sent and deletes', async () => {
    const created = await read(await call(somedayList.POST, {}, helsinki))
    const id = String(created.body.id)

    const patched = await read(await call(someday.PATCH, { id }, { note: 'Midsummer', visibility: 'guests' }))
    expect(patched.status).toBe(200)
    expect(patched.body).toMatchObject({ ...helsinki, note: 'Midsummer', visibility: 'guests' })

    expect((await call(someday.DELETE, { id })).status).toBe(204)
    expect(await db.select().from(destinations)).toEqual([])
  })

  it('plans a new trip with one stop there and tells the destination\'s followers', async () => {
    const created = await read(await call(somedayList.POST, {}, helsinki))
    await followDestination(db, follower.id, created.body.id)

    const planned = await read(await call(somedayPlan.POST, {
      id: String(created.body.id),
    }, { startDate: '2027-06-01' }))
    expect(planned.status).toBe(200)
    expect(planned.body).toMatchObject({
      id: created.body.id,
      tripId: planned.body.trip.id,
      trip: {
        title: 'Helsinki',
        slug: 'helsinki',
        startDate: '2027-06-01',
        visibility: 'guests',
      },
      geocodeFailed: false,
    })
    expect(await db.select().from(stopRows)).toEqual([
      expect.objectContaining({
        tripId: planned.body.trip.id,
        name: 'Helsinki',
        lat: 60.17,
        lng: 24.94,
        position: 1,
      }),
    ])

    // The guest follows everything, so they hear about the trip and not the destination on top
    expect(await queued()).toEqual([
      { email: 'guest@example.com', kind: 'trip' },
      { email: 'sam@example.com', kind: 'destination' },
    ])
  })

  it('plans with a trip that\'s already there', async () => {
    await call(trip.PUT, { slug: 'baltics' }, { title: 'Baltics', startDate: '2027-06-01', notify: false })
    const created = await read(await call(somedayList.POST, {}, helsinki))
    await followDestination(db, follower.id, created.body.id)

    const planned = await read(await call(somedayPlan.POST, {
      id: String(created.body.id),
    }, { tripSlug: 'baltics' }))
    expect(planned.status).toBe(200)
    expect(planned.body).toMatchObject({
      trip: { slug: 'baltics' },
      geocodeFailed: false,
    })
    expect(planned.body.tripId).toBe(planned.body.trip.id)
    expect(await db.select().from(stopRows)).toEqual([])
    expect(await queued()).toEqual([
      { email: 'sam@example.com', kind: 'destination' },
    ])

    const listed = await read(await call(somedayList.GET))
    expect(listed.body).toEqual([
      expect.objectContaining({ tripSlug: 'baltics', tripTitle: 'Baltics' }),
    ])

    const unknown = await read(await call(somedayPlan.POST, {
      id: String(created.body.id),
    }, { tripSlug: 'nowhere' }))
    expect(unknown.status).toBe(400)
    expect(unknown.body.error).toBe('errors.tripNotFound')
    expect((await call(somedayPlan.POST, {
      id: String(created.body.id),
    }, { tripSlug: 'baltics', startDate: '2027-06-01' })).status).toBe(400)
  })

  it('answers 404 for an unknown destination', async () => {
    expect((await call(someday.PATCH, { id: '999' }, { note: 'x' })).status).toBe(404)
    expect((await call(someday.PATCH, { id: 'abc' }, { note: 'x' })).status).toBe(404)
    expect((await call(someday.DELETE, { id: '999' })).status).toBe(404)
    expect((await call(somedayPlan.POST, { id: '999' }, { startDate: '2027-06-01' })).status).toBe(404)
  })
})
