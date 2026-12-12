import type { User } from '#lib/server/db/schema.ts'
import type { SpacesMode } from '#lib/spaces.ts'
import { and, count, eq, isNull } from 'drizzle-orm'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApiKey, resolveApiKey } from '#lib/server/auth/apikeys.ts'
import { createInvite, redeemInvite } from '#lib/server/auth/invites.ts'
import { ensureOwner } from '#lib/server/auth/owner.ts'
import { upsertAccessRequest } from '#lib/server/auth/requests.ts'
import { db } from '#lib/server/db/index.ts'
import { accessRequests, apiKeys, destinations, guests, homes, invites, journalEntries, stops, subscriptions, trips, users } from '#lib/server/db/schema.ts'
import { testTraveller } from '#lib/server/db/testing.ts'
import { createDestination } from '#lib/server/destinations.ts'
import { createHome } from '#lib/server/homes.ts'
import { canOwn, canUseAdmin, canUseApi, setSpacesMode } from '#lib/server/policy.ts'
import { addJournalEntry, addStop, createTrip } from '#lib/server/trips.ts'
import { actions as homeActions, load as homeLoad } from './[[space=space]]/+page.server.ts'
import { actions as tripActions, load as tripLoad } from './[[space=space]]/trips/[slug]/+page.server.ts'
import { load as adminLayoutLoad } from './admin/+layout.server.ts'
import { actions as guestActions } from './admin/guests/+page.server.ts'
import { actions as homeAdminActions } from './admin/homes/+page.server.ts'
import { actions as inviteActions } from './admin/invites/+page.server.ts'
import { actions as keyActions } from './admin/keys/+page.server.ts'
import { actions as requestActions, load as requestsLoad } from './admin/requests/+page.server.ts'
import { load as outboxLoad } from './admin/site/outbox/+page.server.ts'
import { actions as travellerActions, load as travellersLoad } from './admin/site/travellers/+page.server.ts'
import { actions as somedayActions } from './admin/someday/+page.server.ts'
import { actions as adminTripsActions } from './admin/trips/+page.server.ts'
import { actions as adminTripActions, load as adminTripLoad } from './admin/trips/[id]/+page.server.ts'
import { GET as apiTrips } from './api/trips/+server.ts'
import { actions as loginActions } from './login/+page.server.ts'
import { actions as meActions, load as meLoad } from './me/+page.server.ts'
import { actions as spaceActions, load as spaceLoad } from './space/+page.server.ts'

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

// Spaces the way the app makes them: me, A, handing one out from the travellers page, and people asking for or making
// their own from /space. Everyone else in here signed up through an invite. The mode is switched the way boot sets it

let a: User
let ines: User
let ola: User
let pia: User
let guestOfInes: User

async function signUp(by: User, email: string) {
  const token = await createInvite(db, by.id, null)
  return (await redeemInvite(db, token, email))!
}

// Who the session would hand the pages now, fresh from the database
async function fresh(user: User) {
  return (await db.select().from(users).where(eq(users.id, user.id)))[0]
}

