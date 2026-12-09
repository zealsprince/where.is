import type { Db } from './db/client.ts'
import type { User } from './db/schema.ts'
import type { Viewer } from './policy.ts'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { asc, eq } from 'drizzle-orm'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApiKey } from './auth/apikeys.ts'
import { createInvite } from './auth/invites.ts'
import { upsertAccessRequest } from './auth/requests.ts'
import { addDayTrip, addDayTripPin } from './daytrips.ts'
import { accessRequests, apiKeys, dayTripPins, dayTrips, destinations, guests, homes, invites, journalEntries, legs, photos, stops, subscriptions, suggestions, tripMembers, trips, users } from './db/schema.ts'
import { testDb, testGuest, testOwner, testTraveller } from './db/testing.ts'
import { createDestination } from './destinations.ts'
import { spaceExport } from './export.ts'
import { createHome } from './homes.ts'
import { addLeg } from './legs.ts'
import { setMember } from './members.ts'
import { addPhoto } from './photos.ts'
import { canDeleteSpace, setSpacesMode, spacesDeletableBy } from './policy.ts'
import { deleteSpace } from './spaces.ts'
import { createLocalStorage } from './storage/client.ts'
import { follow } from './subscriptions.ts'
import { suggest } from './suggestions.ts'
import { addJournalEntry, addStop, createTrip, ValidationError } from './trips.ts'

// Deleting a space, the one write that reaches past its actor's own rows. Me, A, with two travellers, Sam and Tia, each
// with a full space. Every attempt here either takes exactly one space and nothing else, or changes nothing at all

let db: Db
let root: string
let a: User
let sam: User
let tia: User

const storage = () => createLocalStorage(root)

function png() {
  return sharp({
    create: {
      width: 60,
      height: 40,
      channels: 3,
      background: '#4a7',
    },
  }).png().toBuffer()
}

async function world(owner: User, name: string) {
  const trip = await createTrip(db, owner, { title: `${name} trip`, startDate: '2026-05-01', visibility: 'guests' })
  const stop = (await addStop(db, owner, trip.id, { name: `${name} stop`, lat: 41.15, lng: -8.61 }))!
  await addLeg(db, owner, trip.id, {
    segment: 'out',
    fromName: 'Home',
    fromLat: 53.08,
    fromLng: 8.81,
    toName: 'Porto',
    toLat: 41.15,
    toLng: -8.61,
  })
  const entry = (await addJournalEntry(db, owner, trip.id, { date: '2026-05-02', body: `${name} wrote this` }))!
  const day = (await addDayTrip(db, owner, stop.id, { title: `${name} day out` }))!
  await addDayTripPin(db, owner, day.id, { name: 'Pin', lat: 41.1, lng: -8.6 })
  const photo = (await addPhoto(db, owner, storage(), trip.id, { buffer: await png(), type: 'image/png', name: 'a.png' }, { caption: `${name} photo` }))!
  const place = await createDestination(db, owner, { name: `${name} place`, visibility: 'public' })
  await createHome(db, owner, {
    name: `${name} home`,
    lat: 51.05,
    lng: -114.07,
    since: '2024-01-01',
  })
  await createApiKey(db, owner.id, `${name} laptop`)
  await createInvite(db, owner.id, `${name} invite`)
  await upsertAccessRequest(db, owner.id, `knock-${name}@example.com`, null)
  const guest = await testGuest(db, owner.id, `guest-of-${name}@example.com`)
  await suggest(db, guest.id, owner.id, { place: `${name} Kyoto` })
  await follow(db, guest.id, trip.id)

  return {
    trip,
    stop,
    entry,
    photo,
    place,
    guest,
  }
}

// Every row in every table a space touches, and every file in storage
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
    tripMembers,
    subscriptions,
    users,
  }
  const rows: Record<string, unknown[]> = {}
  for (const [name, table] of Object.entries(tables))
    rows[name] = await db.select().from(table).orderBy(asc(table.id))
  return {
    rows,
    files: readdirSync(root, { recursive: true }).map(String).filter(path => path.includes('.')).sort(),
  }
}

async function fresh(user: User) {
  return (await db.select().from(users).where(eq(users.id, user.id)))[0]
}

let mine: Awaited<ReturnType<typeof world>>
let sams: Awaited<ReturnType<typeof world>>

beforeEach(async () => {
  db = await testDb()
  root = mkdtempSync(join(tmpdir(), 'deletion-'))
  setSpacesMode('invite')

  a = await testOwner(db, 'a@example.com')
  sam = await testTraveller(db, 'sam@example.com', 'sam')
  tia = await testTraveller(db, 'tia@example.com', 'tia')

  mine = await world(a, 'A')
  await world(tia, 'Tia')
  sams = await world(sam, 'Sam')

  // What Sam does as somebody else's guest is theirs as a guest, not their space's, and stays: they're my guest, an
  // editor on my trip with an entry on it, and they've put a place to me
  await db.insert(guests).values({ ownerId: a.id, guestId: sam.id })
  await setMember(db, a, mine.trip.id, sam.id, 'editor')
  await addJournalEntry(db, await fresh(sam), mine.trip.id, { date: '2026-05-03', body: 'Sam on my trip' })
  await suggest(db, sam.id, a.id, { place: 'From Sam' })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  setSpacesMode('off')
})

