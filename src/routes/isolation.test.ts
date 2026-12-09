import type { User } from '#lib/server/db/schema.ts'
import { asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApiKey } from '#lib/server/auth/apikeys.ts'
import { createInvite } from '#lib/server/auth/invites.ts'
import { upsertAccessRequest } from '#lib/server/auth/requests.ts'
import { addDayTrip, addDayTripPin } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { accessRequests, apiKeys, dayTripPins, dayTrips, destinations, guests, homes, invites, journalEntries, legs, photos, stops, subscriptions, suggestions, trips, users } from '#lib/server/db/schema.ts'
import { emptyDb, MATCHUPS, spaceParams, testGuest, testSides } from '#lib/server/db/testing.ts'
import { createDestination } from '#lib/server/destinations.ts'
import { createHome } from '#lib/server/homes.ts'
import { addLeg } from '#lib/server/legs.ts'
import { setSpacesMode } from '#lib/server/policy.ts'
import { suggest } from '#lib/server/suggestions.ts'
import { addJournalEntry, addStop, createTrip } from '#lib/server/trips.ts'
import { actions as tripActions, load as tripLoad } from './[[space=space]]/trips/[slug]/+page.server.ts'
import { actions as guestActions } from './admin/guests/+page.server.ts'
import { actions as homeActions } from './admin/homes/+page.server.ts'
import { actions as inviteActions } from './admin/invites/+page.server.ts'
import { actions as keyActions } from './admin/keys/+page.server.ts'
import { actions as requestActions } from './admin/requests/+page.server.ts'
import { actions as somedayActions } from './admin/someday/+page.server.ts'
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

// A signed in to the admin and the trip pages, against B, for every pairing of the site's owner, a second owner made
// by hand and a traveller that MATCHUPS lists. Each form is posted the way a browser would, naming one of B's records,
// and has to come back the way a missing one does. A trip page is asked for in the space its trip lives in

let a: User
let b: User
let guestOfB: User
let mine: Awaited<ReturnType<typeof world>>
let theirs: Awaited<ReturnType<typeof world>>

async function world(owner: User, name: string) {
  const shown = await createTrip(db, owner, { title: `${name} open`, startDate: '2026-04-01', visibility: 'public' })
  const kept = await createTrip(db, owner, { title: `${name} guests`, startDate: '2026-05-01', visibility: 'guests' })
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
  const written = (await addJournalEntry(db, owner, kept.id, { date: '2026-05-02', body: `${name} wrote this` }))!
  const day = (await addDayTrip(db, owner, first.id, { title: 'Sintra' }))!
  const dropped = (await addDayTripPin(db, owner, day.id, { name: 'Pena', lat: 38.79, lng: -9.39 }))!
  const place = await createDestination(db, owner, { name: `${name} Svalbard`, visibility: 'guests' })
  const home = await createHome(db, owner, {
    name: `${name} home`,
    lat: 51.05,
    lng: -114.07,
    since: '2024-01-01',
  })
  const key = await createApiKey(db, owner.id, `${name} laptop`)
  await createInvite(db, owner.id, `${name} invite`)
  const [invite] = await db.select().from(invites).where(eq(invites.createdBy, owner.id))
  await upsertAccessRequest(db, owner.id, `knock-${name}@example.com`, 'let me in')
  const [request] = await db.select().from(accessRequests).where(eq(accessRequests.ownerId, owner.id))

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
    home,
    key: key.row,
    invite,
    request,
    shot,
  }
}

type Action = (event: never) => unknown

// What a form post came to: ok when it went through, otherwise the status it was turned away with
async function post(action: Action, params: Record<string, string>, values: Record<string, string | number>) {
  const form = new FormData()
  for (const [name, value] of Object.entries(values))
    form.set(name, String(value))

  const event = {
    request: new Request('https://where.example/form', { method: 'POST', body: form }),
    params,
    url: new URL('https://where.example/form'),
    cookies: {
      get: () => undefined,
      set: () => {},
      delete: () => {},
    },
    locals: { user: a, locale: 'en' },
  }

  try {
    const result = await action(event as never) as { status?: number } | undefined
    return result && typeof result.status === 'number' && result.status >= 400
      ? result.status
      : 'ok'
  }
  catch (thrown) {
    return (thrown as { status: number }).status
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
    homes,
    accessRequests,
    suggestions,
    invites,
    apiKeys,
    guests,
    users,
    subscriptions,
  }
  const rows: Record<string, unknown[]> = {}
  for (const [name, table] of Object.entries(tables))
    rows[name] = await db.select().from(table).orderBy(asc(table.id))
  return rows
}

const up = { direction: 'up' }
const ends = {
  fromName: 'X',
  fromLat: 1,
  fromLng: 1,
  toName: 'Y',
  toLat: 2,
  toLng: 2,
}
const NOWHERE = 999999

// The ids a form can name. B's real ones, or ones nobody has, to see what a missing record gets
interface Ids {
  first: number
  second: number
  route: number
  written: number
  day: number
  dropped: number
  shot: number
}

