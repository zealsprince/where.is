import type { RequestEvent } from '@sveltejs/kit'
import { Buffer } from 'node:buffer'
import { rmSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { ensureOwner } from '#lib/server/auth/owner.ts'
import { db } from '#lib/server/db/index.ts'
import { guests, photos, trips, users } from '#lib/server/db/schema.ts'
import { photoKey } from '#lib/server/photos.ts'
import { storage } from '#lib/server/storage/index.ts'
import { GET } from './[id]/[variant]/+server.ts'

const root = vi.hoisted(() => `${process.env.TMPDIR ?? '/tmp'}/where-photo-route-${process.pid}`)

vi.mock('#lib/server/db/index.ts', async () => (await import('#lib/server/db/testing.ts')).testDbModule())
vi.mock('$app/env/private', () => ({
  OWNER_EMAIL: 'owner@example.com',
  ORIGIN: 'https://where.example',
  PHOTOS_DIR: root,
  S3_BUCKET: undefined,
}))

type Reader = typeof users.$inferSelect | null

let owner: Reader
let guest: Reader

// A photo row with a file behind it, so a 404 can only mean the reader was turned away
async function photo(tripId: number, visibility: 'guests' | 'private' | null, position: number) {
  const [row] = await db.insert(photos).values({
    tripId,
    position,
    width: 4,
    height: 3,
    visibility,
  }).returning()
  await storage.put(photoKey(row, 'thumb'), Buffer.from('webp'), 'image/webp')
  return row.id
}

async function status(id: number, user: Reader) {
  const event = {
    params: {
      id: String(id),
      variant: 'thumb',
    },
    locals: { user, locale: 'en' },
  } as unknown as RequestEvent

  try {
    return (await GET(event as never)).status
  }
  catch (thrown) {
    return (thrown as { status: number }).status
  }
}

beforeAll(async () => {
  owner = await ensureOwner(db, 'owner@example.com')
  guest = (await db.insert(users).values({ email: 'guest@example.com' }).returning())[0]
  await db.insert(guests).values({ ownerId: owner.id, guestId: guest.id })
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('fetching a photo by id', () => {
  it('goes by the photo\'s own visibility on a trip anyone can see', async () => {
    const [trip] = await db.insert(trips).values({
      ownerId: owner!.id,
      slug: 'open',
      title: 'Open',
      startDate: '2026-05-01',
      visibility: 'public',
    }).returning()
    const open = await photo(trip.id, null, 1)
    const guests = await photo(trip.id, 'guests', 2)
    const mine = await photo(trip.id, 'private', 3)

    expect(await Promise.all([open, guests, mine].map(id => status(id, null)))).toEqual([200, 404, 404])
    expect(await Promise.all([open, guests, mine].map(id => status(id, guest)))).toEqual([200, 200, 404])
    expect(await Promise.all([open, guests, mine].map(id => status(id, owner)))).toEqual([200, 200, 200])
  })

  it('still turns away whoever can\'t see the trip', async () => {
    const [trip] = await db.insert(trips).values({
      ownerId: owner!.id,
      slug: 'ours',
      title: 'Ours',
      startDate: '2026-06-01',
      visibility: 'guests',
    }).returning()
    const open = await photo(trip.id, null, 1)

    expect(await status(open, null)).toBe(404)
    expect(await status(open, guest)).toBe(200)
  })

  it('knows nothing of ids and sizes that don\'t exist', async () => {
    expect(await status(9999, owner)).toBe(404)
  })
})
