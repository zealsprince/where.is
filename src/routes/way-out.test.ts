import type { User } from '#lib/server/db/schema.ts'
import type { Viewer } from '#lib/server/policy.ts'
import { eq } from 'drizzle-orm'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { ensureOwner } from '#lib/server/auth/owner.ts'
import { addDayTrip } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { dayTrips, legs, stops, users } from '#lib/server/db/schema.ts'
import { testGuest } from '#lib/server/db/testing.ts'
import { createHome } from '#lib/server/homes.ts'
import { addLeg, replaceStretch } from '#lib/server/legs.ts'
import { setMember } from '#lib/server/members.ts'
import { addStop, createTrip } from '#lib/server/trips.ts'
import { load as spaceLoad } from './[[space=space]]/+page.server.ts'
import { load as tripLoad } from './[[space=space]]/trips/[slug]/+page.server.ts'
import { actions as adminTripActions, load as adminTripLoad } from './admin/trips/[id]/+page.server.ts'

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

// The pages a trip's way out and back reach, as each comes out for someone who may not see my home. I live on Bowness
// Road and drive ten kilometres to Calgary's airport, so the drive and the flight from there both give home away

const HOME = { name: 'Bowness Road', lat: 51.0503, lng: -114.0719 }
const YYC = { name: 'Calgary Airport', lat: 51.1315, lng: -114.0106 }
const FRA = { name: 'Frankfurt', lat: 50.03, lng: 8.57 }
const MUC = { name: 'Munich', lat: 48.35, lng: 11.79 }
const LIS = { name: 'Lisbon', lat: 38.72, lng: -9.14 }
const OPO = { name: 'Porto', lat: 41.15, lng: -8.61 }

type Place = typeof HOME

// Everything about the hidden legs and the home that could turn up in page data, as it would be written into JSON
const GIVEAWAYS = [
  'Bowness',
  'Calgary',
  'AC 846',
  '2025-04-30',
  '-114',
  '51.05',
  '51.13',
  '51.09',
]

let owner: User
let editor: User
let coowner: User
let stranger: User
let tripId: number
let slug: string
let hiddenIds: number[]

function event(user: Viewer, params: Record<string, string> = {}, values?: Record<string, string | number>) {
  const form = new FormData()
  for (const [name, value] of Object.entries(values ?? {}))
    form.set(name, String(value))

  return {
    request: values
      ? new Request('https://where.example/form', { method: 'POST', body: form })
      : new Request('https://where.example/'),
    params,
    route: { id: null },
    url: new URL('https://where.example/'),
    cookies: {
      get: () => undefined,
      set: () => {},
      delete: () => {},
    },
    getClientAddress: () => '127.0.0.1',
    locals: { user, locale: 'en' },
  } as never
}

type Run = (event: never) => unknown

const tripPage = async (user: Viewer) => await (tripLoad as Run)(event(user, { slug })) as any
const spacePage = async (user: Viewer) => await (spaceLoad as Run)(event(user)) as any
async function adminPage(user: Viewer) {
  return await (adminTripLoad as Run)(event(user, {
    id: String(tripId),
  })) as any
}

async function post(user: Viewer, action: Run, values: Record<string, string | number>) {
  try {
    const result = await action(event(user, {
      id: String(tripId),
    }, values)) as { status?: number } | undefined
    return result && typeof result.status === 'number' && result.status >= 400
      ? result.status
      : 'ok'
  }
  catch (thrown) {
    return (thrown as { status: number }).status
  }
}

function giveaways(data: unknown) {
  const text = JSON.stringify(data)
  return GIVEAWAYS.filter(clue => text.includes(clue))
}

function drawn(data: { legs: { segment: string, from: { lat: number }, to: { lat: number } }[] }) {
  return data.legs.filter(leg => leg.segment !== 'arrive').map(leg => [leg.segment, leg.from.lat, leg.to.lat])
}

async function setting(homes: string | null) {
  await db.update(users).set({ homesVisibility: homes as never }).where(eq(users.id, owner.id))
}

