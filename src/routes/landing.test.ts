import type { User } from '#lib/server/db/schema.ts'
import { eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '#lib/server/db/index.ts'
import { journalEntries, photos, trips, users } from '#lib/server/db/schema.ts'
import { emptyDb, testGuest, testOwner, testTraveller } from '#lib/server/db/testing.ts'
import { createHome } from '#lib/server/homes.ts'
import { FEED_PAGE } from '#lib/server/landing.ts'
import { setMember } from '#lib/server/members.ts'
import { setSpacesMode } from '#lib/server/policy.ts'
import { addJournalEntry, addStop, createTrip, deleteTrip } from '#lib/server/trips.ts'
import { load as homeLoad } from './[[space=space]]/+page.server.ts'
import { load as tripLoad } from './[[space=space]]/trips/[slug]/+page.server.ts'
import { load as adminLayoutLoad } from './admin/+layout.server.ts'
import { load as overviewLoad } from './admin/+page.server.ts'
import { load as guestsLoad } from './admin/guests/+page.server.ts'
import { load as homesLoad } from './admin/homes/+page.server.ts'
import { load as invitesLoad } from './admin/invites/+page.server.ts'
import { load as keysLoad } from './admin/keys/+page.server.ts'
import { GET as oldOutbox } from './admin/notifications/+server.ts'
import { load as requestsLoad } from './admin/requests/+page.server.ts'
import { load as siteLoad } from './admin/site/+page.server.ts'
import { load as outboxLoad } from './admin/site/outbox/+page.server.ts'
import { actions as siteSettingsActions, load as siteSettingsLoad } from './admin/site/settings/+page.server.ts'
import { load as travellersLoad } from './admin/site/travellers/+page.server.ts'
import { load as somedayLoad } from './admin/someday/+page.server.ts'
import { actions as spaceSettingsActions, load as spaceSettingsLoad } from './admin/space/+page.server.ts'
import { GET as oldTravellers } from './admin/travellers/+server.ts'
import { load as adminTripsLoad } from './admin/trips/+page.server.ts'
import { load as adminTripLoad } from './admin/trips/[id]/+page.server.ts'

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

// The site's own front page, at the root once spaces are on and I've picked a handle, and the admin split into my
// space and the site's. Everyone here is made by hand: me, two travellers, one of them later taken away, and guests

interface EventOptions {
  params?: Record<string, string>
  form?: Record<string, string | number>
  url?: string
  route?: string | null
}

function event(user: User | null, { params = {}, form, url = 'https://where.example/', route = null }: EventOptions = {}) {
  const body = new FormData()
  for (const [name, value] of Object.entries(form ?? {}))
    body.set(name, String(value))

  return {
    request: form
      ? new Request(url, { method: 'POST', body })
      : new Request(url),
    params,
    route: { id: route },
    url: new URL(url),
    locals: { user, locale: 'en' },
    cookies: {
      get: () => undefined,
      set: () => {},
      delete: () => {},
    },
    getClientAddress: () => '127.0.0.1',
  } as never
}

type Run = (event: never) => unknown

async function run(fn: Run, ev: never): Promise<{ status: number, location?: string, data?: any }> {
  try {
    const data = await fn(ev) as { status?: number, data?: unknown } | undefined
    if (data && typeof data.status === 'number' && data.status >= 400)
      return { status: data.status, data: data.data }
    return { status: 200, data }
  }
  catch (thrown) {
    const { status, location } = thrown as { status: number, location?: string }
    return { status, location }
  }
}

async function fresh(user: User) {
  return (await db.select().from(users).where(eq(users.id, user.id)))[0]
}

function day(offset: number) {
  return new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
}

async function landingFor(user: User | null, url = 'https://where.example/') {
  const result = await run(homeLoad as Run, event(user, { url }))
  expect(result.status).toBe(200)
  expect(result.data.landing).not.toBeNull()
  return result.data.landing
}

// ── The world ──

let a: User
let sam: User
let tia: User
let friendOfSam: User
let palOfA: User
let stranger: User
let ids: Record<string, number>

async function world() {
  setSpacesMode('invite')
  a = await testOwner(db)
  ;[a] = await db.update(users).set({ name: 'Andrew' }).where(eq(users.id, a.id)).returning()
  sam = await testTraveller(db, 'sam@example.com', 'sam')
  ;[sam] = await db.update(users).set({ name: 'Sam' }).where(eq(users.id, sam.id)).returning()
  tia = await testTraveller(db, 'tia@example.com', 'tia')
  friendOfSam = await testGuest(db, sam.id, 'friend@example.com')
  ;[friendOfSam] = await db.update(users).set({ name: 'Secret Friend' }).where(eq(users.id, friendOfSam.id)).returning()
  palOfA = await testGuest(db, a.id, 'pal@example.com')
  stranger = (await db.insert(users).values({ email: 'stranger@example.com' }).returning())[0]

  const aOpen = await createTrip(db, a, {
    title: 'Andrew open',
    startDate: '2025-03-01',
    endDate: '2025-03-10',
    visibility: 'public',
  })
  await addStop(db, a, aOpen.id, {
    name: 'Porto',
    lat: 41.15,
    lng: -8.61,
    country: 'Portugal',
  })
  const aGuests = await createTrip(db, a, { title: 'Andrew guests only', startDate: '2025-04-01', visibility: 'guests' })
  const samOpen = await createTrip(db, sam, {
    title: 'Sam open road',
    startDate: '2025-05-01',
    endDate: '2025-05-10',
    visibility: 'public',
  })
  await addStop(db, sam, samOpen.id, {
    name: 'Oslo',
    lat: 59.91,
    lng: 10.75,
    country: 'Norway',
  })
  await addJournalEntry(db, sam, samOpen.id, { date: '2025-05-02', title: 'Sam wrote publicly', body: 'A **long** day on the [fjord](https://example.com).' })
  const samGuests = await createTrip(db, sam, { title: 'Sam guests only', startDate: '2025-06-01', visibility: 'guests' })
  await addStop(db, sam, samGuests.id, {
    name: 'Bergen',
    lat: 60.39,
    lng: 5.32,
    country: 'Norway',
  })
  await addJournalEntry(db, sam, samGuests.id, { date: '2025-06-02', title: 'Sam guests entry', body: 'Only friends read this.' })
  const samPrivate = await createTrip(db, sam, { title: 'Sam private', startDate: '2025-07-01', visibility: 'private' })
  const tiaOpen = await createTrip(db, tia, { title: 'Tia open', startDate: '2025-08-01', visibility: 'public' })
  await addStop(db, tia, tiaOpen.id, {
    name: 'Rome',
    lat: 41.9,
    lng: 12.5,
    country: 'Italy',
  })
  const doomed = await createTrip(db, a, { title: 'Doomed trip', startDate: '2025-09-01', visibility: 'public' })
  await addJournalEntry(db, a, doomed.id, { date: '2025-09-02', title: 'Doomed entry', body: 'Gone soon.' })
  await deleteTrip(db, a, doomed.id)

  // Rows with no file behind them. One put up for everyone, one held back to the trip's guests
  await db.insert(photos).values([
    {
      tripId: samOpen.id,
      position: 1,
      width: 4,
      height: 3,
      addedBy: sam.id,
    },
    {
      tripId: samOpen.id,
      position: 2,
      width: 4,
      height: 3,
      addedBy: sam.id,
    },
    {
      tripId: samOpen.id,
      position: 3,
      width: 4,
      height: 3,
      addedBy: sam.id,
      visibility: 'guests',
    },
  ])

  // Sam's home is for Sam's guests. Andrew's for Andrew's
  await createHome(db, sam, {
    name: 'Lisbon',
    lat: 38.7223,
    lng: -9.1393,
    since: '2024-01-01',
  })
  await createHome(db, a, {
    name: 'Calgary',
    lat: 51.05,
    lng: -114.07,
    since: '2024-01-01',
  })

  ids = {
    aOpen: aOpen.id,
    aGuests: aGuests.id,
    samOpen: samOpen.id,
    samGuests: samGuests.id,
    samPrivate: samPrivate.id,
    tiaOpen: tiaOpen.id,
  }
}

async function pickHandle(handle: string) {
  const result = await run(siteSettingsActions.handle as Run, event(a, {
    form: { handle },
  }))
  a = await fresh(a)
  return result
}

beforeEach(() => setSpacesMode('invite'))

// ── Where / leads ──

describe('the root', () => {
  beforeAll(async () => {
    await emptyDb(db)
    await world()
  })

  it('is my space with spaces off, even with a handle in my row', async () => {
    setSpacesMode('off')
    await db.update(users).set({ handle: 'andrew' }).where(eq(users.id, a.id))

    const root = await run(homeLoad as Run, event(null))
    expect(root.status).toBe(200)
    expect(root.data.landing).toBeNull()
    expect(root.data.site).toBe(true)
    expect(root.data.space).toBeNull()
    expect(root.data.trips.map((trip: { title: string }) => trip.title)).toEqual(['Andrew open'])
    expect((await run(homeLoad as Run, event(null, {
      params: { space: '@andrew' },
    }))).status).toBe(404)
    expect((await run(tripLoad as Run, event(null, {
      params: { slug: 'andrew-open' },
    }))).status).toBe(200)

    await db.update(users).set({ handle: null }).where(eq(users.id, a.id))
    a = await fresh(a)
  })

  it('stays my space with spaces on until I pick a handle', async () => {
    const root = await run(homeLoad as Run, event(null))
    expect(root.data.landing).toBeNull()
    expect(root.data.site).toBe(true)
    expect((await run(tripLoad as Run, event(null, {
      params: { slug: 'andrew-open' },
    }))).status).toBe(200)
  })

  it('becomes the landing once I pick one, with my space at /@handle', async () => {
    expect((await pickHandle('andrew')).status).toBe(200)
    expect(a.handle).toBe('andrew')

    const root = await landingFor(null)
    expect(root.first).toBe(true)

    const mine = await run(homeLoad as Run, event(null, {
      params: { space: '@andrew' },
    }))
    expect(mine.status).toBe(200)
    expect(mine.data.landing).toBeNull()
    expect(mine.data.site).toBe(true)
    expect(mine.data.space).toEqual({ handle: 'andrew', name: 'Andrew' })
    expect(mine.data.trips.map((trip: { title: string }) => trip.title)).toEqual(['Andrew open'])

    const trip = await run(tripLoad as Run, event(null, {
      params: { space: '@andrew', slug: 'andrew-open' },
    }))
    expect(trip.status).toBe(200)
  })

  it('sends an old link to one of my trips, or my filtered map, on to where they live now', async () => {
    const trip = await run(tripLoad as Run, event(null, {
      params: { slug: 'andrew-open' },
      url: 'https://where.example/trips/andrew-open?photo=3',
    }))
    expect(trip).toEqual({ status: 302, location: '/@andrew/trips/andrew-open?photo=3' })

    // Whether the trip is there or not, so the redirect gives nothing away
    expect((await run(tripLoad as Run, event(null, {
      params: { slug: 'no-such-trip' },
    }))).location).toBe('/@andrew/trips/no-such-trip')

    const filtered = await run(homeLoad as Run, event(null, { url: 'https://where.example/?country=Portugal' }))
    expect(filtered).toEqual({ status: 302, location: '/@andrew?country=Portugal' })
  })

  it('puts my space back at the root when I clear the handle, and refuses a handle that is taken or reserved', async () => {
    expect((await pickHandle('sam')).status).toBe(400)
    expect((await pickHandle('admin')).status).toBe(400)
    expect(a.handle).toBe('andrew')

    expect((await pickHandle('')).status).toBe(200)
    expect(a.handle).toBeNull()
    expect((await run(homeLoad as Run, event(null))).data.landing).toBeNull()
    expect((await run(homeLoad as Run, event(null, {
      params: { space: '@andrew' },
    }))).status).toBe(404)

    await pickHandle('andrew')
  })

  it('links my trips to my handle from everywhere else once it has moved', async () => {
    const layout = await run(adminLayoutLoad as Run, event(a, { route: '/admin' }))
    expect(layout.data.space).toBe('@andrew')

    const desk = await run(adminTripLoad as Run, event(a, {
      params: {
        id: String(ids.aOpen),
      },
    }))
    expect(desk.data.space).toBe('@andrew')
  })
})

// ── What the landing shows ──

describe('the landing', () => {
  beforeAll(async () => {
    await emptyDb(db)
    await world()
    await pickHandle('andrew')
  })

  it('shows a signed-out reader public things only, and no names but the spaces\' own', async () => {
    const landing = await landingFor(null)
    const titles = landing.feed.items.map((item: { trip: { title: string } }) => item.trip.title)

    expect(new Set(titles)).toEqual(new Set(['Andrew open', 'Sam open road', 'Tia open']))
    expect(landing.feed.items.find((item: { kind: string }) => item.kind === 'photos').count).toBe(2)

    const text = JSON.stringify(landing)
    for (const hidden of [
      'guests only',
      'Sam private',
      'Sam guests entry',
      'Secret Friend',
      'friend@example.com',
      'sam@example.com',
      'Doomed',
    ])
      expect(text).not.toContain(hidden)

    expect(landing.map.trips.map((trip: { title: string }) => trip.title).sort()).toEqual(['Andrew open', 'Sam open road', 'Tia open'])
    expect(landing.own).toBeNull()
  })

  it('shows a guest of one space its guests-only things and none of another\'s', async () => {
    const friend = await landingFor(friendOfSam)
    const titles = new Set(friend.feed.items.map((item: { trip: { title: string } }) => item.trip.title))
    expect(titles.has('Sam guests only')).toBe(true)
    expect(titles.has('Andrew guests only')).toBe(false)
    expect(titles.has('Sam private')).toBe(false)
    expect(JSON.stringify(friend)).toContain('Sam guests entry')
    expect(friend.feed.items.find((item: { kind: string }) => item.kind === 'photos').count).toBe(3)

    const pal = await landingFor(palOfA)
    const palTitles = new Set(pal.feed.items.map((item: { trip: { title: string } }) => item.trip.title))
    expect(palTitles.has('Andrew guests only')).toBe(true)
    expect(palTitles.has('Sam guests only')).toBe(false)
    expect(JSON.stringify(pal)).not.toContain('Sam guests entry')
  })

  it('lets someone on a private trip see it there, the way the trip page would', async () => {
    await setMember(db, sam, ids.samPrivate, friendOfSam.id, 'companion')
    const titles = (await landingFor(friendOfSam)).feed.items.map((item: { trip: { title: string } }) => item.trip.title)
    expect(titles).toContain('Sam private')
    expect((await landingFor(null)).feed.items.map((item: { trip: { title: string } }) => item.trip.title)).not.toContain('Sam private')
  })

  it('links every item into its own space', async () => {
    const landing = await landingFor(null)
    const spaces = Object.fromEntries(landing.feed.items.map((item: { trip: { title: string }, space: string, name: string }) => [
      item.trip.title,
      [item.space, item.name],
    ]))
    expect(spaces['Andrew open']).toEqual(['@andrew', 'Andrew'])
    expect(spaces['Sam open road']).toEqual(['@sam', 'Sam'])
    expect(spaces['Tia open']).toEqual(['@tia', '@tia'])
  })

  it('lists who keeps a space, counting only the trips the reader may see', async () => {
    const counts = (landing: { travellers: { space: string, trips: number }[] }) =>
      Object.fromEntries(landing.travellers.map(person => [person.space, person.trips]))

    expect(counts(await landingFor(null))).toEqual({ '@andrew': 1, '@sam': 1, '@tia': 1 })
    expect(counts(await landingFor(stranger))).toEqual({ '@andrew': 1, '@sam': 1, '@tia': 1 })
    expect(counts(await landingFor(palOfA))).toEqual({ '@andrew': 2, '@sam': 1, '@tia': 1 })
  })

  it('says where someone is only as far as their own space would', async () => {
    const whereIs = (landing: { travellers: { space: string, whereabouts: unknown }[] }, space: string) =>
      landing.travellers.find(person => person.space === space)!.whereabouts as { state: string, home: { name: string } | null } | null

    // Nobody signed out learns when a flat is empty
    expect(whereIs(await landingFor(null), '@sam')).toBeNull()
    expect(whereIs(await landingFor(palOfA), '@sam')).toBeNull()

    const friend = whereIs(await landingFor(friendOfSam), '@sam')
    expect(friend?.state).toBe('home')
    expect(friend?.home?.name).toBe('Lisbon')

    // The town and nothing finer. The coordinates stay on Sam's own map
    expect(JSON.stringify((await landingFor(friendOfSam)).travellers)).not.toMatch(/"lat"|"lng"|38\.72/)
  })

  it('says where someone is on the road to everyone who may see that trip, and never home while a hidden one is underway', async () => {
    const away = await createTrip(db, tia, {
      title: 'Tia away',
      startDate: day(-2),
      endDate: day(5),
      visibility: 'public',
    })
    await addStop(db, tia, away.id, {
      name: 'Kyoto',
      country: 'Japan',
      arriveOn: day(-1),
    })
    const hidden = await createTrip(db, a, {
      title: 'Andrew hidden away',
      startDate: day(-2),
      endDate: day(5),
      visibility: 'private',
    })

    const tiaNow = (await landingFor(null)).travellers.find((person: { space: string }) => person.space === '@tia')
    expect(tiaNow.whereabouts.state).toBe('trip')
    expect(tiaNow.whereabouts.place.name).toBe('Kyoto')

    // My guest would be told I'm at home, except I'm on a trip they can't see
    const mine = (await landingFor(palOfA)).travellers.find((person: { space: string }) => person.space === '@andrew')
    expect(mine.whereabouts).toBeNull()

    await deleteTrip(db, tia, away.id)
    await deleteTrip(db, a, hidden.id)
  })

  it('leaves out a space taken away, everywhere on the page', async () => {
    await db.update(users).set({ space: 'closed' }).where(eq(users.id, tia.id))

    for (const reader of [null, stranger, friendOfSam]) {
      const landing = await landingFor(reader)
      expect(JSON.stringify(landing)).not.toContain('Tia')
      expect(landing.travellers.map((person: { space: string }) => person.space)).not.toContain('@tia')
    }

    await db.update(users).set({ space: 'active' }).where(eq(users.id, tia.id))
  })

  it('offers each reader the way in that fits them', async () => {
    const out = await landingFor(null)
    expect([
      out.mode,
      out.offered,
      out.canStart,
      out.own,
    ]).toEqual(['invite', false, false, null])

    setSpacesMode('request')
    expect((await landingFor(stranger)).canStart).toBe(true)
    expect((await landingFor(null)).offered).toBe(true)

    setSpacesMode('invite')
    expect((await landingFor(sam)).own).toBe('@sam')
    expect((await landingFor(a)).own).toBe('@andrew')
    expect((await landingFor(stranger)).canStart).toBe(false)
  })
})

// ── The feed's order and pages ──

describe('the feed', () => {
  let trip: number

  beforeAll(async () => {
    await emptyDb(db)
    setSpacesMode('invite')
    a = await testOwner(db)
    ;[a] = await db.update(users).set({ handle: 'andrew' }).where(eq(users.id, a.id)).returning()

    trip = (await createTrip(db, a, { title: 'Long one', startDate: '2025-01-01', visibility: 'public' })).id
    // Put in years after the fact, and yet to happen. Neither changes where things sit
    await db.update(trips).set({ createdAt: '2030-01-01T00:00:00.000Z' }).where(eq(trips.id, trip))
    await createTrip(db, a, { title: 'Not yet', startDate: '2999-01-01', visibility: 'public' })

    // Thirty entries on thirty days, written in the opposite order to the days they're about
    const written = await db.insert(journalEntries).values(Array.from({ length: 30 }, (_, index) => ({
      tripId: trip,
      date: `2025-01-${String(index + 2).padStart(2, '0')}`,
      title: `Entry ${index}`,
      body: 'Words.',
      addedBy: a.id,
      createdAt: `2026-01-01T00:${String(59 - index).padStart(2, '0')}:00.000Z`,
    }))).returning()

    // Three photos taken on one day and one the day after, one with no time of its own in an entry, and one with
    // nothing to go by but its trip
    await db.insert(photos).values([
      ...[
        '2025-02-01T10:00:00.000Z',
        '2025-02-01T10:30:00.000Z',
        '2025-02-01T23:00:00.000Z',
        '2025-02-02T09:00:00.000Z',
      ].map((takenAt, index) => ({
        tripId: trip,
        position: index + 1,
        width: 4,
        height: 3,
        addedBy: a.id,
        takenAt,
      })),
      {
        tripId: trip,
        entryId: written[4].id,
        position: 5,
        width: 4,
        height: 3,
        addedBy: a.id,
      },
      {
        tripId: trip,
        position: 6,
        width: 4,
        height: 3,
        addedBy: a.id,
      },
    ])
  })

  it('runs latest first by the day things happened, a page at a time, with nothing missed or shown twice', async () => {
    const seen: { key: string, at: string, kind: string }[] = []
    let url = 'https://where.example/'
    let pages = 0

    for (;;) {
      const landing = await landingFor(null, url)
      // A page is whole days, so it can run a little past FEED_PAGE and never far
      expect(landing.feed.items.length).toBeLessThanOrEqual(FEED_PAGE + 2)
      seen.push(...landing.feed.items)
      pages++
      if (!landing.feed.older)
        break

      url = `https://where.example/?before=${encodeURIComponent(landing.feed.older)}`
    }

    expect(pages).toBe(3)
    expect(new Set(seen.map(item => item.key)).size).toBe(seen.length)
    expect(seen.map(item => item.at)).toEqual([
      ...seen.map(item => item.at),
    ].sort().reverse())

    // Four batches of photos, thirty entries and the trip that has begun
    expect(seen.length).toBe(35)
    expect(seen.filter(item => item.kind === 'entry').length).toBe(30)
    expect(seen.filter(item => item.kind === 'trip').map(item => item.key)).toEqual([`trip-${trip}`])

    // The trip sits on the day it began, under the photos that only have that day to go by
    expect(seen.slice(-2).map(item => [item.kind, item.at])).toEqual([
      ['photos', '2025-01-01'],
      ['trip', '2025-01-01'],
    ])
  })

  it('makes one item of a trip\'s photos from one day, and dates a photo with no time of its own by its entry', async () => {
    const landing = await landingFor(null)
    const [later, day] = landing.feed.items.filter((item: { kind: string }) => item.kind === 'photos')
    expect([later.at, later.count]).toEqual(['2025-02-02', 1])
    expect([day.at, day.count]).toEqual(['2025-02-01', 3])
    expect(day.photos.length).toBeLessThanOrEqual(3)
    expect(landing.feed.items[0].kind).toBe('photos')

    // Entry 4 is about the sixth of January, and its photo goes there with it, above it
    const older = await landingFor(null, 'https://where.example/?before=2025-01-07')
    expect(older.feed.items.slice(0, 2).map((item: { kind: string, at: string }) => [item.kind, item.at])).toEqual([
      ['photos', '2025-01-06'],
      ['entry', '2025-01-06'],
    ])
  })

  it('reads a cursor that isn\'t a day as the first page', async () => {
    const landing = await landingFor(null, 'https://where.example/?before=nonsense')
    expect(landing.first).toBe(true)
    expect(landing.feed.items[0].kind).toBe('photos')
  })

  it('looks deliberate with nothing public in it', async () => {
    await db.update(trips).set({ visibility: 'private' })
    const landing = await landingFor(null)
    expect(landing.feed).toEqual({ items: [], older: null })
    expect(landing.map.trips).toEqual([])
    expect(landing.travellers.map((person: { space: string, trips: number }) => [person.space, person.trips])).toEqual([
      ['@andrew', 0],
    ])
    await db.update(trips).set({ visibility: 'public' })
  })
})

// ── The admin in two halves ──

describe('the admin', () => {
  const mySpace: [string, Run][] = [
    ['overview', overviewLoad as Run],
    ['trips', adminTripsLoad as Run],
    ['someday', somedayLoad as Run],
    ['homes', homesLoad as Run],
    ['guests', guestsLoad as Run],
    ['invites', invitesLoad as Run],
    ['requests', requestsLoad as Run],
    ['keys', keysLoad as Run],
    ['space', spaceSettingsLoad as Run],
  ]
  const theSite: [string, Run][] = [
    ['site', siteLoad as Run],
    ['settings', siteSettingsLoad as Run],
    ['travellers', travellersLoad as Run],
    ['outbox', outboxLoad as Run],
  ]

  beforeAll(async () => {
    await emptyDb(db)
    await world()
  })

  it('gives a traveller every page of their own space and none of the site\'s', async () => {
    for (const [name, load] of mySpace)
      expect([name, (await run(load, event(sam))).status]).toEqual([name, 200])
    for (const [name, load] of theSite)
      expect([name, (await run(load, event(sam))).status]).toEqual([name, 404])

    expect((await run(siteSettingsActions.handle as Run, event(sam, {
      form: { handle: 'sammy' },
    }))).status).toBe(404)
    expect((await fresh(sam)).handle).toBe('sam')

    const layout = await run(adminLayoutLoad as Run, event(sam, { route: '/admin/site' }))
    expect([layout.data.part, layout.data.settings, layout.data.site.travellers]).toEqual(['space', true, false])
  })

  it('lets a traveller rename their space from their own half', async () => {
    const renamed = await run(spaceSettingsActions.rename as Run, event(sam, {
      form: { handle: 'sammy' },
    }))
    expect(renamed.status).toBe(200)
    sam = await fresh(sam)
    expect(sam.handle).toBe('sammy')
    expect((await run(spaceSettingsLoad as Run, event(sam))).data.address).toBe('@sammy')

    await run(spaceSettingsActions.rename as Run, event(sam, {
      form: { handle: 'sam' },
    }))
    sam = await fresh(sam)
  })

  it('gives me both halves, the layout saying which one I\'m in', async () => {
    for (const [name, load] of [
      ...mySpace,
      ...theSite,
    ])
      expect([name, (await run(load, event(a))).status]).toEqual([name, 200])

    expect((await run(adminLayoutLoad as Run, event(a, { route: '/admin/site/travellers' }))).data.part).toBe('site')
    expect((await run(adminLayoutLoad as Run, event(a, { route: '/admin/trips' }))).data.part).toBe('space')

    const site = await run(siteLoad as Run, event(a))
    expect(site.data.spaces.map((space: { state: string, address: string | null }) => [space.state, space.address])).toEqual([
      ['site', null],
      ['active', '@sam'],
      ['active', '@tia'],
    ])
  })

  it('still lets a co-owner reach their one trip and nothing else', async () => {
    await setMember(db, sam, ids.samOpen, friendOfSam.id, 'coowner')

    expect((await run(adminTripLoad as Run, event(friendOfSam, {
      params: {
        id: String(ids.samOpen),
      },
    }))).status).toBe(200)
    expect((await run(adminLayoutLoad as Run, event(friendOfSam, { route: '/admin/trips/[id]' }))).data.desk).toBe(false)
    for (const [name, load] of [
      ...mySpace,
      ...theSite,
    ])
      expect([name, (await run(load, event(friendOfSam))).status]).toEqual([name, 404])
  })

  it('sends the old addresses of the travellers and the outbox on to their new ones', async () => {
    expect(await run(oldTravellers as Run, event(a))).toEqual({ status: 301, location: '/admin/site/travellers' })
    expect(await run(oldOutbox as Run, event(a))).toEqual({ status: 301, location: '/admin/site/outbox' })
  })

  it('is one admin with spaces off: no site half, the outbox as it was, and my space\'s own settings', async () => {
    setSpacesMode('off')

    expect((await run(outboxLoad as Run, event(a))).status).toBe(200)
    for (const load of [
      siteLoad,
      siteSettingsLoad,
      travellersLoad,
    ])
      expect((await run(load as Run, event(a))).status).toBe(404)

    // Who sees my home and my Someday list are mine to set whether or not there are other spaces
    const settings = await run(spaceSettingsLoad as Run, event(a))
    expect([settings.status, settings.data.site, settings.data.traveller]).toEqual([200, false, false])

    const layout = await run(adminLayoutLoad as Run, event(a, { route: '/admin/site/outbox' }))
    expect([layout.data.part, layout.data.settings, layout.data.site]).toEqual([
      'space',
      true,
      { outbox: true, viewAs: true, travellers: false },
    ])
  })
})
