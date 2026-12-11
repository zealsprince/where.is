import type { User } from '#lib/server/db/schema.ts'
import { and, asc, count, eq } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { removeGuest } from '#lib/server/auth/guests.ts'
import { issueLoginToken } from '#lib/server/auth/login.ts'
import { ensureOwner } from '#lib/server/auth/owner.ts'
import { approveRequest } from '#lib/server/auth/requests.ts'
import { removeAccount, setSignUps } from '#lib/server/auth/signups.ts'
import { db } from '#lib/server/db/index.ts'
import { accessRequests, destinations, guests, loginTokens, siteSettings, trips, users } from '#lib/server/db/schema.ts'
import { testGuest, testTraveller } from '#lib/server/db/testing.ts'
import { canAskForSpace, canOpenSpace, destinationsReadableBy, setSpacesMode, signUpsOpen, standingOf, tripsReadableBy } from '#lib/server/policy.ts'
import { askForSpace, deleteSpace, openSpace } from '#lib/server/spaces.ts'
import { storage } from '#lib/server/storage/index.ts'
import { load as homeLoad } from './[[space=space]]/+page.server.ts'
import { actions as settingsActions, load as settingsLoad } from './admin/site/settings/+page.server.ts'
import { actions as travellerActions, load as travellersLoad } from './admin/site/travellers/+page.server.ts'
import { adminTabs } from './admin/tabs.ts'
import { actions as loginActions, load as loginLoad } from './login/+page.server.ts'
import { actions as verifyActions, load as verifyLoad } from './login/verify/+page.server.ts'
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

// Signing up with nothing but an email, while my switch is on: the link makes the account, the account is nobody's
// guest, and with the switch off or spaces off nothing differs from before

let a: User
let sam: User
let samsGuest: User

interface EventOptions {
  form?: Record<string, string>
  url?: string
  ip?: string
  params?: Record<string, string>
}

function event(user: User | null, { form, url = 'https://where.example/', ip = '127.0.0.1', params = {} }: EventOptions = {}) {
  const body = new FormData()
  for (const [name, value] of Object.entries(form ?? {}))
    body.set(name, value)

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
    getClientAddress: () => ip,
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

async function ask(email: string, { url = 'https://where.example/login', ip = '127.0.0.1', user = null as User | null, message = '' } = {}) {
  return run(loginActions.default as Run, event(user, {
    form: { email, message },
    url,
    ip,
  }))
}

const accountFor = async (email: string) => (await db.select().from(users).where(eq(users.email, email)))[0]

const tokensFor = async (email: string) => db.select().from(loginTokens).where(eq(loginTokens.email, email)).orderBy(asc(loginTokens.id))

// Presses the button on the verify page, the way the mail's link leads there. A sign-in leaves by redirect
async function press(token: string) {
  const url = `https://where.example/login/verify?token=${token}`
  return run(verifyActions.default as Run, event(null, { url }))
}

async function ready(token: string) {
  return (await run(verifyLoad as Run, event(null, { url: `https://where.example/login/verify?token=${token}` }))).data.ready as boolean
}

// A sign-up from the form to the press, as it happens: the mail's token is the one the form left behind
async function signUp(email: string, ip = '10.0.0.1') {
  await ask(email, { ip })
  const [token] = await tokensFor(email)
  expect(token?.signUp).toBe(true)

  // The token's hash is all that's stored, so the test issues its own the same way the mail would
  const raw = await issueLoginToken(db, email, true)
  expect((await press(raw)).status).toBe(303)
  return (await accountFor(email))!
}

async function switchTo(open: boolean) {
  await setSignUps(db, a, open)
}

beforeAll(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})

  a = await ensureOwner(db, 'owner@example.com')
  sam = await testTraveller(db, 'sam@example.com', 'sam')
  samsGuest = await testGuest(db, sam.id, 'samsguest@example.com')

  await db.insert(trips).values([
    {
      ownerId: a.id,
      slug: 'a-open',
      title: 'A open',
      startDate: '2026-01-01',
      visibility: 'public',
    },
    {
      ownerId: a.id,
      slug: 'a-guests',
      title: 'A guests',
      startDate: '2026-02-01',
      visibility: 'guests',
    },
    {
      ownerId: a.id,
      slug: 'a-private',
      title: 'A private',
      startDate: '2026-03-01',
      visibility: 'private',
    },
    {
      ownerId: sam.id,
      slug: 'sam-open',
      title: 'Sam open',
      startDate: '2026-04-01',
      visibility: 'public',
    },
    {
      ownerId: sam.id,
      slug: 'sam-guests',
      title: 'Sam guests',
      startDate: '2026-05-01',
      visibility: 'guests',
    },
  ])
  await db.insert(destinations).values([
    { ownerId: a.id, name: 'A public place', visibility: 'public' },
    { ownerId: a.id, name: 'A guests place', visibility: 'guests' },
    { ownerId: sam.id, name: 'Sam guests place', visibility: 'guests' },
  ])
})