function theirIds(): Ids {
  return {
    first: theirs.first.id,
    second: theirs.second.id,
    route: theirs.route.id,
    written: theirs.written.id,
    day: theirs.day.id,
    dropped: theirs.dropped.id,
    shot: theirs.shot.id,
  }
}

const nobody: Ids = {
  first: NOWHERE,
  second: NOWHERE,
  route: NOWHERE,
  written: NOWHERE,
  day: NOWHERE,
  dropped: NOWHERE,
  shot: NOWHERE,
}

async function opens(load: Action, event: Record<string, unknown>) {
  try {
    await load({
      ...event,
      locals: { user: a, locale: 'en' },
      url: new URL('https://where.example'),
    } as never)
    return 'ok'
  }
  catch (thrown) {
    return (thrown as { status: number }).status
  }
}

function adminTripForms(t: Ids): [keyof typeof adminTripActions, Record<string, string | number>][] {
  return [
    [
      'addLeg',
      { segment: 'arrive', stopId: t.first, ...ends },
    ],
    [
      'updateLeg',
      { id: t.route, segment: 'out', ...ends },
    ],
    [
      'moveLeg',
      { id: t.route, ...up },
    ],
    [
      'deleteLeg',
      { id: t.route },
    ],
    [
      'updatePhoto',
      { id: t.shot, caption: 'Mine now' },
    ],
    [
      'movePhoto',
      { id: t.shot, ...up },
    ],
    [
      'deletePhoto',
      { id: t.shot },
    ],
    [
      'addDayTrip',
      { stopId: t.first, title: 'Planted' },
    ],
    [
      'updateDayTrip',
      { id: t.day, title: 'Renamed' },
    ],
    [
      'moveDayTrip',
      { id: t.day, ...up },
    ],
    [
      'deleteDayTrip',
      { id: t.day },
    ],
    [
      'addPin',
      {
        dayTripId: t.day,
        name: 'Planted',
        lat: 1,
        lng: 1,
      },
    ],
    [
      'updatePin',
      {
        id: t.dropped,
        name: 'Moved',
        lat: 1,
        lng: 1,
      },
    ],
    [
      'movePin',
      { id: t.dropped, ...up },
    ],
    [
      'deletePin',
      { id: t.dropped },
    ],
  ]
}

function tripForms(t: Ids): [keyof typeof tripActions, Record<string, string | number>][] {
  return [
    [
      'addEntry',
      { date: '2026-05-03', body: 'Planted', stopId: t.first },
    ],
    [
      'updateEntry',
      { id: t.written, date: '2026-05-03', body: 'Rewritten' },
    ],
    [
      'deleteEntry',
      { id: t.written },
    ],
    [
      'updateStop',
      {
        id: t.first,
        name: 'Renamed',
        lat: 1,
        lng: 1,
      },
    ],
    [
      'moveStop',
      { id: t.second, ...up },
    ],
    [
      'deleteStop',
      { id: t.first },
    ],
    [
      'photoVisibility',
      { id: t.shot, visibility: 'private' },
    ],
    [
      'updatePhoto',
      { id: t.shot, caption: 'Mine now' },
    ],
    [
      'deletePhoto',
      { id: t.shot },
    ],
  ]
}

const tripWide = { title: 'Mine now', startDate: '2026-05-01', visibility: 'public' }

// A trip page's address, in its owner's space
function at(owner: User, slug: string) {
  return {
    ...spaceParams(owner),
    slug,
  }
}