// Each attempt that has to be turned away leaves every row and every file as they were
async function refused(actor: Viewer, userId: number, typed: string) {
  const before = await everything()
  expect(await deleteSpace(db, actor as User, storage(), userId, typed)).toBeUndefined()
  expect(await everything()).toEqual(before)
}

describe('deleting a space', () => {
  it('takes everything in Sam\'s space and nothing of anyone else\'s', async () => {
    const before = await everything()
    const ofSam = (await db.select({ id: trips.id }).from(trips).where(eq(trips.ownerId, sam.id))).map(row => row.id)
    expect(ofSam).toHaveLength(1)

    const deleted = await deleteSpace(db, a, storage(), sam.id, '@sam')
    expect(deleted).toEqual({ id: sam.id, handle: 'sam', photos: 1 })

    const after = await everything()

    // Nothing of Sam's space is left
    expect(await db.select().from(trips).where(eq(trips.ownerId, sam.id))).toEqual([])
    expect(await db.select().from(destinations).where(eq(destinations.ownerId, sam.id))).toEqual([])
    expect(await db.select().from(homes).where(eq(homes.ownerId, sam.id))).toEqual([])
    expect(await db.select().from(guests).where(eq(guests.ownerId, sam.id))).toEqual([])
    expect(await db.select().from(invites).where(eq(invites.createdBy, sam.id))).toEqual([])
    expect(await db.select().from(accessRequests).where(eq(accessRequests.ownerId, sam.id))).toEqual([])
    expect(await db.select().from(suggestions).where(eq(suggestions.ownerId, sam.id))).toEqual([])
    expect(await db.select().from(apiKeys).where(eq(apiKeys.userId, sam.id))).toEqual([])
    expect(await db.select().from(photos).where(eq(photos.tripId, sams.trip.id))).toEqual([])
    expect(await db.select().from(stops).where(eq(stops.tripId, sams.trip.id))).toEqual([])
    expect(await db.select().from(subscriptions).where(eq(subscriptions.tripId, sams.trip.id))).toEqual([])
    expect(after.files).toEqual(before.files.filter(path => !path.includes(`photos/${sams.trip.id}/`)))
    expect(after.files.length).toBeLessThan(before.files.length)

    // Everything else is exactly as it was: each table is what it held before less the rows of Sam's space
    type Row = Record<string, unknown>
    const days = before.rows.dayTrips.filter(row => (row as Row).stopId === sams.stop.id).map(row => (row as Row).id)
    const onTrip = (row: Row) => row.tripId === sams.trip.id
    const ownedBySam = (row: Row) => row.ownerId === sam.id
    const inSpace: Record<string, (row: Row) => boolean> = {
      trips: ownedBySam,
      stops: onTrip,
      legs: onTrip,
      journalEntries: onTrip,
      photos: onTrip,
      dayTrips: row => row.stopId === sams.stop.id,
      dayTripPins: row => days.includes(row.dayTripId),
      destinations: ownedBySam,
      homes: ownedBySam,
      accessRequests: ownedBySam,
      suggestions: ownedBySam,
      invites: row => row.createdBy === sam.id,
      apiKeys: row => row.userId === sam.id,
      guests: ownedBySam,
      tripMembers: onTrip,
      subscriptions: onTrip,
      users: () => false,
    }
    for (const [name, rows] of Object.entries(before.rows)) {
      const left = rows.filter(row => !inSpace[name](row as Row))
      expect(after.rows[name], name).toEqual(name === 'users'
        ? left.map(row => (row as Row).id === sam.id
            ? { ...row as Row, space: null }
            : row)
        : left)
    }

    // Sam is an ordinary guest of mine again, handle kept, with what they did as my guest
    const now = await fresh(sam)
    expect(now).toMatchObject({ role: 'guest', handle: 'sam', space: null })
    expect(await db.select().from(guests).where(eq(guests.guestId, sam.id))).toHaveLength(1)
    expect((await db.select().from(journalEntries).where(eq(journalEntries.addedBy, sam.id))).map(row => row.body)).toEqual(['Sam on my trip'])
    expect((await db.select().from(suggestions).where(eq(suggestions.userId, sam.id))).map(row => row.place)).toEqual(['From Sam'])
    expect(await db.select().from(tripMembers).where(eq(tripMembers.userId, sam.id))).toHaveLength(1)

    // Their guests' accounts stay too, they only stop being Sam's guests
    expect(await fresh(sams.guest)).toBeDefined()
  })

  it('lets Sam delete their own the same way', async () => {
    const deleted = await deleteSpace(db, sam, storage(), sam.id, 'sam')
    expect(deleted?.handle).toBe('sam')
    expect(await db.select().from(trips).where(eq(trips.ownerId, sam.id))).toEqual([])
    expect((await fresh(sam)).space).toBeNull()
  })

  it('wants the handle typed back, and changes nothing when it isn\'t', async () => {
    const before = await everything()
    await expect(deleteSpace(db, a, storage(), sam.id, 'tia')).rejects.toThrow(ValidationError)
    await expect(deleteSpace(db, a, storage(), sam.id, '')).rejects.toThrow(ValidationError)
    expect(await everything()).toEqual(before)
  })

  it('never deletes mine, whoever asks and whatever they type', async () => {
    await refused(a, a.id, '')
    await refused(a, a.id, 'a@example.com')
    await refused(sam, a.id, '')
    await refused(sam, a.id, 'sam')
  })

  it('never lets a traveller delete another traveller\'s', async () => {
    await refused(sam, tia.id, 'tia')
    await refused(tia, sam.id, 'sam')
  })

  it('turns away a guest, a stand-in, nobody, and me while spaces are off', async () => {
    await refused(sams.guest, sam.id, 'sam')
    await refused(mine.guest, sam.id, 'sam')
    await refused({ ...a, role: 'guest', standIn: true }, sam.id, 'sam')
    await refused(null, sam.id, 'sam')

    setSpacesMode('off')
    await refused(a, sam.id, 'sam')
    await refused(sam, sam.id, 'sam')
  })

  it('lets me delete a space I took away, and not one that was only asked for', async () => {
    await db.update(users).set({ space: 'closed' }).where(eq(users.id, sam.id))
    const closed = await fresh(sam)
    await refused(closed, sam.id, 'sam')
    expect((await deleteSpace(db, a, storage(), sam.id, 'sam'))?.handle).toBe('sam')

    await db.update(users).set({ space: 'requested' }).where(eq(users.id, tia.id))
    await refused(a, tia.id, 'tia')
  })

  it('agrees with itself on who may delete whose', async () => {
    const people = [a, sam, tia, mine.guest, sams.guest]
    const viewers = [
      null,
      ...people,
      { ...a, role: 'guest' as const, standIn: true },
    ]

    for (const mode of ['off', 'invite'] as const) {
      setSpacesMode(mode)
      for (const viewer of viewers) {
        const listed = new Set((await db.select({ id: users.id }).from(users).where(spacesDeletableBy(viewer))).map(row => row.id))
        for (const target of people)
          expect(canDeleteSpace(viewer, target), `${mode}: ${viewer?.email ?? 'anonymous'} on ${target.email}`).toBe(listed.has(target.id))
      }
    }
  })
})