beforeEach(() => setSpacesMode('invite'))

afterEach(async () => {
  setSpacesMode('invite')
  await switchTo(false)
  setSpacesMode('off')
})

describe('the switch', () => {
  it('is off until I flip it, with no row at all', async () => {
    await db.delete(siteSettings)
    expect(await signUpsOpen(db)).toBe(false)
    expect((await run(settingsLoad as Run, event(a))).data.signUps).toBe(false)
  })

  it('is mine alone to flip, and only while there are spaces', async () => {
    expect((await run(settingsActions.signUps as Run, event(sam, {
      form: { signUps: 'open' },
    }))).status).toBe(404)
    expect(await setSignUps(db, sam, true)).toBeUndefined()
    expect(await signUpsOpen(db)).toBe(false)

    setSpacesMode('off')
    expect((await run(settingsActions.signUps as Run, event(a, {
      form: { signUps: 'open' },
    }))).status).toBe(404)
    expect(await setSignUps(db, a, true)).toBeUndefined()

    setSpacesMode('invite')
    expect((await run(settingsActions.signUps as Run, event(a, {
      form: { signUps: 'open' },
    }))).data).toEqual({ scope: 'signUps', saved: true })
    expect(await signUpsOpen(db)).toBe(true)
    expect((await run(settingsActions.signUps as Run, event(a, { form: {} }))).data).toEqual({ scope: 'signUps', saved: true })
    expect(await signUpsOpen(db)).toBe(false)
  })

  it('counts for nothing with spaces off, whatever the row says', async () => {
    await switchTo(true)
    setSpacesMode('off')
    expect(await signUpsOpen(db)).toBe(false)

    expect((await ask('nobody-off@example.com', { ip: '10.1.0.1' })).data).toEqual({ sent: true })
    expect(await tokensFor('nobody-off@example.com')).toEqual([])
    expect(await accountFor('nobody-off@example.com')).toBeUndefined()

    // A request to me, as it always was
    const [request] = await db.select().from(accessRequests).where(eq(accessRequests.email, 'nobody-off@example.com'))
    expect(request.ownerId).toBe(a.id)
  })
})

