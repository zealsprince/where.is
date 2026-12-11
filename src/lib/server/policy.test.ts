import type { Visibility } from '#lib/visibility.ts'
import type { Db } from './db/client.ts'
import type { Trip, User } from './db/schema.ts'
import type { Viewer } from './policy.ts'
import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { narrower, VISIBILITIES } from '#lib/visibility.ts'
import { consumeLoginToken, issueLoginToken } from './auth/login.ts'
import { destinations, homes, siteSettings, trips, users } from './db/schema.ts'
import { seed } from './db/seed.ts'
import { testDb, testGuest, testOwner, testTraveller } from './db/testing.ts'
import { canReadDestination, canReadTrip, canSeeHomesOf, destinationsReadableBy, homesReadableBy, setSpacesMode, spaceVisibilityOf, tripsReadableBy } from './policy.ts'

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

// A space's settings for its home and its Someday list, each value against everyone who might be reading. Unset is
// the site as it always was: home for guests, Someday for everyone
describe('a space\'s settings for its home and its Someday list', () => {
  let db: Db
  let owner: User
  let guest: User
  let traveller: User
  let theirGuest: User
  let stranger: User
  let signedUp: User

  const SETTINGS = [null, 'public', 'guests', 'private'] as const

  // Who each reader is, and the widest visibility that still reaches them on my space
  const readers = (): [string, Viewer, Visibility][] => [
    ['owner', owner, 'private'],
    ['my guest', guest, 'guests'],
    [
      'standing in as my guest',
      { ...owner, role: 'guest', standIn: true },
      'guests',
    ],
    ['a guest of another space', theirGuest, 'public'],
    ['a signed-in stranger', stranger, 'public'],
    ['signed up by themselves', signedUp, 'public'],
    ['signed out', null, 'public'],
  ]

  const reaches = (widest: Visibility, level: Visibility) => narrower(widest, level) === widest

  beforeAll(async () => {
    db = await testDb()
    owner = await testOwner(db)
    guest = await testGuest(db, owner.id, 'guest@example.com')
    traveller = await testTraveller(db, 'traveller@example.com', 'traveller')
    theirGuest = await testGuest(db, traveller.id, 'their-guest@example.com')
    ;[stranger] = await db.insert(users).values({ email: 'stranger@example.com' }).returning()

    // Made the way a sign-up link makes one, while sign-ups are open
    setSpacesMode('invite')
    await db.insert(siteSettings).values({ signUps: true })
    signedUp = (await consumeLoginToken(db, await issueLoginToken(db, 'signed-up@example.com', true)))!
    await db.delete(siteSettings)
    expect(signedUp.signedUpAt).not.toBeNull()

    await db.insert(destinations).values(VISIBILITIES.map(visibility => ({ ownerId: owner.id, name: visibility, visibility })))
    await db.insert(homes).values({ ownerId: owner.id, name: 'Calgary', since: '2024-01-01' })
  })

  beforeEach(() => setSpacesMode('invite'))
  afterEach(() => setSpacesMode('off'))

  it('shows each Someday place to the narrower of its own visibility and the space\'s, both ways agreeing', async () => {
    for (const setting of SETTINGS) {
      await db.update(users).set({ somedayVisibility: setting }).where(eq(users.id, owner.id))
      const ceiling = setting ?? 'public'

      for (const [who, viewer, widest] of readers()) {
        const listed = (await db.select({ name: destinations.name })
          .from(destinations)
          .where(destinationsReadableBy(viewer))
          .orderBy(asc(destinations.name)))
          .map(row => row.name)

        const one = []
        for (const place of await db.select().from(destinations).orderBy(asc(destinations.name))) {
          if (await canReadDestination(db, viewer, place))
            one.push(place.name)
        }

        const expected = VISIBILITIES.filter(own => reaches(widest, narrower(own, ceiling))).toSorted()
        expect([setting, who, listed]).toEqual([setting, who, expected])
        expect([setting, who, one]).toEqual([setting, who, listed])
      }
    }

    await db.update(users).set({ somedayVisibility: null }).where(eq(users.id, owner.id))
  })

  it('shows the home to whoever the space\'s setting reaches, both ways agreeing', async () => {
    for (const setting of SETTINGS) {
      await db.update(users).set({ homesVisibility: setting }).where(eq(users.id, owner.id))
      const level = setting ?? 'guests'

      for (const [who, viewer, widest] of readers()) {
        const listed = (await db.select({ name: homes.name }).from(homes).where(homesReadableBy(viewer))).length > 0
        const one = await canSeeHomesOf(db, viewer, owner.id)

        expect([setting, who, listed]).toEqual([
          setting,
          who,
          reaches(widest, level),
        ])
        expect([setting, who, one]).toEqual([setting, who, listed])
      }
    }

    await db.update(users).set({ homesVisibility: null }).where(eq(users.id, owner.id))
  })

  it('keeps one space\'s settings off another\'s things', async () => {
    await db.insert(destinations).values({ ownerId: traveller.id, name: 'theirs', visibility: 'public' })
    await db.update(users).set({ somedayVisibility: 'private', homesVisibility: 'private' }).where(eq(users.id, owner.id))

    const theirs = (await db.select({ name: destinations.name }).from(destinations).where(destinationsReadableBy(null))).map(row => row.name)
    expect(theirs).toEqual(['theirs'])
    expect(await spaceVisibilityOf(db, traveller.id)).toEqual({ homes: 'guests', someday: 'public' })

    await db.update(users).set({ somedayVisibility: null, homesVisibility: null }).where(eq(users.id, owner.id))
  })
})
