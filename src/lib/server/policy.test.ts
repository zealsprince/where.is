import type { Db } from './db/client.ts'
import type { Trip, User } from './db/schema.ts'
import type { Viewer } from './policy.ts'
import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { trips, users } from './db/schema.ts'
import { seed } from './db/seed.ts'
import { testDb, testGuest, testOwner } from './db/testing.ts'
import { canReadTrip, setSpacesMode, tripsReadableBy } from './policy.ts'

// The query and the yes or no for one row have to agree, so every list here is checked both ways
async function readable(db: Db, viewer: Viewer) {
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

  const slugs = (viewer: Viewer) => readable(db, viewer)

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

describe('visibility across spaces', () => {
  let db: Db
  let owner: User
  let traveller: User
  let theirGuest: User

  beforeAll(async () => {
    db = await testDb()
    owner = await testOwner(db)
    traveller = await testGuest(db, owner.id, 'traveller@example.com')
    theirGuest = await testGuest(db, traveller.id, 'their-guest@example.com')
    ;[traveller] = await db.update(users).set({ handle: 'traveller', space: 'active' }).where(eq(users.id, traveller.id)).returning()
    await db.insert(trips).values([
      {
        ownerId: owner.id,
        slug: 'mine',
        title: 'Mine',
        startDate: '2026-01-01',
        visibility: 'public',
      },
      {
        ownerId: traveller.id,
        slug: 'theirs-open',
        title: 'Open',
        startDate: '2026-02-01',
        visibility: 'public',
      },
      {
        ownerId: traveller.id,
        slug: 'theirs-guests',
        title: 'Guests',
        startDate: '2026-03-01',
        visibility: 'guests',
      },
      {
        ownerId: traveller.id,
        slug: 'theirs-private',
        title: 'Private',
        startDate: '2026-04-01',
        visibility: 'private',
      },
    ])
  })

  afterEach(() => setSpacesMode('off'))

  it('opens a traveller\'s trips to them and their guests while spaces are on', async () => {
    setSpacesMode('invite')
    expect(await readable(db, null)).toEqual(['mine', 'theirs-open'])
    expect(await readable(db, traveller)).toEqual([
      'mine',
      'theirs-guests',
      'theirs-open',
      'theirs-private',
    ])
    expect(await readable(db, theirGuest)).toEqual(['mine', 'theirs-guests', 'theirs-open'])
  })

  it('shuts all of it, public trips too, while spaces are off', async () => {
    expect(await readable(db, null)).toEqual(['mine'])
    expect(await readable(db, traveller)).toEqual(['mine'])
    expect(await readable(db, theirGuest)).toEqual(['mine'])
  })

  it('shuts a space that was taken away', async () => {
    setSpacesMode('open')
    const [closed] = await db.update(users).set({ space: 'closed' }).where(eq(users.id, traveller.id)).returning()
    expect(await readable(db, null)).toEqual(['mine'])
    expect(await readable(db, closed)).toEqual(['mine'])
    await db.update(users).set({ space: 'active' }).where(eq(users.id, traveller.id))
  })
})