describe('signing up', () => {
  it('sends a link to an address with no account and makes no row until it is used', async () => {
    await switchTo(true)
    expect((await ask('new@example.com', { ip: '10.2.0.1' })).data).toEqual({ sent: true })

    const [token] = await tokensFor('new@example.com')
    expect([token.signUp, token.usedAt]).toEqual([true, null])
    expect(await accountFor('new@example.com')).toBeUndefined()
    expect(await db.select().from(accessRequests).where(eq(accessRequests.email, 'new@example.com'))).toEqual([])

    const raw = await issueLoginToken(db, 'new@example.com', true)
    expect(await ready(raw)).toBe(true)
    expect(await accountFor('new@example.com')).toBeUndefined()

    expect((await press(raw)).status).toBe(303)
    const made = await accountFor('new@example.com')
    expect([
      made.role,
      made.space,
      made.signedUpAt !== null,
      made.lastLoginAt !== null,
    ]).toEqual(['guest', null, true, true])
  })

  it('makes one account however many links there were and however often they are pressed', async () => {
    await switchTo(true)
    const first = await issueLoginToken(db, 'twice@example.com', true)
    const second = await issueLoginToken(db, 'twice@example.com', true)

    const [one, other] = await Promise.all([
      press(first),
      press(second),
    ])
    expect([one.status, other.status]).toEqual([303, 303])
    expect((await press(first)).status).toBe(200)

    expect((await db.select({
      total: count(),
    }).from(users).where(eq(users.email, 'twice@example.com')))[0].total).toBe(1)
  })

  it('makes nothing from a link sent before I closed sign-ups, or from an ordinary sign-in link', async () => {
    await switchTo(true)
    const raw = await issueLoginToken(db, 'late@example.com', true)
    await switchTo(false)

    expect(await ready(raw)).toBe(false)
    expect((await press(raw)).status).toBe(200)
    expect(await accountFor('late@example.com')).toBeUndefined()

    await switchTo(true)
    const plain = await issueLoginToken(db, 'plain@example.com')
    expect(await ready(plain)).toBe(false)
    expect((await press(plain)).status).toBe(200)
    expect(await accountFor('plain@example.com')).toBeUndefined()
  })

  it('leaves an existing account\'s sign-in as it was, switch on or off', async () => {
    for (const open of [false, true]) {
      await switchTo(open)
      await db.delete(loginTokens).where(eq(loginTokens.email, samsGuest.email))

      expect((await ask(samsGuest.email, { ip: `10.3.0.${open ? 2 : 1}` })).data).toEqual({ sent: true })
      expect((await tokensFor(samsGuest.email)).map(token => token.signUp)).toEqual([false])
      expect(await db.select().from(accessRequests).where(eq(accessRequests.email, samsGuest.email))).toEqual([])
    }
  })

  it('turns an unknown address into a request with the switch off, as it always did', async () => {
    const asked = await ask('knock@example.com', { url: 'https://where.example/login?request&next=%2F%40sam', ip: '10.4.0.1', message: 'hi' })
    expect(asked.data).toEqual({ sent: true })
    expect(await tokensFor('knock@example.com')).toEqual([])

    const [request] = await db.select().from(accessRequests).where(eq(accessRequests.email, 'knock@example.com'))
    expect([request.ownerId, request.message]).toEqual([sam.id, 'hi'])
  })

  it('does not make someone a guest of the space they came from', async () => {
    await switchTo(true)
    await ask('from-sam@example.com', { url: 'https://where.example/login?next=%2F%40sam', ip: '10.5.0.1' })
    expect(await db.select().from(accessRequests).where(eq(accessRequests.email, 'from-sam@example.com'))).toEqual([])

    const made = await signUp('from-sam@example.com', '10.5.0.2')
    expect(await db.select().from(guests).where(eq(guests.guestId, made.id))).toEqual([])
  })

  it('still files a request from the request form, beside the link', async () => {
    await switchTo(true)
    await ask('both@example.com', { url: 'https://where.example/login?request&next=%2F%40sam', ip: '10.6.0.1', message: 'it is me' })

    expect((await tokensFor('both@example.com')).map(token => token.signUp)).toEqual([true])
    const [request] = await db.select().from(accessRequests).where(eq(accessRequests.email, 'both@example.com'))
    expect(request.ownerId).toBe(sam.id)
    expect(await accountFor('both@example.com')).toBeUndefined()
  })

  it('caps the mail one address gets, whichever networks ask', async () => {
    await switchTo(true)
    for (const ip of [
      '10.7.0.1',
      '10.7.0.2',
      '10.7.0.3',
      '10.7.0.4',
      '10.7.0.5',
    ])
      expect((await ask('flooded@example.com', { ip })).data).toEqual({ sent: true })

    expect(await tokensFor('flooded@example.com')).toHaveLength(3)
  })

  it('keeps the form\'s own limit for one network', async () => {
    await switchTo(true)
    const tries = []
    for (let i = 0; i < 6; i++)
      tries.push((await ask('hammered@example.com', { ip: '10.8.0.1' })).status)

    expect(tries).toEqual([200, 200, 200, 200, 200, 429])
  })
})