beforeAll(async () => {
  owner = await ensureOwner(db, 'owner@example.com')
  editor = await testGuest(db, owner.id, 'editor@example.com')
  coowner = await testGuest(db, owner.id, 'coowner@example.com')
  ;[stranger] = await db.insert(users).values({ email: 'stranger@example.com' }).returning()
  await createHome(db, owner, {
    name: HOME.name,
    country: 'Canada',
    lat: HOME.lat,
    lng: HOME.lng,
    since: '2020-01-01',
  })

  const trip = await createTrip(db, owner, {
    title: 'Portugal',
    startDate: '2025-05-01',
    endDate: '2025-05-10',
    visibility: 'public',
  })
  tripId = trip.id
  slug = trip.slug
  await addStop(db, owner, tripId, {
    name: LIS.name,
    lat: LIS.lat,
    lng: LIS.lng,
    arriveOn: '2025-05-01',
  })
  await addStop(db, owner, tripId, {
    name: OPO.name,
    lat: OPO.lat,
    lng: OPO.lng,
    arriveOn: '2025-05-05',
  })
  await setMember(db, owner, tripId, editor.id, 'editor')
  await setMember(db, owner, tripId, coowner.id, 'coowner')

  const add = async (segment: 'out' | 'back', from: Place, to: Place, more: { mode?: string, label?: string, date?: string } = {}) =>
    (await addLeg(db, owner, tripId, {
      segment,
      fromName: from.name,
      fromLat: from.lat,
      fromLng: from.lng,
      toName: to.name,
      toLat: to.lat,
      toLng: to.lng,
      mode: 'flight',
      ...more,
    }))!.id

  const drive = await add('out', HOME, YYC, { mode: 'road', date: '2025-04-30' })
  const takeOff = await add('out', YYC, FRA, { label: 'AC 846', date: '2025-04-30' })
  await add('out', FRA, LIS, { date: '2025-05-01' })
  await add('back', OPO, MUC, { date: '2025-05-10' })
  const landing = await add('back', MUC, YYC, { label: 'AC 847', date: '2025-05-10' })
  const driveHome = await add('back', YYC, HOME, { mode: 'road', date: '2025-05-10' })
  hiddenIds = [drive, takeOff, landing, driveHome]

  // The drive home along the roads, every point of it within a few kilometres of the house
  await db.update(legs).set({
    path: [
      [-114.0106, 51.1315],
      [-114.04, 51.09],
      [-114.0719, 51.0503],
    ],
  }).where(eq(legs.id, driveHome))
})

afterEach(async () => {
  await setting(null)
})