describe('exporting a space', () => {
  it('holds everything in Sam\'s space and nothing of anyone else\'s', async () => {
    const out = (await spaceExport(db, sam))!

    expect(out.space).toBe('@sam')
    expect(out.trips.map(trip => trip.title)).toEqual(['Sam trip'])
    const [trip] = out.trips
    expect(trip.stops.map(stop => stop.name)).toEqual(['Sam stop'])
    expect(trip.stops[0].dayTrips.map(day => [
      day.title,
      day.pins.map(pin => pin.name),
    ])).toEqual([
      [
        'Sam day out',
        ['Pin'],
      ],
    ])
    expect(trip.legs).toHaveLength(1)
    expect(trip.entries.map(entry => entry.body)).toEqual(['Sam wrote this'])
    expect(trip.photos.map(photo => photo.caption)).toEqual(['Sam photo'])
    expect(trip.photos[0].exif).toMatchObject({
      bytes: expect.any(Number),
    })
    expect(out.someday.map(place => place.name)).toEqual(['Sam place'])
    expect(out.homes.map(home => home.name)).toEqual(['Sam home'])

    const text = JSON.stringify(out)
    expect(text).not.toContain('A trip')
    expect(text).not.toContain('Tia')
    expect(text).not.toContain('Sam on my trip')
  })

  it('holds mine for me, without the travellers\'', async () => {
    const out = (await spaceExport(db, a))!
    expect(out.space).toBeNull()
    expect(out.trips.map(trip => trip.title)).toEqual(['A trip'])

    // An editor's entry on my trip is in my trip
    expect(out.trips[0].entries.map(entry => entry.body).sort()).toEqual(['A wrote this', 'Sam on my trip'])
    expect(JSON.stringify(out)).not.toMatch(/Sam trip|Tia trip|Sam place|Tia place/)
  })

  it('has nothing for someone who can\'t keep anything', async () => {
    expect(await spaceExport(db, mine.guest)).toBeUndefined()

    setSpacesMode('off')
    expect(await spaceExport(db, sam)).toBeUndefined()
  })
})