describe('an account that signed itself up', () => {
  let reader: User

  beforeAll(async () => {
    setSpacesMode('invite')
    await switchTo(true)
    reader = await signUp('reader@example.com', '10.9.0.1')
    await switchTo(false)
  })

  it('reads what anyone signed in reads, the public things and nothing for guests', async () => {
    const slugs = (await db.select({ slug: trips.slug }).from(trips).where(tripsReadableBy(reader)).orderBy(asc(trips.slug))).map(row => row.slug)
    expect(slugs).toEqual(['a-open', 'sam-open'])

    const places = (await db.select({ name: destinations.name }).from(destinations).where(destinationsReadableBy(reader))).map(row => row.name)
    expect(places).toEqual(['A public place'])
  })

  it('carries a reader\'s passport until someone lets it in', async () => {
    expect((await run(meLoad as Run, event(reader))).data.profile.role).toBe('reader')
    expect(await standingOf(db, samsGuest)).toBe('guest')
    expect(await standingOf(db, a)).toBe('owner')
  })

  it('can ask for a space under request, make one under open, and neither under invite', async () => {
    expect([
      canAskForSpace(reader),
      canOpenSpace(reader),
    ]).toEqual([false, false])

    setSpacesMode('request')
    expect([
      canAskForSpace(reader),
      canOpenSpace(reader),
    ]).toEqual([true, false])
    expect((await askForSpace(db, reader, 'reader'))?.space).toBe('requested')
    await db.update(users).set({ handle: null, space: null }).where(eq(users.id, reader.id))

    setSpacesMode('open')
    expect((await openSpace(db, reader, 'reader'))?.space).toBe('active')
    await db.update(users).set({ handle: null, space: null }).where(eq(users.id, reader.id))
  })

  it('asks a space\'s owner to be let in while signed in, under its own address', async () => {
    await switchTo(true)
    expect((await run(homeLoad as Run, event(reader, {
      params: { space: '@sam' },
    }))).data.knock).toBe(true)
    expect((await run(loginLoad as Run, event(reader, { url: 'https://where.example/login?request&next=%2F%40sam' }))).data.askingAs).toBe('reader@example.com')

    const asked = await ask('someone-else@example.com', {
      user: reader,
      url: 'https://where.example/login?request&next=%2F%40sam',
      ip: '10.10.0.1',
      message: 'let me in',
    })
    expect(asked.data).toEqual({ sent: true, asked: true })
    expect(await db.select().from(accessRequests).where(eq(accessRequests.email, 'someone-else@example.com'))).toEqual([])

    const [request] = await db.select().from(accessRequests).where(and(eq(accessRequests.email, reader.email), eq(accessRequests.ownerId, sam.id)))
    expect(request.message).toBe('let me in')

    await approveRequest(db, sam, request.id)
    expect(await standingOf(db, reader)).toBe('guest')
    expect((await run(homeLoad as Run, event(reader, {
      params: { space: '@sam' },
    }))).data.knock).toBe(false)
  })

  it('keeps its row when the one space it was a guest of shows it out', async () => {
    expect(await removeGuest(db, sam, reader.id)).toBeDefined()
    expect(await accountFor(reader.email)).toBeDefined()
    expect(await standingOf(db, reader)).toBe('reader')
  })

  it('shows on the travellers page, mine to remove, and its space has to go the usual way first', async () => {
    const listed = (await run(travellersLoad as Run, event(a))).data.signedUp
    expect(listed.map((row: { email: string, removable: boolean }) => [row.email, row.removable])).toContainEqual(['reader@example.com', true])

    // A traveller can't, and neither can I while their space is open
    expect(await removeAccount(db, sam, reader.id)).toBeUndefined()
    setSpacesMode('open')
    await openSpace(db, reader, 'reader')
    expect(await removeAccount(db, a, reader.id)).toBeUndefined()
    expect((await run(travellerActions.removeAccount as Run, event(a, {
      form: {
        id: String(reader.id),
      },
    }))).status).toBe(404)

    await deleteSpace(db, a, storage, reader.id, 'reader')
    const removed = await run(travellerActions.removeAccount as Run, event(a, {
      form: {
        id: String(reader.id),
      },
    }))
    expect(removed.data).toEqual({ scope: 'removed', removed: 'reader@example.com' })
    expect(await accountFor(reader.email)).toBeUndefined()

    // Never an account that came in any other way
    expect(await removeAccount(db, a, samsGuest.id)).toBeUndefined()
  })
})

describe('the way in, said where it happens', () => {
  it('tells the login page and the landing whether sign-ups are open', async () => {
    expect((await run(loginLoad as Run, event(null))).data).toEqual({ signUps: false, askingAs: null })
    await switchTo(true)
    expect((await run(loginLoad as Run, event(null))).data).toEqual({ signUps: true, askingAs: null })

    await db.update(users).set({ handle: 'andrew' }).where(eq(users.id, a.id))
    expect((await run(homeLoad as Run, event(null))).data.landing.signUps).toBe(true)
    await db.update(users).set({ handle: null }).where(eq(users.id, a.id))
  })
})

describe('the admin\'s tabs', () => {
  const paths = (desk: Parameters<typeof adminTabs>[0]) => adminTabs(desk).map(group => group.map(tab => `${tab.icon} ${tab.path}`))

  it('are one list in groups with spaces off, the outbox among my tools', () => {
    expect(paths({
      part: 'space',
      settings: true,
      site: { outbox: true, travellers: false },
    })).toEqual([
      ['overview /admin', 'sliders /admin/space'],
      ['route /admin/trips', 'pin /admin/someday', 'house /admin/homes'],
      ['people /admin/guests', 'envelope /admin/invites', 'bell /admin/requests'],
      ['key /admin/keys', 'postcard /admin/site/outbox'],
    ])
  })

  it('are two halves with spaces on, the outbox in the site\'s, and a traveller\'s the same as mine', () => {
    expect(paths({
      part: 'space',
      settings: true,
      site: { outbox: true, travellers: true },
    })).toEqual([
      ['overview /admin', 'sliders /admin/space'],
      ['route /admin/trips', 'pin /admin/someday', 'house /admin/homes'],
      ['people /admin/guests', 'envelope /admin/invites', 'bell /admin/requests'],
      ['key /admin/keys'],
    ])
    expect(paths({
      part: 'space',
      settings: true,
      site: { outbox: false, travellers: false },
    }).at(-1)).toEqual(['key /admin/keys'])
    expect(paths({
      part: 'site',
      settings: true,
      site: { outbox: true, travellers: true },
    })).toEqual([
      ['overview /admin/site'],
      ['compass /admin/site/travellers'],
      ['postcard /admin/site/outbox', 'cog /admin/site/settings'],
    ])
  })
})