describe('the way out and back for a reader who may not see my home', () => {
  it('starts at the layover and ends at the next one, with nothing of home anywhere in the page', async () => {
    for (const reader of [null, stranger]) {
      const page = await tripPage(reader)
      expect(drawn(page)).toEqual([
        ['back', 41.15, 48.35],
        ['out', 50.03, 38.72],
      ])
      expect(page.home).toBeNull()
      expect(page.homeEnds).toBeNull()
      expect(page.legRows).toEqual([])
      expect(giveaways(page)).toEqual([])
    }
  })

  it('draws the same on the space\'s own map', async () => {
    const page = await spacePage(null)
    expect(drawn(page)).toEqual([
      ['back', 41.15, 48.35],
      ['out', 50.03, 38.72],
    ])
    expect(giveaways(page)).toEqual([])
  })

  it('gives an editor and a co-owner the same, in the rows they edit and the home ends too', async () => {
    await setting('private')

    for (const who of [editor, coowner]) {
      const page = await tripPage(who)
      expect(page.contributes).toBe(true)
      expect(page.homeEnds).toBeNull()
      expect(page.home).toBeNull()
      expect(page.legRows.filter((leg: { segment: string }) => leg.segment !== 'arrive').map((leg: { fromName: string, toName: string }) => `${leg.fromName} > ${leg.toName}`)).toEqual([
        'Porto > Munich',
        'Frankfurt > Lisbon',
      ])
      expect(giveaways(page)).toEqual([])
    }

    const admin = await adminPage(coowner)
    expect(admin.home).toEqual({ from: null, to: null })
    expect(admin.legs.some((leg: { id: number }) => hiddenIds.includes(leg.id))).toBe(false)
    expect(admin.legs).toHaveLength(2)
    expect(giveaways(admin)).toEqual([])
  })

  it('turns a co-owner away from a hidden leg on the admin page the way it would one on another trip', async () => {
    await setting('private')
    const [before] = await db.select().from(legs).where(eq(legs.id, hiddenIds[1]))

    expect(await post(coowner, adminTripActions.updateLeg as Run, {
      id: hiddenIds[1],
      segment: 'out',
      fromName: 'Frankfurt',
      fromLat: FRA.lat,
      fromLng: FRA.lng,
      toName: 'Lisbon',
      toLat: LIS.lat,
      toLng: LIS.lng,
    })).toBe(404)
    expect(await post(coowner, adminTripActions.moveLeg as Run, { id: hiddenIds[1], direction: 'down' })).toBe(404)
    expect(await post(coowner, adminTripActions.deleteLeg as Run, { id: hiddenIds[1] })).toBe(404)
    expect((await db.select().from(legs).where(eq(legs.id, hiddenIds[1])))[0]).toEqual(before)
  })

  it('is everything, as before, for whoever may see my home', async () => {
    await setting('private')
    const mine = await tripPage(owner)
    expect(drawn(mine)).toHaveLength(6)
    expect(giveaways(mine)).toEqual(expect.arrayContaining(['Bowness', 'Calgary', 'AC 846']))

    await setting('public')
    for (const reader of [null, editor, coowner]) {
      const page = await tripPage(reader)
      expect(drawn(page)).toHaveLength(6)
      expect(page.home).toMatchObject({
        from: { lat: 51.05 },
      })
    }

    expect((await tripPage(editor)).homeEnds).toMatchObject({
      from: { name: 'Bowness Road' },
    })
    expect((await adminPage(coowner)).home).toEqual({
      from: { name: 'Bowness Road', country: 'Canada' },
      to: { name: 'Bowness Road', country: 'Canada' },
    })
  })
})

// A day out that I laid out from my own front door, the way I would for a trip close to home. The step from the house
// gives it away like the drive to the airport does, and the step from Lisbon to Sintra doesn't
describe('a day trip\'s steps for a reader who may not see my home', () => {
  const SINTRA = { name: 'Sintra', lat: 38.8, lng: -9.39 }
  const step = (from: Place, to: Place, mode: string) => ({
    fromName: from.name,
    fromLat: from.lat,
    fromLng: from.lng,
    toName: to.name,
    toLat: to.lat,
    toLng: to.lng,
    mode,
  })
  const days = (data: { legs: { segment: string, from: { lat: number }, to: { lat: number } }[] }) =>
    drawn(data).filter(([segment]) => segment === 'day')

  it('draws only the steps away from home, on the trip page and the space\'s map, and all of them for me', async () => {
    const [lisbon] = await db.select({ id: stops.id }).from(stops).where(eq(stops.tripId, tripId)).orderBy(stops.position)
    const dayTrip = (await addDayTrip(db, owner, lisbon.id, { title: 'Sintra', mode: 'train' }))!
    try {
      await replaceStretch(db, owner, tripId, 'day', dayTrip.id, [
        step(HOME, YYC, 'road'),
        step(LIS, SINTRA, 'train'),
      ])

      // An editor is my guest, who sees my home while it's unset, so only once it's mine alone
      for (const reader of [null, stranger, editor]) {
        await setting(reader === editor
          ? 'private'
          : null)
        const page = await tripPage(reader)
        expect(days(page)).toEqual([
          ['day', 38.72, 38.8],
        ])
        expect(giveaways(page)).toEqual([])
      }

      const space = await spacePage(null)
      expect(days(space)).toEqual([
        ['day', 38.72, 38.8],
      ])
      expect(giveaways(space)).toEqual([])

      expect(days(await tripPage(owner))).toEqual([
        ['day', HOME.lat, YYC.lat],
        ['day', 38.72, 38.8],
      ])
    }
    finally {
      await db.delete(dayTrips).where(eq(dayTrips.id, dayTrip.id))
    }
  })
})
