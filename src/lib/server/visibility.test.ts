import type { Db } from './db/client.ts'
import { beforeAll, describe, expect, it } from 'vitest'
import { trips } from './db/schema.ts'
import { seed } from './db/seed.ts'
import { testDb } from './db/testing.ts'
import { tripVisibleTo, visibleVisibilities } from './visibility.ts'

describe('visibility', () => {
  let db: Db

  beforeAll(async () => {
    db = await testDb()
    await seed(db)
    await db.insert(trips).values([
      {
        slug: 'for-guests',
        title: 'Guests',
        startDate: '2026-06-01',
        visibility: 'guests',
      },
      {
        slug: 'just-me',
        title: 'Private',
        startDate: '2026-07-01',
        visibility: 'private',
      },
    ])
  })

  const slugs = async (role: 'owner' | 'guest' | null) =>
    (await db.select({ slug: trips.slug })
      .from(trips)
      .where(tripVisibleTo(role
        ? { role }
        : null))
      .orderBy(trips.slug))
      .map(trip => trip.slug)

  it('shows anonymous viewers only public trips', async () => {
    expect(visibleVisibilities(null)).toEqual(['public'])
    expect(await slugs(null)).toEqual(['portugal-2026'])
  })

  it('shows guests public and guest trips', async () => {
    expect(await slugs('guest')).toEqual(['for-guests', 'portugal-2026'])
  })

  it('shows the owner everything', async () => {
    expect(await slugs('owner')).toEqual(['for-guests', 'just-me', 'portugal-2026'])
  })
})
