import type { Db } from './db/client.ts'
import type { Trip, User } from './db/schema.ts'
import type { Viewer } from './policy.ts'
import { asc } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { trips } from './db/schema.ts'
import { seed } from './db/seed.ts'
import { testDb, testGuest, testOwner } from './db/testing.ts'
import { canReadTrip, tripsReadableBy } from './policy.ts'

describe('visibility', () => {
  let db: Db
  let owner: User
  let guest: User

  beforeAll(async () => {
    db = await testDb()
    owner = await testOwner(db)
    guest = await testGuest(db, owner.id, 'guest@example.com')
    await seed(db, owner.id)
    await db.insert(trips).values([
      {
        ownerId: owner.id,
        slug: 'for-guests',
        title: 'Guests',
        startDate: '2026-06-01',
        visibility: 'guests',
      },
      {
        ownerId: owner.id,
        slug: 'just-me',
        title: 'Private',
        startDate: '2026-07-01',
        visibility: 'private',
      },
    ])
  })

  // The query and the yes or no for one row have to agree, so every list here is checked both ways
  async function slugs(viewer: Viewer) {
    const listed = (await db.select({ slug: trips.slug })
      .from(trips)
      .where(tripsReadableBy(viewer))
      .orderBy(asc(trips.slug)))
      .map(trip => trip.slug)

    const all: Trip[] = await db.select().from(trips).orderBy(asc(trips.slug))
    const one = []
    for (const trip of all) {
      if (await canReadTrip(db, viewer, trip))
        one.push(trip.slug)
    }
    expect(one).toEqual(listed)

    return listed
  }

  it('shows anonymous viewers only public trips', async () => {
    expect(await slugs(null)).toEqual(['portugal-2026'])
  })

  it('shows guests public and guest trips', async () => {
    expect(await slugs(guest)).toEqual(['for-guests', 'portugal-2026'])
  })

  it('shows the owner everything', async () => {
    expect(await slugs(owner)).toEqual(['for-guests', 'just-me', 'portugal-2026'])
  })

  it('shows the owner standing in as a guest what a guest sees', async () => {
    expect(await slugs({ ...owner, role: 'guest', standIn: true })).toEqual(['for-guests', 'portugal-2026'])
  })
})
