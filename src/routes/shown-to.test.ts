import type { User } from '#lib/server/db/schema.ts'
import { eq } from 'drizzle-orm'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { ensureOwner } from '#lib/server/auth/owner.ts'
import { db } from '#lib/server/db/index.ts'
import { destinations, homes, users } from '#lib/server/db/schema.ts'
import { testGuest, testTraveller } from '#lib/server/db/testing.ts'
import { createDestination } from '#lib/server/destinations.ts'
import { createHome } from '#lib/server/homes.ts'
import { addLeg } from '#lib/server/legs.ts'
import { destinationRecipientsFor } from '#lib/server/notifications.ts'
import { setSpacesMode } from '#lib/server/policy.ts'
import { followDestination } from '#lib/server/subscriptions.ts'
import { addStop, createTrip } from '#lib/server/trips.ts'
import { actions as homeActions, load as homeLoad } from './[[space=space]]/+page.server.ts'
import { load as tripLoad } from './[[space=space]]/trips/[slug]/+page.server.ts'
import { load as somedayAdminLoad } from './admin/someday/+page.server.ts'
import { actions as spaceSettingsActions, load as spaceSettingsLoad } from './admin/space/+page.server.ts'
import { load as meLoad } from './me/+page.server.ts'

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

// Who sees my home and my Someday list, set on /admin/space, as each page a reader can reach comes out of it

let owner: User
let guest: User
let stranger: User
let traveller: User
let theirGuest: User
let tripId: number
let placeId: number
let tripSlug: string

