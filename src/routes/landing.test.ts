import type { User } from '#lib/server/db/schema.ts'
import { and, eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDayTrip } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { journalEntries, photos, stops, trips, users } from '#lib/server/db/schema.ts'
import { emptyDb, testGuest, testOwner, testTraveller } from '#lib/server/db/testing.ts'
import { createHome } from '#lib/server/homes.ts'
import { coarsen, FEATURED_LEAST, FEATURED_MOST, FEED_PAGE, FEED_PRINTS, landingMap, pickFeatured, PLACE_CAP } from '#lib/server/landing.ts'
import { addLeg } from '#lib/server/legs.ts'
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

interface LandingMap {
  travellers: { id: number, ink: string, square: boolean, places: { lat: number, lng: number, count: number, trip: number, planned: boolean }[], trips: { id: number, title: string }[] }[]
  featured: { id: number, title: string, ownerId: number, stops: { lat: number, lng: number }[] }[]
  legs: { tripId: number, segment: string, from: { lat: number, lng: number }, to: { lat: number, lng: number } }[]
}

// Every trip that puts anything on the map, as dots or drawn in full
function mappedTitles(map: LandingMap) {
  return [
    ...map.travellers.flatMap(person => person.trips.map(trip => trip.title)),
    ...map.featured.map(trip => trip.title),
  ].sort()
}

