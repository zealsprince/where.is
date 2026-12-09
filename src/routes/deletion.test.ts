import type { User } from '#lib/server/db/schema.ts'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { db } from '#lib/server/db/index.ts'
import { trips, users } from '#lib/server/db/schema.ts'
import { testGuest, testOwner, testTraveller } from '#lib/server/db/testing.ts'
import { setSpacesMode } from '#lib/server/policy.ts'
import { createTrip } from '#lib/server/trips.ts'
import { GET as exportSpace } from './admin/export/+server.ts'
import { actions as travellerActions } from './admin/site/travellers/+page.server.ts'
import { actions as spaceActions } from './space/+page.server.ts'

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

// The two forms that delete a space and the download that exports one, posted the way a browser would. Me, A, with
// travellers Sam and Tia and a guest of mine

let a: User
let sam: User
let tia: User
let guest: User

type Run = (event: never) => unknown

async function post(action: Run, user: User, values: Record<string, string | number>) {
  const form = new FormData()
  for (const [name, value] of Object.entries(values))
    form.set(name, String(value))

  try {
    const result = await action({
      request: new Request('https://where.example/form', { method: 'POST', body: form }),
      params: {},
      url: new URL('https://where.example/form'),
      locals: { user, locale: 'en' },
    } as never) as { status?: number, data?: unknown } | undefined
    return result && typeof result.status === 'number'
      ? { status: result.status, data: result.data }
      : { status: 200, data: result }
  }
  catch (thrown) {
    const { status, location } = thrown as { status: number, location?: string }
    return { status, location }
  }
}

async function tripsOf(user: User) {
  return (await db.select({ id: trips.id }).from(trips).where(eq(trips.ownerId, user.id))).length
}

async function fresh(user: User) {
  return (await db.select().from(users).where(eq(users.id, user.id)))[0]
}

beforeAll(async () => {
  setSpacesMode('invite')
  a = await testOwner(db, 'owner@example.com')
  sam = await testTraveller(db, 'sam@example.com', 'sam')
  tia = await testTraveller(db, 'tia@example.com', 'tia')
  guest = await testGuest(db, a.id, 'guest@example.com')

  await createTrip(db, a, { title: 'Mine', startDate: '2026-01-01', visibility: 'public' })
  await createTrip(db, sam, { title: 'Sam in Oslo', startDate: '2026-02-01', visibility: 'public' })
  await createTrip(db, tia, { title: 'Tia in Rome', startDate: '2026-03-01', visibility: 'public' })
})

afterAll(() => setSpacesMode('off'))

describe('exporting from the admin', () => {
  it('downloads the space of whoever asks, and only theirs', async () => {
    const response = await exportSpace({
      locals: { user: sam, locale: 'en' },
    } as never)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-disposition')).toMatch(/^attachment; filename="where-is-sam-\d{4}-\d{2}-\d{2}\.json"$/)

    const body = await response.json() as { trips: { title: string }[] }
    expect(body.trips.map(trip => trip.title)).toEqual(['Sam in Oslo'])

    const mine = await (await exportSpace({
      locals: { user: a, locale: 'en' },
    } as never)).json() as { trips: { title: string }[] }
    expect(mine.trips.map(trip => trip.title)).toEqual(['Mine'])
  })

  it('isn\'t there for a guest', async () => {
    await expect(exportSpace({
      locals: { user: guest, locale: 'en' },
    } as never)).rejects.toMatchObject({ status: 404 })
  })
})

describe('a traveller\'s room for photos on the travellers page', () => {
  it('is mine to set and nobody else\'s', async () => {
    expect((await post(travellerActions.storageLimit as Run, sam, { id: sam.id, limit: '9 GB' })).status).toBe(404)
    expect((await fresh(sam)).storageLimit).toBeNull()

    expect((await post(travellerActions.storageLimit as Run, a, { id: sam.id, limit: '50 MB' })).status).toBe(200)
    expect((await fresh(sam)).storageLimit).toBe(50 * 1024 ** 2)
    expect((await post(travellerActions.storageLimit as Run, a, { id: sam.id, limit: 'lots' })).status).toBe(400)
    expect((await post(travellerActions.storageLimit as Run, a, { id: sam.id, limit: '' })).status).toBe(200)
    expect((await fresh(sam)).storageLimit).toBeNull()
  })
})

describe('deleting from the travellers page', () => {
  it('isn\'t open to a traveller, whose space they name', async () => {
    expect((await post(travellerActions.deleteSpace as Run, sam, { id: tia.id, handle: 'tia' })).status).toBe(404)
    expect((await post(travellerActions.deleteSpace as Run, sam, { id: sam.id, handle: 'sam' })).status).toBe(404)
    expect((await post(travellerActions.deleteSpace as Run, sam, { id: a.id, handle: '' })).status).toBe(404)
    expect(await tripsOf(tia)).toBe(1)
    expect(await tripsOf(sam)).toBe(1)
    expect(await tripsOf(a)).toBe(1)
  })

  it('won\'t take mine', async () => {
    expect((await post(travellerActions.deleteSpace as Run, a, { id: a.id, handle: '' })).status).toBe(404)
    expect(await tripsOf(a)).toBe(1)
  })

  it('wants the handle typed back', async () => {
    const wrong = await post(travellerActions.deleteSpace as Run, a, { id: tia.id, handle: 'sam' })
    expect(wrong.status).toBe(400)
    expect(await tripsOf(tia)).toBe(1)
  })

  it('deletes a traveller\'s space when I type it', async () => {
    const done = await post(travellerActions.deleteSpace as Run, a, { id: tia.id, handle: 'tia' })
    expect(done).toEqual({
      status: 200,
      data: { scope: 'deleted', deleted: 'tia' },
    })
    expect(await tripsOf(tia)).toBe(0)
    expect((await fresh(tia)).space).toBeNull()
    expect(await tripsOf(sam)).toBe(1)
    expect(await tripsOf(a)).toBe(1)
  })
})

describe('deleting from /space', () => {
  it('only ever deletes the traveller\'s own, whatever else the form names', async () => {
    const wrong = await post(spaceActions.delete as Run, sam, { id: a.id, handle: '' })
    expect(wrong.status).toBe(400)
    expect(await tripsOf(a)).toBe(1)
    expect(await tripsOf(sam)).toBe(1)

    const done = await post(spaceActions.delete as Run, sam, { id: a.id, handle: 'sam' })
    expect(done).toEqual({ status: 303, location: '/me' })
    expect(await tripsOf(sam)).toBe(0)
    expect(await tripsOf(a)).toBe(1)
  })

  it('isn\'t open to me or a guest', async () => {
    expect((await post(spaceActions.delete as Run, a, { handle: '' })).status).toBe(404)
    expect((await post(spaceActions.delete as Run, guest, { handle: '' })).status).toBe(404)
    expect(await tripsOf(a)).toBe(1)
  })
})