function event(user: User | null, { params = {}, form }: { params?: Record<string, string>, form?: Record<string, string | number> } = {}) {
  const url = 'https://where.example/'
  const body = new FormData()
  for (const [name, value] of Object.entries(form ?? {}))
    body.set(name, String(value))

  return {
    request: form
      ? new Request(url, { method: 'POST', body })
      : new Request(url),
    params,
    route: { id: null },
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

async function run(fn: Run, ev: never): Promise<{ status: number, data?: any }> {
  try {
    const data = await fn(ev) as { status?: number, data?: unknown } | undefined
    if (data && typeof data.status === 'number' && data.status >= 400)
      return { status: data.status, data: data.data }
    return { status: 200, data }
  }
  catch (thrown) {
    return { status: (thrown as { status: number }).status }
  }
}

const space = (user: User | null) => run(homeLoad as Run, event(user))
function trip(user: User | null) {
  return run(tripLoad as Run, event(user, {
    params: { slug: tripSlug },
  }))
}
function segments(legs: { segment: string }[]) {
  return [
    ...new Set(legs.map(leg => leg.segment)),
  ].sort()
}

async function set(user: User, values: { homesVisibility?: string | null, somedayVisibility?: string | null }) {
  await db.update(users).set(values as never).where(eq(users.id, user.id))
}

beforeAll(async () => {
  owner = await ensureOwner(db, 'owner@example.com')
  guest = await testGuest(db, owner.id, 'guest@example.com')
  ;[stranger] = await db.insert(users).values({ email: 'stranger@example.com' }).returning()
  traveller = await testTraveller(db, 'traveller@example.com', 'traveller')
  theirGuest = await testGuest(db, traveller.id, 'their-guest@example.com')

  await createHome(db, owner, {
    name: 'Calgary',
    country: 'Canada',
    lat: 51.05,
    lng: -114.07,
    since: '2020-01-01',
  })

  // A trip that's over, so the way home is drawn too, with a way out and back and a leg between its two stops
  const made = await createTrip(db, owner, {
    title: 'Portugal',
    startDate: '2025-05-01',
    endDate: '2025-05-10',
    visibility: 'public',
  })
  tripId = made.id
  tripSlug = made.slug
  await addStop(db, owner, tripId, {
    name: 'Lisbon',
    lat: 38.72,
    lng: -9.14,
    arriveOn: '2025-05-01',
  })
  const porto = (await addStop(db, owner, tripId, {
    name: 'Porto',
    lat: 41.15,
    lng: -8.61,
    arriveOn: '2025-05-05',
  }))!
  const leg = (from: string, to: string) => ({
    fromName: from,
    fromLat: 51.05,
    fromLng: -114.07,
    toName: to,
    toLat: 38.72,
    toLng: -9.14,
    mode: 'flight',
  })
  await addLeg(db, owner, tripId, {
    ...leg('Calgary', 'Lisbon'),
    segment: 'out',
  })
  await addLeg(db, owner, tripId, {
    ...leg('Porto', 'Calgary'),
    segment: 'back',
  })
  await addLeg(db, owner, tripId, {
    segment: 'arrive',
    stopId: porto.id,
    fromName: 'Lisbon',
    fromLat: 38.72,
    fromLng: -9.14,
    toName: 'Porto',
    toLat: 41.15,
    toLng: -8.61,
    mode: 'train',
  })

  placeId = (await createDestination(db, owner, { name: 'Tromso', note: 'For the lights', visibility: 'public' })).id
  await createDestination(db, owner, { name: 'Kept to myself', visibility: 'private' })
})

afterEach(async () => {
  setSpacesMode('off')
  await set(owner, { homesVisibility: null, somedayVisibility: null })
})

describe('who sees my home', () => {
  it('goes to my guests and not the open web while it\'s unset, the way it always has', async () => {
    const out = await space(null)
    expect(out.data.home).toBeNull()
    expect(out.data.whereabouts).toBeNull()
    expect(out.data.trips[0].homes).toEqual({ from: null, to: null })
    expect(segments(out.data.legs)).toEqual(['arrive'])

    const in_ = await space(guest)
    expect(in_.data.home).toEqual({ name: 'Calgary', country: 'Canada' })
    expect(in_.data.whereabouts).toMatchObject({
      state: 'home',
      home: { name: 'Calgary', lat: 51.05 },
    })
    expect(segments(in_.data.legs)).toEqual(['arrive', 'back', 'out'])
  })

  it('puts the gold pin and the at home line in front of a signed-out reader once it\'s for everyone', async () => {
    await set(owner, { homesVisibility: 'public' })

    const out = await space(null)
    expect(out.data.home).toEqual({ name: 'Calgary', country: 'Canada' })
    expect(out.data.whereabouts).toMatchObject({
      state: 'home',
      home: { name: 'Calgary', lat: 51.05, lng: -114.07 },
    })
    expect(out.data.trips[0].homes).toEqual({
      from: { lat: 51.05, lng: -114.07 },
      to: { lat: 51.05, lng: -114.07 },
    })
    expect(segments(out.data.legs)).toEqual(['arrive', 'back', 'out'])
    expect(out.data.letter.pin).toBe(true)

    const page = await trip(null)
    expect(page.data.home).toMatchObject({
      from: { lat: 51.05 },
      to: { lat: 51.05 },
    })
    expect(segments(page.data.legs)).toEqual(['arrive', 'back', 'out'])
  })

  it('keeps it from my guests once it\'s only mine, and still shows it to me', async () => {
    await set(owner, { homesVisibility: 'private' })

    const in_ = await space(guest)
    expect(in_.data.home).toBeNull()
    expect(in_.data.whereabouts?.state).not.toBe('home')
    expect(in_.data.letter.pin).toBe(false)
    expect(segments(in_.data.legs)).toEqual(['arrive'])
    expect(segments((await trip(guest)).data.legs)).toEqual(['arrive'])

    expect((await space(owner)).data.home).toEqual({ name: 'Calgary', country: 'Canada' })
  })

  // With home hidden or unset a trip starts at its first stop and ends at its last: no out or back leg, no home end,
  // and the leg between the two stops still there
  it('starts a trip at its first stop for a reader who may not know my home', async () => {
    for (const reader of [null, stranger]) {
      const page = await trip(reader)
      expect(page.data.home).toBeNull()
      expect(page.data.homeEnds).toBeNull()
      expect(page.data.legRows).toEqual([])
      expect(page.data.legs.map((leg: { segment: string, from: { lat: number }, to: { lat: number } }) => [leg.segment, leg.from.lat, leg.to.lat])).toEqual([
        ['arrive', 38.72, 41.15],
      ])
    }
  })

  it('draws nothing toward home with no home on file, whoever may know it', async () => {
    const moved = (await db.select().from(homes).where(eq(homes.ownerId, owner.id)))[0]
    await db.delete(homes).where(eq(homes.id, moved.id))
    await set(owner, { homesVisibility: 'public' })

    const out = await space(null)
    expect(out.data.home).toBeNull()
    expect(out.data.trips[0].homes).toEqual({ from: null, to: null })
    expect(out.data.letter.pin).toBe(false)

    await db.insert(homes).values(moved)
  })
})

describe('who sees my Someday list', () => {
  it('shows every place that says public to everyone while it\'s unset, and never a private one', async () => {
    expect((await space(null)).data.someday.map((place: { name: string }) => place.name)).toEqual(['Tromso'])
    expect((await space(owner)).data.someday.map((place: { name: string }) => place.name)).toEqual(['Kept to myself', 'Tromso'])
  })

  it('holds a public place back to my guests, notes and pins and all, once the list is for guests', async () => {
    await set(owner, { somedayVisibility: 'guests' })

    for (const reader of [null, stranger, theirGuest]) {
      const out = await space(reader)
      expect(out.data.someday).toEqual([])
      expect(out.data.somedayPins).toEqual([])
      expect(out.data.letter.someday).toBe(false)
    }

    const in_ = await space(guest)
    expect(in_.data.someday).toMatchObject([
      { name: 'Tromso', note: 'For the lights' },
    ])
    expect(in_.data.letter.someday).toBe(true)
  })

  it('keeps a private place private under a list for everyone', async () => {
    await set(owner, { somedayVisibility: 'public' })
    expect((await space(guest)).data.someday.map((place: { name: string }) => place.name)).toEqual(['Tromso'])
  })

  it('stops a follow from showing or sending anything once the place is held back from its follower', async () => {
    await followDestination(db, stranger.id, placeId)
    const followed = async () => (await run(meLoad as Run, event(stranger))).data.someday.map((place: { name: string }) => place.name)
    expect(await followed()).toEqual(['Tromso'])
    expect((await destinationRecipientsFor(db, placeId, tripId)).map(user => user.id)).toEqual([stranger.id])

    await set(owner, { somedayVisibility: 'guests' })
    expect(await followed()).toEqual([])
    expect(await destinationRecipientsFor(db, placeId, tripId)).toEqual([])
    expect((await run(homeActions.follow as Run, event(stranger, {
      form: { destinationId: placeId },
    }))).status).toBe(404)

    // The follow itself stays, so widening the list again brings it back
    await set(owner, { somedayVisibility: null })
    expect(await followed()).toEqual(['Tromso'])
  })

  it('tells me on my own list which places the setting holds back', async () => {
    await set(owner, { somedayVisibility: 'guests' })
    expect((await run(somedayAdminLoad as Run, event(owner))).data.ceiling).toBe('guests')
  })
})

describe('setting them', () => {
  it('saves my own on /admin/space, with spaces off too, and turns away a value that isn\'t one', async () => {
    const before = await run(spaceSettingsLoad as Run, event(owner))
    expect(before.data.shownTo).toEqual({ homes: 'guests', someday: 'public' })

    const saved = await run(spaceSettingsActions.shownTo as Run, event(owner, {
      form: { homes: 'public', someday: 'guests' },
    }))
    expect(saved.status).toBe(200)
    expect((await run(spaceSettingsLoad as Run, event(owner))).data.shownTo).toEqual({ homes: 'public', someday: 'guests' })

    expect((await run(spaceSettingsActions.shownTo as Run, event(owner, {
      form: { homes: 'friends', someday: 'guests' },
    }))).status).toBe(400)
    expect((await run(spaceSettingsActions.shownTo as Run, event(guest, {
      form: { homes: 'public', someday: 'public' },
    }))).status).toBe(404)
  })

  it('lets a traveller set their own without touching anyone else\'s', async () => {
    setSpacesMode('invite')
    await createDestination(db, traveller, { name: 'Theirs', visibility: 'public' })

    const saved = await run(spaceSettingsActions.shownTo as Run, event(traveller, {
      form: { homes: 'private', someday: 'private' },
    }))
    expect(saved.status).toBe(200)

    const [mine] = await db.select({ homes: users.homesVisibility, someday: users.somedayVisibility }).from(users).where(eq(users.id, owner.id))
    expect(mine).toEqual({ homes: null, someday: null })
    expect((await space(null)).data.someday.map((place: { name: string }) => place.name)).toEqual(['Tromso'])

    const theirs = await run(homeLoad as Run, event(null, {
      params: { space: '@traveller' },
    }))
    expect(theirs.data.someday).toEqual([])
    expect((await db.select().from(destinations).where(eq(destinations.ownerId, traveller.id)))).toHaveLength(1)
  })
})