// Every point on the map, the dots and the featured trips' stops alike
function mappedPoints(map: LandingMap) {
  return [
    ...map.travellers.flatMap(person => person.places),
    ...map.featured.flatMap(trip => trip.stops),
  ].map(({ lat, lng }) => `${lat},${lng}`)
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

    expect(mappedTitles(landing.map)).toEqual(['Andrew open', 'Sam open road', 'Tia open'])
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

// ── The map ──

describe('the map', () => {
  const DAY = '2026-06-15'
  const HOME = { name: 'Calgary', lat: 51.05, lng: -114.07 }

  let andrew: User
  let lee: User
  let ida: User
  let leesFriend: User
  let outsider: User
  const hidden: Record<string, number> = {}

  // A trip and its stops, each a place with coordinates or just a name for one not placed yet
  async function trip(owner: User, title: string, startDate: string, visibility: string, places: ([string, number, number] | string)[]) {
    const made = await createTrip(db, owner, { title, startDate, visibility })
    for (const place of places) {
      await addStop(db, owner, made.id, typeof place === 'string'
        ? { name: place }
        : {
            name: place[0],
            lat: place[1],
            lng: place[2],
          })
    }
    return made.id
  }

  const pick = async (viewer: User | null, on = DAY) => (await landingMap(db, viewer, on)).featured
  const days = (count: number) => Array.from({ length: count }, (_, index) => new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10))

  beforeAll(async () => {
    await emptyDb(db)
    setSpacesMode('invite')
    andrew = await testOwner(db)
    ;[andrew] = await db.update(users).set({ name: 'Andrew', handle: 'andrew' }).where(eq(users.id, andrew.id)).returning()
    lee = await testTraveller(db, 'lee@example.com', 'lee')
    ida = await testTraveller(db, 'ida@example.com', 'ida')
    leesFriend = await testGuest(db, lee.id, 'leesfriend@example.com')
    outsider = (await db.insert(users).values({ email: 'outsider@example.com' }).returning())[0]

    // Four public trips each, any of which may be drawn in full, every one somewhere of its own
    for (const [who, name, lat] of [
      [andrew, 'Andrew', 40],
      [lee, 'Lee', 50],
      [ida, 'Ida', 60],
    ] as const) {
      for (let index = 0; index < 4; index++) {
        await trip(who, `${name} ${index}`, `2025-0${index + 1}-01`, 'public', [
          [`${name} ${index} a`, lat + index, 10],
          [`${name} ${index} b`, lat + index, 11],
        ])
      }
    }

    hidden.guests = await trip(lee, 'Lee guests', '2025-05-01', 'guests', [
      ['Bergen', 60.39, 5.32],
      ['Voss', 60.63, 6.42],
    ])
    hidden.private = await trip(andrew, 'Andrew private', '2025-05-01', 'private', [
      ['Hideaway', 10.5, 10.5],
      ['Hideaway two', 11.5, 11.5],
    ])
    hidden.future = await trip(lee, 'Lee future', '2999-01-01', 'public', [
      ['Later', 1.5, 1.5],
      ['Later still', 2.5, 2.5],
    ])
    hidden.single = await trip(ida, 'Ida single', '2025-05-01', 'public', [
      ['Only', 30.5, 30.5],
      'Not placed yet',
    ])
  })

  it('shows a reader places only from trips they may see', async () => {
    const points = async (viewer: User | null) => mappedPoints(await landingMap(db, viewer, DAY))

    expect(await points(null)).not.toContain('60.39,5.32')
    expect(await points(outsider)).not.toContain('60.39,5.32')
    expect(await points(leesFriend)).toContain('60.39,5.32')

    expect(await points(null)).not.toContain('10.5,10.5')
    expect(await points(andrew)).toContain('10.5,10.5')

    expect(await points(null)).toContain('30.5,30.5')
  })

  it('rings the places on trips yet to begin, for whoever may see those trips', async () => {
    const away = await trip(andrew, 'Andrew private later', '2999-02-01', 'private', [
      ['Secret later', 4.5, 4.5],
    ])
    const rings = async (viewer: User | null) => (await landingMap(db, viewer, DAY)).travellers.flatMap(person => person.places
      .filter(place => place.planned)
      .map(place => `${place.lat},${place.lng}`))

    // Lee's public trip to come is a ring for everyone, my private one only for me
    expect(await rings(null)).toEqual(expect.arrayContaining(['1.5,1.5', '2.5,2.5']))
    expect(await rings(null)).not.toContain('4.5,4.5')
    expect(await rings(andrew)).toContain('4.5,4.5')

    // Nothing that has begun is a ring
    const map = await landingMap(db, null, DAY)
    const lees = map.travellers.find(person => person.id === lee.id)!
    for (const place of lees.places)
      expect(place.planned).toBe(lees.trips[place.trip].title === 'Lee future')

    await deleteTrip(db, andrew, away)
  })

  it('shows somewhere been and planned again as been, and leads a ring to its trip', async () => {
    const again = await trip(lee, 'Lee back again', '2999-03-01', 'public', [
      ['Lee 0 a again', 50, 10],
      ['Somewhere new', 3.5, 3.5],
    ])

    const map = await landingMap(db, null, DAY)
    const lees = map.travellers.find(person => person.id === lee.id)!
    const at = (lat: number, lng: number) => lees.places.filter(place => place.lat === lat && place.lng === lng)

    expect(at(50, 10).every(place => !place.planned)).toBe(true)
    expect(mappedPoints(map)).toContain('50,10')

    const ring = at(3.5, 3.5)
    expect(ring).toHaveLength(1)
    expect(ring[0].planned).toBe(true)
    expect(lees.trips[ring[0].trip]).toMatchObject({ id: again, title: 'Lee back again' })

    await deleteTrip(db, lee, again)
  })

  it('never draws a trip yet to begin in full, nor lets its places past the cap or into a merge with places been', async () => {
    // Two crowds over the same ground, one been to and one planned, each nudged off the other's grid
    const grid = (tripId: number, nudge: number) => Array.from({ length: 400 }, (_, index) => ({
      tripId,
      position: index + 1,
      name: `Place ${index}`,
      lat: Math.floor(index / 20) * 0.32 + nudge,
      lng: index % 20 * 0.32 + nudge,
    }))
    const been = await trip(lee, 'Lee crowd', '2025-06-01', 'public', [])
    const later = await trip(lee, 'Lee crowd later', '2999-06-01', 'public', [])
    await db.insert(stops).values(grid(been, 0))
    await db.insert(stops).values(grid(later, 0.05))

    const quiet = await Promise.all(days(30).map(async on => [
      on,
      (await pick(null, on)).some(shown => shown.id === been),
    ] as const))
    const on = quiet.find(([, drawn]) => !drawn)![0]
    const map = await landingMap(db, null, on)
    const lees = map.travellers.find(person => person.id === lee.id)!

    expect(map.featured.map(shown => shown.id)).not.toContain(later)
    expect(lees.places.length).toBeLessThanOrEqual(PLACE_CAP)
    expect(lees.places.some(place => place.planned)).toBe(true)
    expect(lees.places.some(place => !place.planned)).toBe(true)

    // A merged dot stands for one kind only: a ring always points at a trip to come
    for (const place of lees.places)
      expect(place.planned).toBe(lees.trips[place.trip].title.endsWith('later') || lees.trips[place.trip].title === 'Lee future')

    await deleteTrip(db, lee, been)
    await deleteTrip(db, lee, later)
  })

  it('leaves a closed space off the map', async () => {
    await db.update(users).set({ space: 'closed' }).where(eq(users.id, ida.id))

    for (const reader of [null, outsider, leesFriend]) {
      const map = await landingMap(db, reader, DAY)
      expect(map.travellers.map(person => person.id)).not.toContain(ida.id)
      expect(map.featured.map(shown => shown.ownerId)).not.toContain(ida.id)
      expect(mappedPoints(map).filter(point => point.startsWith('6') && point !== '60.39,5.32' && point !== '60.63,6.42')).toEqual([])
    }

    await db.update(users).set({ space: 'active' }).where(eq(users.id, ida.id))
  })

  it('gives each traveller a colour of their own, the same on every call', async () => {
    const inks = async (viewer: User | null, on: string) => Object.fromEntries((await landingMap(db, viewer, on)).travellers.map(person => [
      person.id,
      [person.ink, person.square],
    ]))

    const first = await inks(null, DAY)
    expect(Object.keys(first)).toHaveLength(3)
    expect(new Set(Object.values(first).map(([ink]) => ink)).size).toBe(3)
    expect(await inks(null, DAY)).toEqual(first)
    expect(await inks(leesFriend, '2026-07-01')).toEqual(first)
  })

  it('merges a traveller with too many places down to the cap, over the same ground', async () => {
    // A thousand places on a ten degree square
    const big = await trip(lee, 'Lee everywhere', '2025-06-01', 'public', [])
    await db.insert(stops).values(Array.from({ length: 1000 }, (_, index) => ({
      tripId: big,
      position: index + 1,
      name: `Place ${index}`,
      lat: Math.floor(index / 32) * 0.32,
      lng: index % 32 * 0.32,
    })))

    // A day it isn't drawn in full, so its places are dots
    const quiet = await Promise.all(days(30).map(async on => [
      on,
      (await pick(null, on)).some(shown => shown.id === big),
    ] as const))
    const on = quiet.find(([, drawn]) => !drawn)![0]
    const map = await landingMap(db, null, on)
    const leesPlaces = map.travellers.find(person => person.id === lee.id)!.places

    expect(leesPlaces.length).toBeLessThanOrEqual(PLACE_CAP)
    const lats = leesPlaces.map(place => place.lat)
    const lngs = leesPlaces.map(place => place.lng)
    expect(Math.min(...lats)).toBe(0)
    expect(Math.min(...lngs)).toBe(0)
    expect(Math.max(...lats)).toBeGreaterThan(9)
    expect(Math.max(...lngs)).toBeGreaterThan(9)

    await deleteTrip(db, lee, big)
  })

  it('draws three to five trips in full, the same all day and a different few on other days', async () => {
    const today = (await pick(null)).map(shown => shown.id)
    expect(today.length).toBeGreaterThanOrEqual(FEATURED_LEAST)
    expect(today.length).toBeLessThanOrEqual(FEATURED_MOST)
    expect((await pick(null)).map(shown => shown.id)).toEqual(today)

    // Anyone who can see the same trips gets the same few
    expect((await pick(outsider)).map(shown => shown.id)).toEqual(today)

    const picks = await Promise.all(days(14).map(async on => JSON.stringify((await pick(null, on)).map(shown => shown.id))))
    expect(new Set(picks).size).toBeGreaterThan(1)
  })

  it('never draws a trip the reader can\'t see, one yet to begin, or one with fewer than two places', async () => {
    for (const on of days(40)) {
      const ids = (await pick(null, on)).map(shown => shown.id)
      for (const id of Object.values(hidden))
        expect(ids).not.toContain(id)
    }

    // Lee's friend may see the guests trip, so it can come up for them, and still never the rest
    const friends = (await Promise.all(days(40).map(on => pick(leesFriend, on)))).flat().map(shown => shown.id)
    expect(friends).toContain(hidden.guests)
    for (const id of [hidden.private, hidden.future, hidden.single])
      expect(friends).not.toContain(id)
  })

  it('spreads the pick across travellers', async () => {
    for (const on of days(30)) {
      const owners = (await pick(null, on)).map(shown => shown.ownerId)
      expect(new Set(owners).size).toBe(3)
      for (const owner of new Set(owners))
        expect(owners.filter(id => id === owner).length).toBeLessThanOrEqual(2)
    }
  })

  it('draws only the legs between a featured trip\'s stops, never the way out from home or back or a day trip\'s steps', async () => {
    const mine = await db.select({ id: trips.id }).from(trips).where(and(eq(trips.ownerId, andrew.id), eq(trips.visibility, 'public')))
    for (const { id } of mine) {
      const [first, second] = await db.select().from(stops).where(eq(stops.tripId, id)).orderBy(stops.position)
      const leg = (segment: string, from: { name: string, lat: number | null, lng: number | null }, to: { name: string, lat: number | null, lng: number | null }, stopId?: number) => ({
        segment,
        stopId,
        fromName: from.name,
        fromLat: from.lat!,
        fromLng: from.lng!,
        toName: to.name,
        toLat: to.lat!,
        toLng: to.lng!,
      })
      await addLeg(db, andrew, id, leg('out', HOME, first))
      await addLeg(db, andrew, id, leg('arrive', first, second, second.id))
      await addLeg(db, andrew, id, leg('back', second, HOME))

      // The landing draws no day trips at all, and a day can set out from home
      const dayTrip = (await addDayTrip(db, andrew, first.id, { title: 'A day out' }))!
      await addLeg(db, andrew, id, {
        ...leg('day', HOME, first),
        dayTripId: dayTrip.id,
      })
    }

    const map = await landingMap(db, null, DAY)
    const featured = new Set(map.featured.map(shown => shown.id))
    expect(map.featured.some(shown => shown.ownerId === andrew.id)).toBe(true)
    expect(map.legs.length).toBeGreaterThan(0)
    for (const drawn of map.legs) {
      expect(drawn.segment).toBe('arrive')
      expect(featured.has(drawn.tripId)).toBe(true)
    }
    expect(JSON.stringify(map)).not.toContain(String(HOME.lng))
  })
})