describe.each(MATCHUPS)('$a against $b', (matchup) => {
  beforeAll(async () => {
    await emptyDb(db)
    ;({ a, b } = await testSides(db, matchup))
    guestOfB = await testGuest(db, b.id, 'guest-b@example.com')
    mine = await world(a, 'A')
    theirs = await world(b, 'B')
  })

  afterAll(() => setSpacesMode('off'))

  describe('the admin against another owner\'s trip', () => {
    it('won\'t open it, as if it weren\'t there', async () => {
      expect(await opens(adminTripLoad as Action, {
        params: {
          id: String(theirs.kept.id),
        },
      })).toBe(404)
    })

    it('turns every form on B\'s trip away with a 404', async () => {
      const before = await everything()
      const params = {
        id: String(theirs.kept.id),
      }

      const forms = [
        ...adminTripForms(theirIds()),
        ['saveTrip', tripWide],
        ['deleteTrip', {}],
      ] as const
      for (const [name, values] of forms)
        expect(await post(adminTripActions[name] as Action, params, values), name).toBe(404)

      expect(await everything()).toEqual(before)
    })

    it('answers a form on my own trip naming B\'s records as it does one naming nothing', async () => {
      const before = await everything()
      const params = {
        id: String(mine.kept.id),
      }

      const missing = adminTripForms(nobody)
      for (const [index, [name, values]] of adminTripForms(theirIds()).entries()) {
        const outcome = await post(adminTripActions[name] as Action, params, values)
        expect(outcome, name).toBe(await post(adminTripActions[name] as Action, params, missing[index][1]))
        expect(outcome, name).not.toBe('ok')
      }

      expect(await everything()).toEqual(before)
    })
  })

  describe('the trip page against another owner\'s trip', () => {
    it('won\'t show B\'s guests-only trip, as if it weren\'t there', async () => {
      expect(await opens(tripLoad as Action, {
        params: at(b, theirs.kept.slug),
      })).toBe(404)

      // My own opens where it lives, so the forms on it below reach a real trip
      expect(await opens(tripLoad as Action, {
        params: at(a, mine.kept.slug),
      })).toBe('ok')
    })

    it('turns every form on B\'s trips away, a 404 where I can\'t see it and a 403 where I can', async () => {
      const before = await everything()

      // B's public trip is one I can read, so it answers as it always has to a reader who isn't its owner
      const forms = [
        ...tripForms(theirIds()),
        ['saveTrip', tripWide],
        [
          'addStop',
          { name: 'Planted', lat: 1, lng: 1 },
        ],
      ] as const
      for (const [name, values] of forms) {
        expect(await post(tripActions[name] as Action, at(b, theirs.kept.slug), values), `${name} on guests`).toBe(404)
        expect(await post(tripActions[name] as Action, at(b, theirs.shown.slug), values), `${name} on public`).toBe(403)
      }

      expect(await everything()).toEqual(before)
    })

    it('answers a form on my own trip naming B\'s records as it does one naming nothing', async () => {
      const before = await everything()
      const params = at(a, mine.kept.slug)

      const missing = tripForms(nobody)
      for (const [index, [name, values]] of tripForms(theirIds()).entries())
        expect(await post(tripActions[name] as Action, params, values), name).toBe(await post(tripActions[name] as Action, params, missing[index][1]))

      expect(await everything()).toEqual(before)
    })
  })

  describe('the admin lists against another owner\'s records', () => {
    it('answers every form naming B\'s guests, homes, invites, keys, requests and places as it does one naming nothing', async () => {
      const asked = (await suggest(db, guestOfB.id, b.id, { place: 'Kyoto' }))!
      const before = await everything()
      const t = theirs

      const forms: [string, Action, Record<string, string | number>, Record<string, string | number>][] = [
        [
          'rename guest',
          guestActions.rename as Action,
          { id: guestOfB.id, name: 'Mine now' },
          { id: NOWHERE, name: 'Mine now' },
        ],
        [
          'remove guest',
          guestActions.remove as Action,
          { id: guestOfB.id },
          { id: NOWHERE },
        ],
        [
          'update home',
          homeActions.update as Action,
          {
            id: t.home.id,
            name: 'Mine now',
            lat: 1,
            lng: 1,
            since: '2025-01-01',
          },
          {
            id: NOWHERE,
            name: 'Mine now',
            lat: 1,
            lng: 1,
            since: '2025-01-01',
          },
        ],
        [
          'delete home',
          homeActions.delete as Action,
          { id: t.home.id },
          { id: NOWHERE },
        ],
        [
          'revoke invite',
          inviteActions.revoke as Action,
          { id: t.invite.id },
          { id: NOWHERE },
        ],
        [
          'revoke key',
          keyActions.revoke as Action,
          { id: t.key.id },
          { id: NOWHERE },
        ],
        [
          'approve request',
          requestActions.approve as Action,
          { id: t.request.id },
          { id: NOWHERE },
        ],
        [
          'deny request',
          requestActions.deny as Action,
          { id: t.request.id },
          { id: NOWHERE },
        ],
        [
          'forget request',
          requestActions.forget as Action,
          { id: t.request.id },
          { id: NOWHERE },
        ],
        [
          'accept suggestion',
          somedayActions.accept as Action,
          { id: asked.id, name: 'Kyoto' },
          { id: NOWHERE, name: 'Kyoto' },
        ],
        [
          'decline suggestion',
          somedayActions.decline as Action,
          { id: asked.id },
          { id: NOWHERE },
        ],
        [
          'update place',
          somedayActions.update as Action,
          { id: t.place.id, name: 'Mine now' },
          { id: NOWHERE, name: 'Mine now' },
        ],
        [
          'delete place',
          somedayActions.delete as Action,
          { id: t.place.id },
          { id: NOWHERE },
        ],
        [
          'plan place',
          somedayActions.plan as Action,
          { id: t.place.id, tripId: mine.kept.id },
          { id: NOWHERE, tripId: mine.kept.id },
        ],
        [
          'plan mine into theirs',
          somedayActions.plan as Action,
          { id: mine.place.id, tripId: t.kept.id },
          { id: mine.place.id, tripId: NOWHERE },
        ],
      ]

      for (const [name, action, values, missing] of forms)
        expect(await post(action, {}, values), name).toBe(await post(action, {}, missing))

      expect(await everything()).toEqual(before)
    })
  })
})