function event(user: User | null, { params = {}, form, url = 'https://where.example/' }: { params?: Record<string, string>, form?: Record<string, string | number>, url?: string } = {}) {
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

// What a load or a form came to: its result, or the status and where to it was turned away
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

async function tripsOf(user: User) {
  return (await db.select({
    total: count(),
  }).from(trips).where(eq(trips.ownerId, user.id)))[0].total
}

function mode(next: SpacesMode) {
  setSpacesMode(next)
}

beforeAll(async () => {
  a = await ensureOwner(db, 'owner@example.com')
  ines = await signUp(a, 'ines@example.com')
  ola = await signUp(a, 'ola@example.com')
  pia = await signUp(a, 'pia@example.com')
  await createTrip(db, a, { title: 'Mine open', startDate: '2026-01-01', visibility: 'public' })
})

afterEach(() => mode('off'))

describe('with spaces off', () => {
  it('has no travellers page, no /space and no /@handle', async () => {
    expect((await run(travellersLoad as Run, event(a))).status).toBe(404)
    expect((await run(spaceLoad as Run, event(ines))).status).toBe(404)
    expect((await run(spaceLoad as Run, event(null))).status).toBe(404)
    expect((await run(homeLoad as Run, event(null, {
      params: { space: '@nobody' },
    }))).status).toBe(404)
    expect((await run(adminLayoutLoad as Run, event(a))).data.site.travellers).toBe(false)
  })

  it('leaves someone marked as a traveller in the data owning nothing and reaching nothing', async () => {
    const [marked] = await db.update(users).set({ handle: 'marked', space: 'active' }).where(eq(users.id, pia.id)).returning()

    // A trip of theirs, the way a space would have left it
    const [left] = await db.insert(trips).values({
      ownerId: marked.id,
      slug: 'marked-trip',
      title: 'Theirs',
      startDate: '2026-02-01',
      visibility: 'public',
    }).returning()

    expect(canOwn(marked)).toBe(false)
    expect(canUseAdmin(marked)).toBe(false)
    expect(canUseApi(marked)).toBe(false)
    expect((await run(adminLayoutLoad as Run, event(marked))).status).toBe(404)
    expect((await run(homeLoad as Run, event(null, {
      params: { space: '@marked' },
    }))).status).toBe(404)
    expect((await run(tripLoad as Run, event(null, {
      params: { space: '@marked', slug: 'marked-trip' },
    }))).status).toBe(404)

    // Not on my home page either, public or not, and not at the old address
    const home = await run(homeLoad as Run, event(null))
    expect(home.data.trips.map((trip: { slug: string }) => trip.slug)).not.toContain('marked-trip')
    expect((await run(tripLoad as Run, event(null, {
      params: { slug: 'marked-trip' },
    }))).status).toBe(404)
    expect((await run(tripLoad as Run, event(marked, {
      params: { slug: 'marked-trip' },
    }))).status).toBe(404)

    await db.delete(trips).where(eq(trips.id, left.id))
    await db.update(users).set({ handle: null, space: null }).where(eq(users.id, pia.id))
  })
})

describe('a space I hand out', () => {
  beforeAll(async () => {
    mode('invite')
    const given = await run(travellerActions.give as Run, event(a, {
      form: { id: ines.id, handle: 'ines' },
    }))
    expect(given.status).toBe(200)
    ines = await fresh(ines)
    guestOfInes = await signUp(ines, 'friend-of-ines@example.com')
    mode('off')
  })

  it('opens the admin to them for their own things, and not the site\'s', async () => {
    mode('invite')
    const layout = await run(adminLayoutLoad as Run, event(ines))
    expect(layout.status).toBe(200)
    expect(layout.data.space).toBe('@ines')
    expect(layout.data.site).toEqual({ outbox: false, viewAs: false, travellers: false })
    expect((await run(outboxLoad as Run, event(ines))).status).toBe(404)
    expect((await run(travellersLoad as Run, event(ines))).status).toBe(404)
    expect((await run(travellerActions.give as Run, event(ines, {
      form: { id: ola.id, handle: 'ola' },
    }))).status).toBe(404)
  })

  it('makes their trips through their own admin, into their own space', async () => {
    mode('invite')
    const made = await run(adminTripsActions.create as Run, event(ines, {
      form: { title: 'Ines in Oslo', startDate: '2026-03-01', visibility: 'public' },
    }))
    expect(made.status).toBe(303)
    await createTrip(db, ines, { title: 'Ines for friends', startDate: '2026-04-01', visibility: 'guests' })
    await createDestination(db, ines, { name: 'Ines Tromso', visibility: 'public' })
    await createHome(db, ines, {
      name: 'Bergen',
      lat: 60.39,
      lng: 5.32,
      since: '2020-01-01',
    })

    const space = await run(homeLoad as Run, event(null, {
      params: { space: '@ines' },
    }))
    expect(space.status).toBe(200)
    expect(space.data.space).toEqual({ handle: 'ines', name: null })
    expect(space.data.trips.map((trip: { title: string }) => trip.title)).toEqual(['Ines in Oslo'])
    expect(space.data.someday.map((place: { name: string }) => place.name)).toEqual(['Ines Tromso'])
    expect(space.data.portrait).toBeNull()
    expect(space.data.mine).toBe(false)

    // My home page doesn't carry their trips, and mine isn't in theirs
    const site = await run(homeLoad as Run, event(null))
    expect(site.data.trips.map((trip: { title: string }) => trip.title)).toEqual(['Mine open'])
    expect(site.data.someday.map((place: { name: string }) => place.name)).not.toContain('Ines Tromso')

    // Their guests see what's for guests, and where they live. Mine don't
    const friend = await run(homeLoad as Run, event(guestOfInes, {
      params: { space: '@ines' },
    }))
    expect(friend.data.trips.map((trip: { title: string }) => trip.title).sort()).toEqual(['Ines for friends', 'Ines in Oslo'])
    expect(friend.data.home).toEqual({ name: 'Bergen', country: null })
    const mineOnly = await run(homeLoad as Run, event(ola, {
      params: { space: '@ines' },
    }))
    expect(mineOnly.data.trips.map((trip: { title: string }) => trip.title)).toEqual(['Ines in Oslo'])
    expect(mineOnly.data.home).toBeNull()

    expect((await run(homeLoad as Run, event(await fresh(ines), {
      params: { space: '@ines' },
    }))).data.mine).toBe(true)
  })

  it('keeps their trip pages in their space, and a slug inside the space it\'s in', async () => {
    mode('invite')
    const [oslo] = await db.select().from(trips).where(eq(trips.title, 'Ines in Oslo'))
    const [mine] = await db.select().from(trips).where(eq(trips.title, 'Mine open'))

    // With spaces on every trip page says whose it is, mine too. Mine has no handle yet and no name in this world
    const theirs = await run(tripLoad as Run, event(null, {
      params: { space: '@ines', slug: oslo.slug },
    }))
    expect(theirs.status).toBe(200)
    expect(theirs.data.space).toEqual({ handle: 'ines', name: null })
    expect((await run(tripLoad as Run, event(null, {
      params: { slug: mine.slug },
    }))).data.space).toEqual({ handle: null, name: null })

    // On a site that's mine alone the page speaks as me and names nobody
    mode('off')
    expect((await run(tripLoad as Run, event(null, {
      params: { slug: mine.slug },
    }))).data.space).toBeNull()
    mode('invite')

    // A slug only means something in its own space, so the wrong one is a 404 and goes nowhere else
    expect((await run(tripLoad as Run, event(null, {
      params: { slug: oslo.slug },
    }))).status).toBe(404)
    expect((await run(tripLoad as Run, event(null, {
      params: { space: '@ines', slug: mine.slug },
    }))).status).toBe(404)

    // A guests trip goes nowhere for someone who can't see it, whichever way they come
    const [kept] = await db.select().from(trips).where(eq(trips.title, 'Ines for friends'))
    expect((await run(tripLoad as Run, event(null, {
      params: { slug: kept.slug },
    }))).status).toBe(404)
    expect((await run(tripLoad as Run, event(null, {
      params: { space: '@ines', slug: kept.slug },
    }))).status).toBe(404)
    expect((await run(tripLoad as Run, event(guestOfInes, {
      params: { space: '@ines', slug: kept.slug },
    }))).status).toBe(200)

    // Their admin won't open my trip, nor mine theirs
    expect((await run(adminTripLoad as Run, event(ines, {
      params: {
        id: String(mine.id),
      },
    }))).status).toBe(404)
    expect((await run(adminTripLoad as Run, event(a, {
      params: {
        id: String(oslo.id),
      },
    }))).status).toBe(404)
  })

  it('lets their trip and mine share a slug, each at its own address', async () => {
    mode('invite')
    const ours = await createTrip(db, a, { title: 'Shared name', startDate: '2026-06-01', visibility: 'public' })
    const theirs = await createTrip(db, await fresh(ines), { title: 'Shared name', startDate: '2026-07-01', visibility: 'public' })
    expect(theirs.slug).toBe(ours.slug)

    const atMine = await run(tripLoad as Run, event(null, {
      params: { slug: ours.slug },
    }))
    const atTheirs = await run(tripLoad as Run, event(null, {
      params: { space: '@ines', slug: ours.slug },
    }))
    expect(atMine.data.trip.id).toBe(ours.id)
    expect(atTheirs.data.trip.id).toBe(theirs.id)

    // Taking one's slug for another of their own is still taken
    await expect(createTrip(db, a, { title: 'Again', slug: ours.slug, startDate: '2026-08-01' })).rejects.toThrow('errors.slugTaken')

    await db.delete(trips).where(eq(trips.title, 'Shared name'))
  })

  it('lets their API key reach their own trips alone', async () => {
    mode('invite')
    const made = await run(keyActions.create as Run, event(ines, {
      form: { name: 'laptop' },
    }))
    const user = await resolveApiKey(db, made.data.key)
    expect(user?.id).toBe(ines.id)

    const listed = await (await apiTrips(event(user as User) as never)).json() as { title: string }[]
    expect(listed.map(trip => trip.title).sort()).toEqual(['Ines for friends', 'Ines in Oslo'])

    // Off, the same key is turned away
    mode('off')
    expect(await resolveApiKey(db, made.data.key)).toBeNull()
  })

  it('sends a request made from their space to them, not me', async () => {
    mode('invite')
    const asked = await run(loginActions.default as Run, event(null, {
      form: { email: 'stranger@example.com', message: 'hi' },
      url: 'https://where.example/login?request&next=%2F%40ines',
    }))
    expect(asked.status).toBe(200)

    const [request] = await db.select().from(accessRequests).where(eq(accessRequests.email, 'stranger@example.com'))
    expect(request.ownerId).toBe(ines.id)
    expect((await run(requestsLoad as Run, event(ines))).data.pending.map((row: { email: string }) => row.email)).toEqual(['stranger@example.com'])
    expect((await run(requestsLoad as Run, event(a))).data.pending).toEqual([])
  })

  it('takes a suggestion from their guest into their box', async () => {
    mode('invite')
    const put = await run(homeActions.suggest as Run, event(guestOfInes, {
      params: { space: '@ines' },
      form: { place: 'Lofoten' },
    }))
    expect(put.status).toBe(200)
    expect(put.data).toEqual({ scope: 'suggest', suggested: true })

    // My guests can't post into hers
    expect((await run(homeActions.suggest as Run, event(ola, {
      params: { space: '@ines' },
      form: { place: 'Nowhere' },
    }))).data).toBeUndefined()
  })

  it('keeps a traveller off my map tools and me off theirs', async () => {
    mode('invite')
    const spot = { lat: 60, lng: 10 }
    expect((await run(homeActions.startTrip as Run, event(a, {
      params: { space: '@ines' },
      form: spot,
    }))).status).toBe(403)
    expect((await run(homeActions.startTrip as Run, event(ines, { form: spot }))).status).toBe(403)
    expect((await run(homeActions.portrait as Run, event(ines, {
      params: { space: '@ines' },
      form: {},
    }))).status).toBe(403)
  })

  it('lets them change their handle, but not to one that\'s kept or taken', async () => {
    mode('invite')
    expect((await run(spaceActions.rename as Run, event(ines, {
      form: { handle: 'admin' },
    }))).status).toBe(400)
    expect((await run(spaceActions.rename as Run, event(ines, {
      form: { handle: 'x' },
    }))).status).toBe(400)

    expect((await run(spaceActions.rename as Run, event(ines, {
      form: { handle: 'ines-north' },
    }))).status).toBe(200)
    ines = await fresh(ines)
    expect((await run(homeLoad as Run, event(null, {
      params: { space: '@ines' },
    }))).status).toBe(404)
    expect((await run(homeLoad as Run, event(null, {
      params: { space: '@ines-north' },
    }))).status).toBe(200)

    expect((await run(spaceActions.rename as Run, event(ines, {
      form: { handle: 'ines' },
    }))).status).toBe(200)
    ines = await fresh(ines)
  })

  it('hides the space when I take it away and brings it back as it was', async () => {
    mode('invite')
    const before = await tripsOf(ines)
    expect((await run(travellerActions.close as Run, event(a, {
      form: { id: ines.id },
    }))).status).toBe(200)
    ines = await fresh(ines)

    expect((await run(homeLoad as Run, event(null, {
      params: { space: '@ines' },
    }))).status).toBe(404)
    expect(canUseAdmin(ines)).toBe(false)
    expect(await tripsOf(ines)).toBe(before)

    expect((await run(travellerActions.reopen as Run, event(a, {
      form: { id: ines.id },
    }))).status).toBe(200)
    ines = await fresh(ines)
    expect((await run(homeLoad as Run, event(null, {
      params: { space: '@ines' },
    }))).data.trips).toHaveLength(1)
  })
})

describe('a traveller\'s admin against my records', () => {
  // Everything of mine a form could name, and every row it could touch
  async function everything() {
    const rows: Record<string, unknown[]> = {}
    for (const [name, table] of Object.entries({
      trips,
      stops,
      journalEntries,
      destinations,
      homes,
      accessRequests,
      invites,
      apiKeys,
      guests,
      users,
    }))
      rows[name] = await db.select().from(table).orderBy(table.id)
    return rows
  }

  it('changes nothing of mine, whatever it names', async () => {
    mode('invite')
    const [trip] = await db.select().from(trips).where(eq(trips.title, 'Mine open'))
    const stop = (await addStop(db, a, trip.id, { name: 'Porto', lat: 41.15, lng: -8.61 }))!
    const entry = (await addJournalEntry(db, a, trip.id, { date: '2026-01-02', body: 'Mine' }))!
    const place = await createDestination(db, a, { name: 'My Svalbard', visibility: 'public' })
    const home = await createHome(db, a, {
      name: 'Calgary',
      lat: 51.05,
      lng: -114.07,
      since: '2024-01-01',
    })
    const key = await createApiKey(db, a.id, 'my laptop')
    await createInvite(db, a.id, 'mine')
    const [invite] = await db.select().from(invites).where(eq(invites.note, 'mine'))
    await upsertAccessRequest(db, a.id, 'knock@example.com', null)
    const [request] = await db.select().from(accessRequests).where(eq(accessRequests.email, 'knock@example.com'))
    const before = await everything()

    const tripId = {
      id: String(trip.id),
    }
    for (const [name, form] of [
      [
        'saveTrip',
        { title: 'Hers now', startDate: '2026-01-01', visibility: 'public' },
      ],
      ['deleteTrip', {}],
      [
        'addDayTrip',
        { stopId: stop.id, title: 'Planted' },
      ],
      [
        'setMember',
        { userId: guestOfInes.id, kind: 'editor' },
      ],
    ] as const)
      expect((await run(adminTripActions[name] as Run, event(ines, { params: tripId, form }))).status, name).toBe(404)

    // My public trip is one they can read, so its page answers them as it would any reader
    for (const [name, form] of [
      [
        'saveTrip',
        { title: 'Hers now', startDate: '2026-01-01', visibility: 'public' },
      ],
      [
        'addEntry',
        { date: '2026-01-03', body: 'Planted' },
      ],
      [
        'updateEntry',
        { id: entry.id, date: '2026-01-03', body: 'Rewritten' },
      ],
      [
        'deleteStop',
        { id: stop.id },
      ],
    ] as const) {
      expect((await run(tripActions[name] as Run, event(ines, {
        params: { slug: trip.slug },
        form,
      }))).status, name).toBe(403)
    }

    const lists: [string, Run, Record<string, string | number>][] = [
      [
        'rename guest',
        guestActions.rename as Run,
        { id: ola.id, name: 'Hers now' },
      ],
      [
        'remove guest',
        guestActions.remove as Run,
        { id: ola.id },
      ],
      [
        'update home',
        homeAdminActions.update as Run,
        {
          id: home.id,
          name: 'Hers',
          lat: 1,
          lng: 1,
          since: '2025-01-01',
        },
      ],
      [
        'delete home',
        homeAdminActions.delete as Run,
        { id: home.id },
      ],
      [
        'revoke invite',
        inviteActions.revoke as Run,
        { id: invite.id },
      ],
      [
        'revoke key',
        keyActions.revoke as Run,
        { id: key.row.id },
      ],
      [
        'approve request',
        requestActions.approve as Run,
        { id: request.id },
      ],
      [
        'deny request',
        requestActions.deny as Run,
        { id: request.id },
      ],
      [
        'update place',
        somedayActions.update as Run,
        { id: place.id, name: 'Hers now' },
      ],
      [
        'delete place',
        somedayActions.delete as Run,
        { id: place.id },
      ],
    ]
    for (const [, action, form] of lists)
      await run(action, event(ines, { form }))

    expect(await everything()).toEqual(before)
  })
})

describe('asking for a space', () => {
  it('waits on me under request, and I answer it', async () => {
    mode('request')
    expect((await run(spaceLoad as Run, event(ola))).data).toMatchObject({ ask: true, open: false })
    expect((await run(spaceActions.open as Run, event(ola, {
      form: { handle: 'ola' },
    }))).status).toBe(403)
    expect((await run(spaceActions.ask as Run, event(ola, {
      form: { handle: 'ola' },
    }))).status).toBe(200)
    ola = await fresh(ola)
    expect(ola.space).toBe('requested')
    expect(canOwn(ola)).toBe(false)
    expect((await run(homeLoad as Run, event(null, {
      params: { space: '@ola' },
    }))).status).toBe(404)

    // The handle is held while it waits
    expect((await run(spaceActions.ask as Run, event(pia, {
      form: { handle: 'ola' },
    }))).status).toBe(400)

    expect((await run(travellersLoad as Run, event(a))).data.asking.map((row: { handle: string }) => row.handle)).toEqual(['ola'])
    expect((await run(travellerActions.approve as Run, event(a, {
      form: { id: ola.id },
    }))).status).toBe(200)
    ola = await fresh(ola)
    expect(canOwn(ola)).toBe(true)
    expect((await run(homeLoad as Run, event(null, {
      params: { space: '@ola' },
    }))).status).toBe(200)
  })

  it('frees the handle when I turn a request down', async () => {
    mode('request')
    expect((await run(spaceActions.ask as Run, event(pia, {
      form: { handle: 'pia' },
    }))).status).toBe(200)
    expect((await run(travellerActions.deny as Run, event(a, {
      form: { id: pia.id },
    }))).status).toBe(200)
    pia = await fresh(pia)
    expect([pia.handle, pia.space]).toEqual([null, null])
  })

  it('is not open under invite', async () => {
    mode('invite')
    expect((await run(spaceLoad as Run, event(pia))).status).toBe(404)
    expect((await run(spaceActions.ask as Run, event(pia, {
      form: { handle: 'pia' },
    }))).status).toBe(404)
  })
})

describe('a space someone makes themselves', () => {
  it('works under open, still works under invite, and is out of reach under off with every row kept', async () => {
    mode('open')
    expect((await run(spaceActions.open as Run, event(pia, {
      form: { handle: 'pia' },
    }))).status).toBe(200)
    pia = await fresh(pia)
    await createTrip(db, pia, { title: 'Pia in Rome', startDate: '2026-05-01', visibility: 'public' })
    await signUp(pia, 'friend-of-pia@example.com')

    const counted = async () => ({
      trips: await tripsOf(pia),
      guests: (await db.select({
        total: count(),
      }).from(guests).where(eq(guests.ownerId, pia.id)))[0].total,
      invites: (await db.select({
        total: count(),
      }).from(invites).where(eq(invites.createdBy, pia.id)))[0].total,
      keys: (await db.select({
        total: count(),
      }).from(apiKeys).where(eq(apiKeys.userId, pia.id)))[0].total,
      places: (await db.select({
        total: count(),
      }).from(destinations).where(eq(destinations.ownerId, pia.id)))[0].total,
      homes: (await db.select({
        total: count(),
      }).from(homes).where(eq(homes.ownerId, pia.id)))[0].total,
    })
    const made = await counted()
    expect(made.trips).toBe(1)

    mode('invite')
    expect((await run(homeLoad as Run, event(null, {
      params: { space: '@pia' },
    }))).data.trips).toHaveLength(1)
    expect(canUseAdmin(pia)).toBe(true)

    mode('off')
    expect((await run(homeLoad as Run, event(null, {
      params: { space: '@pia' },
    }))).status).toBe(404)
    expect(canUseAdmin(pia)).toBe(false)
    expect(await counted()).toEqual(made)

    mode('invite')
    expect((await run(homeLoad as Run, event(null, {
      params: { space: '@pia' },
    }))).data.trips).toHaveLength(1)
  })
})

describe('following everything from /me', () => {
  it('follows the space the box names, mine when it names none, and never one that isn\'t open or is my own', async () => {
    mode('invite')
    const quinn = await testTraveller(db, 'quinn@example.com', 'quinn')
    const reader = await signUp(a, 'reader@example.com')
    await db.insert(guests).values({ ownerId: quinn.id, guestId: reader.id })
    const spaces = async (user: User) => (await run(meLoad as Run, event(user))).data.everything.map((space: { handle: string | null, following: boolean }) => [space.handle, space.following])

    expect(await spaces(reader)).toEqual([
      [null, false],
      ['quinn', false],
    ])
    await run(meActions.followAll as Run, event(reader, {
      form: { space: 'quinn' },
    }))
    expect(await spaces(reader)).toEqual([
      [null, false],
      ['quinn', true],
    ])
    await run(meActions.followAll as Run, event(reader, { form: {} }))
    expect(await spaces(reader)).toEqual([
      [null, true],
      ['quinn', true],
    ])
    await run(meActions.unfollowAll as Run, event(reader, {
      form: { space: '@quinn' },
    }))
    expect(await spaces(reader)).toEqual([
      [null, true],
      ['quinn', false],
    ])

    await run(meActions.followAll as Run, event(quinn, {
      form: { space: 'quinn' },
    }))
    await run(meActions.followAll as Run, event(reader, {
      form: { space: 'nobody' },
    }))
    expect(await db.select({ userId: subscriptions.userId, spaceId: subscriptions.spaceId }).from(subscriptions).where(and(isNull(subscriptions.tripId), isNull(subscriptions.destinationId)))).toEqual([
      { userId: reader.id, spaceId: a.id },
    ])
  })
})

describe('the stamps in the passport on /me', () => {
  let keeper: User
  let reader: User

  beforeAll(async () => {
    mode('invite')
    reader = await signUp(a, 'stamps-reader@example.com')

    const made = await signUp(a, 'stamps-keeper@example.com')
    keeper = (await db.update(users).set({ handle: 'stamper', space: 'active' }).where(eq(users.id, made.id)).returning())[0]

    const mine = await createTrip(db, a, { title: 'Stamped, mine', startDate: '2025-03-01', visibility: 'public' })
    await addStop(db, a, mine.id, {
      name: 'Porto',
      country: 'Portugal',
      lat: 41.15,
      lng: -8.61,
    })

    const theirs = await createTrip(db, keeper, { title: 'Stamped, theirs', startDate: '2025-05-01', visibility: 'public' })
    await addStop(db, keeper, theirs.id, {
      name: 'Oslo',
      country: 'Norway',
      lat: 59.91,
      lng: 10.75,
    })

    const ahead = await createTrip(db, keeper, { title: 'Stamped, ahead', startDate: '2999-01-01', visibility: 'public' })
    await addStop(db, keeper, ahead.id, {
      name: 'Bern',
      country: 'Switzerland',
      lat: 46.95,
      lng: 7.45,
    })
  })

  async function stamps(user: User) {
    const { data } = await run(meLoad as Run, event(user))

    return {
      countries: data.stamps && data.stamps.map((stamp: { country: string }) => stamp.country),
      trips: data.tripCount,
    }
  }

  it('are a traveller\'s own countries where the site is shared, from trips that have begun', async () => {
    mode('invite')

    expect(await stamps(keeper)).toEqual({
      countries: ['Norway'],
      trips: 1,
    })
  })

  it('leave someone who keeps no trips without a stamps page there', async () => {
    mode('invite')

    expect(await stamps(reader)).toEqual({ countries: null, trips: 0 })
  })

  it('are my trips as far as a reader may see them on a site that is mine alone', async () => {
    mode('off')

    const seen = await stamps(reader)
    expect(seen.countries).toContain('Portugal')
    expect(seen.countries).not.toContain('Norway')
    expect(seen.countries).not.toContain('Switzerland')
  })
})