describe('the map\'s helpers', () => {
  it('coarsens a crowd of places to the cap, each one near a place kept', () => {
    const points = Array.from({ length: 2000 }, (_, index) => ({ lat: 45 + Math.floor(index / 50) * 0.01, lng: 5 + index % 50 * 0.01 }))
    const { places, cell } = coarsen(points)

    expect(places.length).toBeLessThanOrEqual(PLACE_CAP)
    expect(places.reduce((sum, place) => sum + place.count, 0)).toBe(2000)
    for (const point of points)
      expect(places.some(({ place }) => Math.abs(place.lat - point.lat) < cell && Math.abs(place.lng - point.lng) < cell)).toBe(true)

    // A planned place on the same spot as one been to stays a place of its own
    expect(coarsen([
      { lat: 1, lng: 1 },
      { lat: 1, lng: 1, planned: true },
    ]).places).toHaveLength(2)

    // A place gone back to counts once, and is kept as it was
    const again = coarsen([
      { lat: 1, lng: 1 },
      { lat: 1, lng: 1 },
      { lat: 2, lng: 2 },
    ])
    expect(again.places.map(({ place, count }) => [place.lat, count])).toEqual([
      [1, 1],
      [2, 1],
    ])
  })

  it('picks from one traveller alone when there is no one else, and everything when there are fewer than three', () => {
    const lone = Array.from({ length: 10 }, (_, index) => ({ id: index + 1, ownerId: 1 }))
    const picked = pickFeatured(lone, '2026-03-03')
    expect(picked.length).toBeGreaterThanOrEqual(FEATURED_LEAST)
    expect(picked.length).toBeLessThanOrEqual(FEATURED_MOST)

    expect(pickFeatured(lone.slice(0, 2), '2026-03-03').map(shown => shown.id).sort()).toEqual([1, 2])
    expect(pickFeatured([], '2026-03-03')).toEqual([])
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
    expect(day.photos.length).toBeLessThanOrEqual(FEED_PRINTS)
    expect(landing.feed.items[0].kind).toBe('photos')

    // Entry 4 is about the sixth of January, and its photo goes there with it, above it
    const older = await landingFor(null, 'https://where.example/?before=2025-01-07')
    expect(older.feed.items.slice(0, 2).map((item: { kind: string, at: string }) => [item.kind, item.at])).toEqual([
      ['photos', '2025-01-06'],
      ['entry', '2025-01-06'],
    ])
  })

  it('sends a few prints of a big batch and counts the rest', async () => {
    const big = await db.insert(photos).values(Array.from({ length: FEED_PRINTS + 3 }, (_, index) => ({
      tripId: trip,
      position: 100 + index,
      width: 4,
      height: 3,
      addedBy: a.id,
      takenAt: '2025-03-01T10:00:00.000Z',
    }))).returning()

    const [first] = (await landingFor(null)).feed.items
    expect([first.kind, first.count, first.photos.length]).toEqual(['photos', FEED_PRINTS + 3, FEED_PRINTS])

    for (const photo of big)
      await db.delete(photos).where(eq(photos.id, photo.id))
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
    expect(landing.map).toEqual({ travellers: [], featured: [], legs: [] })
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
