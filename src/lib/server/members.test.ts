import type { Db } from './db/client.ts'
import type { Photo, User } from './db/schema.ts'
import type { Viewer } from './policy.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, asc, eq } from 'drizzle-orm'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApiKey, revokeApiKey } from './auth/apikeys.ts'
import { removeGuest, renameGuest } from './auth/guests.ts'
import { createInvite } from './auth/invites.ts'
import { addJournalEntryCommand, addPhotosCommand, setStretchCommand, updateTripCommand } from './commands.ts'
import { addDayTrip, addDayTripPin, deleteDayTripPin, updateDayTrip, updateDayTripPin } from './daytrips.ts'
import { apiKeys, dayTripPins, dayTrips, destinations, guests, homes, invites, journalEntries, legs, notifications, photos, stops, tripMembers, trips, users } from './db/schema.ts'
import { testDb, testGuest, testOwner, testTraveller } from './db/testing.ts'
import { createDestination, deleteDestination, planDestination, updateDestination } from './destinations.ts'
import { createHome, deleteHome, updateHome } from './homes.ts'
import { addLeg, deleteLeg, replaceStretch, setLegRoute, updateLeg } from './legs.ts'
import { leaveTrip, listMembers, namesOn, removeMember, setMember, taggable, tripsOn } from './members.ts'
import { processOutbox } from './notifications.ts'
import { addPhoto, assignEntryPhotos, deletePhoto, movePhoto, placePhotos, replacePhoto, updatePhoto } from './photos.ts'
import { apiKeysEditableBy, canContributeTo, canDeleteTrip, canEditAdditions, canEditTrip, canReadPhoto, canReadTrip, entriesEditableBy, guestsEditableBy, invitesEditableBy, photosEditableBy, photosReadableBy, setSpacesMode, takesLargeBodies, tripsContributableBy, tripsDeletableBy, tripsEditableBy, tripsOwnedBy, tripsReadableBy } from './policy.ts'
import { createLocalStorage } from './storage/client.ts'
import { followEverything } from './subscriptions.ts'
import { addJournalEntry, addStop, createTrip, deleteJournalEntry, deleteStop, deleteTrip, moveStop, ownTrip, updateJournalEntry, updateStop, updateTrip } from './trips.ts'

// On here, so a postcard about being put on a trip has somewhere to go
vi.mock('#lib/postcards.ts', () => ({ POSTCARDS: true }))
vi.mock('$app/env/private', () => ({
  ORIGIN: 'https://where.example',
  OWNER_EMAIL: 'owner@example.com',
  RESEND_API_KEY: undefined,
  ORS_API_KEY: undefined,
  EMAIL_FROM: 'test@example.com',
}))

// I put two of my guests on a private trip: one who was there, and one who was there and writes with me. A third guest
// of mine is on nothing, and B is a second owner made by hand. Being on one trip has to give nothing anywhere else

let db: Db
let root: string
let a: User
let b: User
let companion: User
let editor: User
let stranger: User
let guestOfB: User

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

async function file(name = 'a.png') {
  return { buffer: await png(), type: 'image/png', name }
}

// A photo that says where it was taken, for the tests on who may take that out
async function placed(name = 'placed.jpg') {
  const buffer = await sharp({
    create: {
      width: 60,
      height: 40,
      channels: 3,
      background: '#47a',
    },
  })
    .withExif({
      IFD0: { Make: 'Apple' },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '41/1 8/1 5856/100',
        GPSLongitudeRef: 'W',
        GPSLongitude: '8/1 36/1 3960/100',
      },
    })
    .jpeg()
    .toBuffer()
  return { buffer, type: 'image/jpeg', name }
}

// Nobody but who may edit a photo can take out or rewrite what its camera said
async function cameraKept(actor: User, photo: Photo) {
  await nothingThere(() => updatePhoto(db, actor, photo.id, { caption: photo.caption, visibility: '' }, { clear: 'camera' }))
  await nothingThere(() => updatePhoto(db, actor, photo.id, { caption: photo.caption, visibility: '' }, { lat: '0.5', lng: '0.5', takenAt: '' }))

  const [row] = await db.select({ exif: photos.exif }).from(photos).where(eq(photos.id, photo.id))
  expect(row.exif).toMatchObject({ make: 'Apple', lat: photo.exif?.lat, lng: photo.exif?.lng })
}

async function world(owner: User, name: string, visibility: 'public' | 'guests' | 'private') {
  const trip = await createTrip(db, owner, { title: `${name} trip`, startDate: '2026-05-01', visibility })
  const stop = (await addStop(db, owner, trip.id, { name: `${name} stop`, lat: 41.15, lng: -8.61 }))!
  const next = (await addStop(db, owner, trip.id, { name: `${name} next`, lat: 38.72, lng: -9.14 }))!
  const leg = (await addLeg(db, owner, trip.id, {
    segment: 'arrive',
    stopId: next.id,
    fromName: 'Porto',
    fromLat: 41.15,
    fromLng: -8.61,
    toName: 'Lisbon',
    toLat: 38.72,
    toLng: -9.14,
  }))!
  const entry = (await addJournalEntry(db, owner, trip.id, { date: '2026-05-02', body: `${name} wrote this` }))!
  const dayTrip = (await addDayTrip(db, owner, stop.id, { title: `${name} day out` }))!
  const pin = (await addDayTripPin(db, owner, dayTrip.id, { name: 'Pin', lat: 41.1, lng: -8.6 }))!
  const photo = (await addPhoto(db, owner, storage(), trip.id, await placed()))!
  const held = (await addPhoto(db, owner, storage(), trip.id, await file('b.png'), { visibility: 'private' }))!

  return {
    trip,
    stop,
    next,
    leg,
    entry,
    dayTrip,
    pin,
    photo,
    held,
  }
}

type World = Awaited<ReturnType<typeof world>>

let mine: World
let elsewhere: World
let theirs: World

beforeEach(async () => {
  db = await testDb()
  root = mkdtempSync(join(tmpdir(), 'members-'))

  a = await testOwner(db, 'a@example.com')
  b = await testOwner(db, 'b@example.com')
  companion = await testGuest(db, a.id, 'companion@example.com')
  editor = await testGuest(db, a.id, 'editor@example.com')
  stranger = await testGuest(db, a.id, 'stranger@example.com')
  guestOfB = await testGuest(db, b.id, 'guest-b@example.com')
  await db.update(users).set({ name: 'Sam' }).where(eq(users.id, editor.id))

  mine = await world(a, 'A', 'private')
  elsewhere = await world(a, 'A other', 'private')
  theirs = await world(b, 'B', 'private')

  await setMember(db, a, mine.trip.id, companion.id, 'companion')
  await setMember(db, a, mine.trip.id, editor.id, 'editor')
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  setSpacesMode('off')
})

async function everything() {
  const tables = {
    trips,
    stops,
    legs,
    journalEntries,
    photos,
    dayTrips,
    dayTripPins,
    guests,
    tripMembers,
  }
  const rows: Record<string, unknown[]> = {}
  for (const [name, table] of Object.entries(tables))
    rows[name] = await db.select().from(table).orderBy(asc(table.id))
  return rows
}

// A refused write looks like a record that isn't there: no row back, or false
async function nothingThere(run: () => Promise<unknown>) {
  expect([undefined, null, false], String(run)).toContain(await run())
}

const ends = {
  fromName: 'X',
  fromLat: 1,
  fromLng: 1,
  toName: 'Y',
  toLat: 2,
  toLng: 2,
}

// Every write that adds to a trip or changes what's on it, none of them the trip's own settings
async function contentWrites(actor: User, t: World) {
  await nothingThere(() => addStop(db, actor, t.trip.id, { name: 'Planted' }))
  await nothingThere(() => updateStop(db, actor, t.stop.id, { name: 'Renamed' }))
  await nothingThere(() => moveStop(db, actor, t.next.id, 'up'))
  await nothingThere(() => addLeg(db, actor, t.trip.id, { segment: 'out', ...ends }))
  await nothingThere(() => addLeg(db, actor, t.trip.id, { segment: 'day', dayTripId: t.dayTrip.id, ...ends }))
  await nothingThere(() => replaceStretch(db, actor, t.trip.id, 'day', t.dayTrip.id, [ends]))
  await nothingThere(() => updateLeg(db, actor, t.leg.id, {
    segment: 'arrive',
    stopId: String(t.next.id),
    ...ends,
  }))
  await nothingThere(() => addDayTrip(db, actor, t.stop.id, { title: 'Planted' }))
  await nothingThere(() => updateDayTrip(db, actor, t.dayTrip.id, { title: 'Renamed' }))
  await nothingThere(() => addDayTripPin(db, actor, t.dayTrip.id, { name: 'Planted', lat: 1, lng: 1 }))
  await nothingThere(() => updateDayTripPin(db, actor, t.pin.id, { name: 'Moved', lat: 1, lng: 1 }))
  await nothingThere(() => addJournalEntry(db, actor, t.trip.id, { date: '2026-05-03', body: 'Planted' }))
  await nothingThere(async () => addPhoto(db, actor, storage(), t.trip.id, await file('c.png')))
  await ownersOnly(actor, t)
  await nothingThere(() => deleteDayTripPin(db, actor, t.pin.id))
  await nothingThere(() => deleteLeg(db, actor, t.leg.id))
  await nothingThere(() => deleteStop(db, actor, t.stop.id))
}

// What's the owner's alone on a trip: its settings, its members, and the entries and photos they put there
async function ownersOnly(actor: User, t: World) {
  await nothingThere(() => updateTrip(db, actor, t.trip.id, { title: 'Mine now', startDate: '2026-05-01', visibility: 'public' }))
  await nothingThere(() => updateTripCommand(db, actor, t.trip.id, { title: 'Mine now', startDate: '2026-05-01', visibility: 'public' }, { notify: false }))
  await nothingThere(() => deleteTrip(db, actor, t.trip.id))
  await nothingThere(() => setMember(db, actor, t.trip.id, stranger.id, 'editor'))
  await nothingThere(() => setMember(db, actor, t.trip.id, companion.id, 'editor'))
  await nothingThere(() => removeMember(db, actor, t.trip.id, companion.id))
  await nothingThere(() => updateJournalEntry(db, actor, t.entry.id, { date: '2026-05-03', body: 'Rewritten' }))
  await nothingThere(() => deleteJournalEntry(db, actor, t.entry.id))
  await nothingThere(() => updatePhoto(db, actor, t.photo.id, { caption: 'Mine now', visibility: '' }))
  await cameraKept(actor, t.photo)
  await nothingThere(async () => replacePhoto(db, actor, storage(), t.photo.id, await file('d.png')))
  await nothingThere(() => movePhoto(db, actor, t.held.id, 'up'))
  await nothingThere(() => placePhotos(db, actor, t.trip.id, [t.held.id], { before: null }))
  await nothingThere(() => deletePhoto(db, actor, storage(), t.photo.id))
  await assignEntryPhotos(db, actor, t.trip.id, t.entry.id, [t.photo.id])
}

describe('a companion', () => {
  it('reads the private trip they were on and its open photos, never the ones held back to me', async () => {
    expect(await canReadTrip(db, companion, mine.trip)).toBe(true)
    expect((await db.select({ id: trips.id }).from(trips).where(tripsReadableBy(companion))).map(row => row.id)).toEqual([mine.trip.id])

    const shown = await db.select({ id: photos.id }).from(photos).where(and(eq(photos.tripId, mine.trip.id), photosReadableBy(companion)))
    expect(shown.map(row => row.id)).toEqual([mine.photo.id])
  })

  it('writes nothing on it', async () => {
    const before = await everything()

    expect(await canContributeTo(db, companion, mine.trip)).toBe(false)
    await contentWrites(companion, mine)

    expect(await everything()).toEqual(before)
  })
})

describe('an editor', () => {
  it('adds and changes stops, legs, day trips, pins, entries and photos on the trip', async () => {
    const stop = await addStop(db, editor, mine.trip.id, { name: 'Sintra' })
    expect(stop).toMatchObject({ name: 'Sintra' })
    expect(await updateStop(db, editor, mine.stop.id, { name: 'Porto again' })).toMatchObject({ name: 'Porto again' })
    expect(await moveStop(db, editor, mine.next.id, 'up')).toBe(true)

    expect(await addLeg(db, editor, mine.trip.id, { segment: 'out', ...ends })).toBeDefined()
    expect(await updateLeg(db, editor, mine.leg.id, {
      segment: 'arrive',
      stopId: String(mine.next.id),
      ...ends,
      label: 'IC 501',
    })).toMatchObject({ label: 'IC 501' })

    expect(await addDayTrip(db, editor, mine.stop.id, { title: 'Douro' })).toMatchObject({ title: 'Douro' })
    expect(await updateDayTrip(db, editor, mine.dayTrip.id, { title: 'Douro valley' })).toMatchObject({ title: 'Douro valley' })
    expect(await addDayTripPin(db, editor, mine.dayTrip.id, { name: 'Pinhão', lat: 41.19, lng: -7.54 })).toBeDefined()
    expect(await replaceStretch(db, editor, mine.trip.id, 'day', mine.dayTrip.id, [ends])).toMatchObject([
      { segment: 'day', dayTripId: mine.dayTrip.id },
    ])
    expect(await updateDayTripPin(db, editor, mine.pin.id, { name: 'Moved', lat: 1, lng: 1 })).toMatchObject({ name: 'Moved' })

    const entry = (await addJournalEntry(db, editor, mine.trip.id, { date: '2026-05-03', body: 'Sam wrote this' }))!
    expect(entry.addedBy).toBe(editor.id)
    expect(await updateJournalEntry(db, editor, entry.id, { date: '2026-05-03', body: 'Sam rewrote this' })).toMatchObject({ body: 'Sam rewrote this' })

    const photo = (await addPhoto(db, editor, storage(), mine.trip.id, await file('e.png'), { visibility: 'private' }))!
    expect(photo.addedBy).toBe(editor.id)
    expect(await updatePhoto(db, editor, photo.id, { caption: 'Mine', visibility: 'private' })).toMatchObject({ caption: 'Mine' })
    // Their own photo's details are theirs to clear
    expect((await updatePhoto(db, editor, photo.id, { caption: 'Mine', visibility: 'private' }, { clear: 'camera' }))?.exif).toEqual({
      width: 60,
      height: 40,
      format: 'png',
      bytes: expect.any(Number),
    })

    // Held back to the owner, it still shows to whoever put it up
    expect(await canReadPhoto(db, editor, mine.trip, photo)).toBe(true)
    expect(await canReadPhoto(db, companion, mine.trip, photo)).toBe(false)

    // Their photos go with their entries, and never take mine along, in place or in order
    const [before] = await db.select({ position: photos.position }).from(photos).where(eq(photos.id, mine.photo.id))
    await assignEntryPhotos(db, editor, mine.trip.id, entry.id, [mine.photo.id, photo.id])
    const [moved] = await db.select({ entryId: photos.entryId }).from(photos).where(eq(photos.id, photo.id))
    const [kept] = await db.select({ entryId: photos.entryId, position: photos.position }).from(photos).where(eq(photos.id, mine.photo.id))
    expect(moved.entryId).toBe(entry.id)
    expect(kept).toEqual({ entryId: null, position: before.position })

    // Their own photo slots in ahead of mine, which stays off the entry
    expect(await placePhotos(db, editor, mine.trip.id, [photo.id], { before: mine.photo.id, entryId: null })).toBe(true)
    const order = await db.select({ id: photos.id, entryId: photos.entryId }).from(photos).where(eq(photos.tripId, mine.trip.id)).orderBy(asc(photos.position))
    expect(order.findIndex(row => row.id === photo.id)).toBe(order.findIndex(row => row.id === mine.photo.id) - 1)
    expect(order.find(row => row.id === photo.id)?.entryId).toBeNull()
    expect(order.find(row => row.id === mine.photo.id)?.entryId).toBeNull()

    expect(await deletePhoto(db, editor, storage(), photo.id)).toBe(true)
    expect(await deleteJournalEntry(db, editor, entry.id)).toBe(true)
    expect(await deleteStop(db, editor, stop!.id)).toBe(true)
  })

  it('touches none of the trip\'s settings, members, or my entries and photos', async () => {
    const before = await everything()

    expect(await canEditTrip(db, editor, mine.trip)).toBe(false)
    expect(await canDeleteTrip(db, editor, mine.trip)).toBe(false)
    await ownersOnly(editor, mine)

    expect(await everything()).toEqual(before)
  })

  it('leaves alone what another editor added', async () => {
    const other = await testGuest(db, a.id, 'other@example.com')
    await setMember(db, a, mine.trip.id, other.id, 'editor')
    const entry = (await addJournalEntry(db, other, mine.trip.id, { date: '2026-05-04', body: 'Theirs' }))!
    const photo = (await addPhoto(db, other, storage(), mine.trip.id, await placed('f.jpg')))!
    const before = await everything()

    await nothingThere(() => updateJournalEntry(db, editor, entry.id, { date: '2026-05-04', body: 'Mine now' }))
    await nothingThere(() => deleteJournalEntry(db, editor, entry.id))
    await nothingThere(() => updatePhoto(db, editor, photo.id, { caption: 'Mine now', visibility: '' }))
    await cameraKept(editor, photo)
    await nothingThere(() => deletePhoto(db, editor, storage(), photo.id))

    expect(await everything()).toEqual(before)
  })

  it('gets the large body limit only for an upload to the trip they edit', async () => {
    expect(await takesLargeBodies(db, editor, { tripSlug: mine.trip.slug })).toBe(true)
    // The same slug in another space is another trip
    expect(await takesLargeBodies(db, editor, { space: '@someone', tripSlug: mine.trip.slug })).toBe(false)
    expect(await takesLargeBodies(db, editor, { tripSlug: elsewhere.trip.slug })).toBe(false)
    expect(await takesLargeBodies(db, editor, { tripSlug: theirs.trip.slug })).toBe(false)
    expect(await takesLargeBodies(db, editor)).toBe(false)
    expect(await takesLargeBodies(db, companion, { tripSlug: mine.trip.slug })).toBe(false)
    expect(await takesLargeBodies(db, null, { tripSlug: mine.trip.slug })).toBe(false)
    expect(await takesLargeBodies(db, a)).toBe(true)
  })
})

describe('being on one trip', () => {
  it('gives nothing on my other trips or on another owner\'s', async () => {
    for (const member of [companion, editor]) {
      expect(await canReadTrip(db, member, elsewhere.trip)).toBe(false)
      expect(await canReadTrip(db, member, theirs.trip)).toBe(false)
    }

    const before = await everything()

    for (const t of [elsewhere, theirs])
      await contentWrites(editor, t)

    // What they add to their own trip only ever names stops of that trip
    await expect(addJournalEntry(db, editor, mine.trip.id, {
      date: '2026-05-03',
      body: 'x',
      stopId: String(elsewhere.stop.id),
    })).rejects.toThrow()

    expect(await everything()).toEqual(before)
  })

  it('lays out no day trip\'s steps anywhere else, and names no day trip from there on the trip they edit', async () => {
    const step = (dayTripId: number) => ({ segment: 'day', dayTripId, ...ends })
    const elsewhereStep = (await addLeg(db, a, elsewhere.trip.id, step(elsewhere.dayTrip.id)))!
    const theirStep = (await addLeg(db, b, theirs.trip.id, step(theirs.dayTrip.id)))!
    const before = await everything()

    for (const t of [elsewhere, theirs]) {
      await expect(setStretchCommand(db, editor, t.trip.id, {
        segment: 'day',
        dayTripId: String(t.dayTrip.id),
        places: [
          { name: 'X', lat: 1, lng: 1 },
          { name: 'Y', lat: 2, lng: 2 },
        ],
        legs: [
          {
            id: null,
            mode: 'road',
            label: '',
            date: '',
            via: [],
          },
        ],
      }, {
        route: async () => null,
      })).rejects.toMatchObject({ key: 'errors.invalidStop' })
    }

    for (const leg of [elsewhereStep, theirStep]) {
      await nothingThere(() => updateLeg(db, editor, leg.id, step(leg.dayTripId!)))
      await nothingThere(() => setLegRoute(db, editor, leg.id, { path: null }))
      await nothingThere(() => deleteLeg(db, editor, leg.id))
    }

    await expect(addLeg(db, editor, mine.trip.id, step(theirs.dayTrip.id))).rejects.toMatchObject({ key: 'errors.invalidDayTrip' })
    await expect(replaceStretch(db, editor, mine.trip.id, 'day', elsewhere.dayTrip.id, [])).rejects.toMatchObject({ key: 'errors.invalidDayTrip' })
    await expect(updateLeg(db, editor, mine.leg.id, step(theirs.dayTrip.id))).rejects.toMatchObject({ key: 'errors.invalidDayTrip' })

    expect(await everything()).toEqual(before)
  })

  it('can\'t be had on another owner\'s trip through me', async () => {
    expect(await setMember(db, b, mine.trip.id, guestOfB.id, 'editor')).toBeUndefined()
    expect(await setMember(db, a, theirs.trip.id, editor.id, 'editor')).toBeUndefined()
    expect(await removeMember(db, b, mine.trip.id, editor.id)).toBeUndefined()
    expect(await listMembers(db, b, mine.trip.id)).toEqual([])
  })
})

describe('taking someone off', () => {
  it('takes their access away at once', async () => {
    const entry = (await addJournalEntry(db, editor, mine.trip.id, { date: '2026-05-03', body: 'Sam wrote this' }))!

    expect(await removeMember(db, a, mine.trip.id, editor.id)).toMatchObject({ userId: editor.id })
    expect(await canReadTrip(db, editor, mine.trip)).toBe(false)
    expect(await canContributeTo(db, editor, mine.trip)).toBe(false)
    await nothingThere(() => addStop(db, editor, mine.trip.id, { name: 'Planted' }))
    await nothingThere(() => updateJournalEntry(db, editor, entry.id, { date: '2026-05-03', body: 'Again' }))
    await nothingThere(() => deleteJournalEntry(db, editor, entry.id))
  })

  it('lets someone take themselves off, and only themselves', async () => {
    expect(await leaveTrip(db, companion, elsewhere.trip.id)).toBeUndefined()
    expect(await leaveTrip(db, { ...a, standIn: true }, mine.trip.id)).toBeUndefined()
    expect(await tripsOn(db, companion)).toEqual([
      {
        id: mine.trip.id,
        ownerId: mine.trip.ownerId,
        slug: mine.trip.slug,
        title: mine.trip.title,
        kind: 'companion',
      },
    ])

    expect(await leaveTrip(db, companion, mine.trip.id)).toMatchObject({ userId: companion.id })
    expect(await canReadTrip(db, companion, mine.trip)).toBe(false)
    expect(await tripsOn(db, companion)).toEqual([])
    expect(await canReadTrip(db, editor, mine.trip)).toBe(true)
  })

  it('happens when I show a guest out', async () => {
    await db.insert(guests).values({ ownerId: b.id, guestId: editor.id })
    await removeGuest(db, a, editor.id)

    expect(await db.select().from(tripMembers).where(eq(tripMembers.userId, editor.id))).toEqual([])
    expect(await canReadTrip(db, editor, mine.trip)).toBe(false)
  })
})

// Kim is a guest of mine I made co-owner of the private trip. They run it as I do and reach nothing else of mine
describe('a co-owner', () => {
  let coowner: User

  beforeEach(async () => {
    coowner = await testGuest(db, a.id, 'coowner@example.com')
    await db.update(users).set({ name: 'Kim' }).where(eq(users.id, coowner.id))
    expect(await setMember(db, a, mine.trip.id, coowner.id, 'coowner')).toMatchObject({ kind: 'coowner' })
  })

  it('does everything I can on the trip, to what I and an editor put there too', async () => {
    const sams = (await addJournalEntry(db, editor, mine.trip.id, { date: '2026-05-03', body: 'Sam wrote this' }))!
    const samsPhoto = (await addPhoto(db, editor, storage(), mine.trip.id, await file('s.png'), { visibility: 'private' }))!

    expect(await canEditTrip(db, coowner, mine.trip)).toBe(true)
    expect(await canDeleteTrip(db, coowner, mine.trip)).toBe(true)
    expect(await canContributeTo(db, coowner, mine.trip)).toBe(true)
    expect(await takesLargeBodies(db, coowner, { tripSlug: mine.trip.slug })).toBe(true)
    expect(await takesLargeBodies(db, coowner, { tripId: mine.trip.id })).toBe(true)

    // Settings, visibility included, and the slug, which stays unique among my trips
    const saved = await updateTripCommand(db, coowner, mine.trip.id, {
      title: 'Run by Kim',
      slug: 'run-by-kim',
      startDate: '2026-05-01',
      visibility: 'guests',
    }, { notify: false })
    expect(saved).toMatchObject({
      title: 'Run by Kim',
      slug: 'run-by-kim',
      visibility: 'guests',
      ownerId: a.id,
    })
    await expect(updateTrip(db, coowner, mine.trip.id, { title: 'Run by Kim', slug: elsewhere.trip.slug, startDate: '2026-05-01' })).rejects.toThrow('errors.slugTaken')

    // Every entry and photo, mine and Sam's, held back or not
    expect(await canReadPhoto(db, coowner, mine.trip, mine.held)).toBe(true)
    expect(await canReadPhoto(db, coowner, mine.trip, samsPhoto)).toBe(true)
    expect(await updateJournalEntry(db, coowner, mine.entry.id, { date: '2026-05-02', body: 'Kim rewrote mine' })).toMatchObject({ body: 'Kim rewrote mine' })
    expect(await updateJournalEntry(db, coowner, sams.id, { date: '2026-05-03', body: 'Kim rewrote Sam\'s' })).toMatchObject({ body: 'Kim rewrote Sam\'s' })
    expect(await updatePhoto(db, coowner, mine.photo.id, { caption: 'Kim captioned', visibility: '' })).toMatchObject({ caption: 'Kim captioned' })
    expect(await replacePhoto(db, coowner, storage(), mine.held.id, await file('r.png'))).toBeDefined()
    expect(await movePhoto(db, coowner, mine.held.id, 'up')).toBe(true)
    expect(await deletePhoto(db, coowner, storage(), samsPhoto.id)).toBe(true)
    expect(await deleteJournalEntry(db, coowner, sams.id)).toBe(true)

    // Who's on it, from my guests: put on, changed, taken off
    expect(await setMember(db, coowner, mine.trip.id, stranger.id, 'editor')).toMatchObject({ kind: 'editor' })
    expect(await setMember(db, coowner, mine.trip.id, companion.id, 'coowner')).toMatchObject({ kind: 'coowner' })
    expect(await removeMember(db, coowner, mine.trip.id, editor.id)).toMatchObject({ userId: editor.id })
    expect((await listMembers(db, coowner, mine.trip.id)).map(row => row.id).sort()).toEqual([companion.id, stranger.id, coowner.id].sort())

    // And the trip itself
    expect(await deleteTrip(db, coowner, mine.trip.id)).toBe(true)
    expect(await db.select().from(stops).where(eq(stops.tripId, mine.trip.id))).toEqual([])
  })

  it('leaves the trip mine, in my space, against my room for photos', async () => {
    await updateTrip(db, coowner, mine.trip.id, { title: 'Kim\'s now', startDate: '2026-05-01', visibility: 'public' })
    const photo = (await addPhoto(db, coowner, storage(), mine.trip.id, await file('q.png')))!

    const [trip] = await db.select().from(trips).where(eq(trips.id, mine.trip.id))
    expect(trip.ownerId).toBe(a.id)
    expect(photo.tripId).toBe(mine.trip.id)

    // Theirs to run, never theirs to list, plan into or reach by slug as their own
    expect((await db.select({ id: trips.id }).from(trips).where(tripsOwnedBy(coowner)))).toEqual([])
    expect(await ownTrip(db, coowner, mine.trip.id)).toBeUndefined()
  })

  it('can\'t take me off the trip or put anyone on it but my guests', async () => {
    const theirOwnGuest = await testGuest(db, coowner.id, 'kims-friend@example.com')
    const before = await everything()

    await nothingThere(() => setMember(db, coowner, mine.trip.id, a.id, 'companion'))
    await nothingThere(() => removeMember(db, coowner, mine.trip.id, a.id))
    await nothingThere(() => setMember(db, coowner, mine.trip.id, theirOwnGuest.id, 'coowner'))
    await nothingThere(() => setMember(db, coowner, mine.trip.id, guestOfB.id, 'editor'))
    await nothingThere(() => setMember(db, coowner, mine.trip.id, b.id, 'companion'))
    expect((await taggable(db, coowner, mine.trip.id)).map(row => row.id)).toEqual([stranger.id])

    expect(await everything()).toEqual(before)
    expect(await canEditTrip(db, a, mine.trip)).toBe(true)
  })

  it('reaches nothing on my other trips, another owner\'s, or anything else of mine', async () => {
    const place = await createDestination(db, a, { name: 'Kyoto' })
    const home = await createHome(db, a, { name: 'Calgary', since: '2020-01-01' })
    const key = await createApiKey(db, a.id, 'laptop')
    await createInvite(db, a.id, 'for a friend')
    const before = await everything()
    const others = async () => ({
      destinations: await db.select().from(destinations).orderBy(asc(destinations.id)),
      homes: await db.select().from(homes).orderBy(asc(homes.id)),
      apiKeys: await db.select().from(apiKeys).orderBy(asc(apiKeys.id)),
      invites: await db.select().from(invites).orderBy(asc(invites.id)),
      users: await db.select().from(users).orderBy(asc(users.id)),
    })
    const othersBefore = await others()

    for (const t of [elsewhere, theirs]) {
      expect(await canEditTrip(db, coowner, t.trip)).toBe(false)
      expect(await canReadTrip(db, coowner, t.trip)).toBe(false)
      await contentWrites(coowner, t)
    }
    expect(await takesLargeBodies(db, coowner, { tripId: elsewhere.trip.id })).toBe(false)

    // Someday places, homes, guests, invites and keys stay mine alone
    await nothingThere(() => updateDestination(db, coowner, place.id, { name: 'Osaka' }))
    await nothingThere(() => deleteDestination(db, coowner, place.id))
    await expect(planDestination(db, coowner, place.id, mine.trip.id)).rejects.toThrow('errors.tripNotFound')
    await nothingThere(() => updateHome(db, coowner, home.id, { name: 'Bonn', since: '2020-01-01' }))
    await nothingThere(() => deleteHome(db, coowner, home.id))
    await nothingThere(() => renameGuest(db, coowner, companion.id, 'Renamed'))
    await nothingThere(() => removeGuest(db, coowner, companion.id))
    await revokeApiKey(db, coowner, key.row.id)
    expect(await db.select().from(guests).where(guestsEditableBy(coowner))).toEqual([])
    expect(await db.select().from(invites).where(invitesEditableBy(coowner))).toEqual([])
    expect(await db.select().from(apiKeys).where(apiKeysEditableBy(coowner))).toEqual([])

    expect(await everything()).toEqual(before)
    expect(await others()).toEqual(othersBefore)
  })

  it('loses all of it at once when I take them off', async () => {
    const theirs = (await addJournalEntry(db, coowner, mine.trip.id, { date: '2026-05-03', body: 'Kim wrote this' }))!
    expect(await removeMember(db, a, mine.trip.id, coowner.id)).toMatchObject({ userId: coowner.id })
    const before = await everything()

    expect(await canEditTrip(db, coowner, mine.trip)).toBe(false)
    expect(await canDeleteTrip(db, coowner, mine.trip)).toBe(false)
    expect(await canReadTrip(db, coowner, mine.trip)).toBe(false)
    expect(await canReadPhoto(db, coowner, mine.trip, mine.held)).toBe(false)
    expect(await takesLargeBodies(db, coowner, { tripId: mine.trip.id })).toBe(false)
    await contentWrites(coowner, mine)
    await nothingThere(() => updateJournalEntry(db, coowner, theirs.id, { date: '2026-05-03', body: 'Again' }))

    expect(await everything()).toEqual(before)
  })

  it('stays when I show out a guest of mine who is on their trip', async () => {
    // Kim has a space of their own here, with a trip I'm co-owner of and my guest Sam on it
    setSpacesMode('invite')
    const [kim] = await db.update(users).set({ handle: 'kim', space: 'active' }).where(eq(users.id, coowner.id)).returning()
    await db.insert(guests).values({ ownerId: kim.id, guestId: a.id })
    await db.insert(guests).values({ ownerId: kim.id, guestId: editor.id })
    const kims = await createTrip(db, kim, { title: 'Kim\'s trip', startDate: '2026-06-01' })
    await setMember(db, kim, kims.id, a.id, 'coowner')
    expect(await setMember(db, a, kims.id, editor.id, 'editor')).toMatchObject({ kind: 'editor' })

    await removeGuest(db, a, editor.id)

    expect(await canContributeTo(db, editor, kims)).toBe(true)
    expect(await canContributeTo(db, editor, mine.trip)).toBe(false)
  })

  it('runs nothing while the owner\'s space is shut', async () => {
    setSpacesMode('invite')
    const traveller = await testTraveller(db, 'traveller@example.com', 'traveller')
    const friend = await testGuest(db, traveller.id, 'friend@example.com')
    const trip = await createTrip(db, traveller, { title: 'Traveller trip', startDate: '2026-06-01' })
    await setMember(db, traveller, trip.id, friend.id, 'coowner')
    expect(await canEditTrip(db, friend, trip)).toBe(true)

    await db.update(users).set({ space: 'closed' }).where(eq(users.id, traveller.id))
    expect(await canEditTrip(db, friend, trip)).toBe(false)
    expect((await db.select({ id: trips.id }).from(trips).where(tripsEditableBy(friend)))).toEqual([])
    await nothingThere(() => updateTrip(db, friend, trip.id, { title: 'Still mine', startDate: '2026-06-01' }))
  })
})

describe('who can be put on a trip', () => {
  it('is only one of the owner\'s own guests, never another owner\'s guest, an owner or me', async () => {
    const before = await everything()

    expect(await setMember(db, a, mine.trip.id, guestOfB.id, 'companion')).toBeUndefined()
    expect(await setMember(db, a, mine.trip.id, b.id, 'companion')).toBeUndefined()
    expect(await setMember(db, a, mine.trip.id, a.id, 'editor')).toBeUndefined()
    expect(await setMember(db, a, mine.trip.id, 999999, 'companion')).toBeUndefined()
    expect(await setMember(db, a, mine.trip.id, stranger.id, 'owner')).toBeUndefined()
    expect(await setMember(db, { ...a, standIn: true }, mine.trip.id, stranger.id, 'companion')).toBeUndefined()

    expect(await everything()).toEqual(before)
    expect((await taggable(db, a, mine.trip.id)).map(row => row.id)).toEqual([stranger.id])
  })

  it('can be changed from one kind to the other', async () => {
    expect(await setMember(db, a, mine.trip.id, companion.id, 'editor')).toMatchObject({ kind: 'editor' })
    expect(await canContributeTo(db, companion, mine.trip)).toBe(true)

    expect(await setMember(db, a, mine.trip.id, editor.id, 'companion')).toMatchObject({ kind: 'companion' })
    expect(await canContributeTo(db, editor, mine.trip)).toBe(false)
    await nothingThere(() => addStop(db, editor, mine.trip.id, { name: 'Planted' }))
  })
})

describe('names', () => {
  it('go only to someone signed in', async () => {
    expect(await namesOn(db, null, mine.trip.id)).toEqual([])
    expect((await namesOn(db, companion, mine.trip.id)).map(row => row.name)).toEqual([null, 'Sam'])
  })
})

describe('the postcard saying I put someone on a trip', () => {
  it('waits for a reader who takes postcards, goes when they come off, and says what happened', async () => {
    const tagged = () => db.select().from(notifications).where(eq(notifications.kind, 'tagged'))
    expect(await tagged()).toEqual([])

    await followEverything(db, stranger.id, a.id)
    await setMember(db, a, mine.trip.id, stranger.id, 'companion')
    expect(await tagged()).toMatchObject([
      { userId: stranger.id, tripId: mine.trip.id },
    ])

    // Changing what they are on it isn't news
    await setMember(db, a, mine.trip.id, stranger.id, 'editor')
    expect(await tagged()).toHaveLength(1)

    const sent: string[] = []
    await processOutbox(db, async (email) => {
      sent.push(email.text)
      return { error: null }
    }, { force: true })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('I put you on this trip')

    await db.delete(notifications)
    await setMember(db, a, elsewhere.trip.id, stranger.id, 'companion')
    await removeMember(db, a, elsewhere.trip.id, stranger.id)
    expect(await tagged()).toEqual([])
  })
})

// A viewer named for an assertion message
function describeViewer(viewer: Viewer) {
  if (!viewer)
    return 'anonymous'

  return viewer.standIn
    ? `user ${viewer.id} standing in`
    : `user ${viewer.id}`
}

// Each rule's yes or no for every row has to match its query, for every one of these viewers
async function agreeOnReading(viewers: Viewer[]) {
  await addPhoto(db, editor, storage(), mine.trip.id, await file('g.png'), { visibility: 'private' })
  const allTrips = await db.select().from(trips)
  const allPhotos: Photo[] = await db.select().from(photos)

  for (const viewer of viewers) {
    const who = describeViewer(viewer)

    const listed = new Set((await db.select({ id: trips.id }).from(trips).where(tripsReadableBy(viewer))).map(row => row.id))
    for (const trip of allTrips)
      expect(await canReadTrip(db, viewer, trip), `${who} reading ${trip.title}`).toBe(listed.has(trip.id))

    const shown = new Set((await db.select({ id: photos.id }).from(photos).innerJoin(trips, eq(trips.id, photos.tripId)).where(and(tripsReadableBy(viewer), photosReadableBy(viewer)))).map(row => row.id))
    for (const photo of allPhotos) {
      const trip = allTrips.find(row => row.id === photo.tripId)!
      expect(await canReadTrip(db, viewer, trip) && await canReadPhoto(db, viewer, trip, photo), `${who} seeing photo ${photo.id}`).toBe(shown.has(photo.id))
    }
  }
}

async function agreeOnChanging(viewers: Viewer[]) {
  await addJournalEntry(db, editor, mine.trip.id, { date: '2026-05-03', body: 'Sam wrote this' })
  await addPhoto(db, editor, storage(), mine.trip.id, await file('h.png'))
  const allTrips = await db.select().from(trips)
  const entries = await db.select().from(journalEntries)
  const allPhotos = await db.select().from(photos)

  for (const viewer of viewers) {
    const who = describeViewer(viewer)

    const adds = new Set((await db.select({ id: trips.id }).from(trips).where(tripsContributableBy(viewer))).map(row => row.id))
    const runs = new Set((await db.select({ id: trips.id }).from(trips).where(tripsEditableBy(viewer))).map(row => row.id))
    const deletes = new Set((await db.select({ id: trips.id }).from(trips).where(tripsDeletableBy(viewer))).map(row => row.id))
    for (const trip of allTrips) {
      expect(await canContributeTo(db, viewer, trip), `${who} adding to ${trip.title}`).toBe(adds.has(trip.id))
      expect(await canEditTrip(db, viewer, trip), `${who} running ${trip.title}`).toBe(runs.has(trip.id))
      expect(await canDeleteTrip(db, viewer, trip), `${who} deleting ${trip.title}`).toBe(deletes.has(trip.id))
    }

    const editableEntries = new Set((await db.select({ id: journalEntries.id }).from(journalEntries).where(entriesEditableBy(viewer))).map(row => row.id))
    const editablePhotos = new Set((await db.select({ id: photos.id }).from(photos).where(photosEditableBy(viewer))).map(row => row.id))
    for (const trip of allTrips) {
      const editable = await canEditAdditions(db, viewer, trip)
      for (const entry of entries.filter(row => row.tripId === trip.id))
        expect(editable(entry), `${who} changing entry ${entry.id}`).toBe(editableEntries.has(entry.id))
      for (const photo of allPhotos.filter(row => row.tripId === trip.id))
        expect(editable(photo), `${who} changing photo ${photo.id}`).toBe(editablePhotos.has(photo.id))
    }
  }
}

describe('the policy\'s two answers with members in play', () => {
  const viewers = (): Viewer[] => [
    null,
    a,
    b,
    companion,
    editor,
    stranger,
    guestOfB,
    { ...a, role: 'guest' as const, standIn: true },
  ]

  it('agree on reading every trip and photo', async () => {
    await agreeOnReading(viewers())
  })

  it('agree on adding to every trip and changing every entry and photo', async () => {
    await agreeOnChanging(viewers())
  })
})

describe('the policy\'s two answers with a co-owner in play', () => {
  let coowner: User

  beforeEach(async () => {
    coowner = await testGuest(db, a.id, 'coowner@example.com')
    await setMember(db, a, mine.trip.id, coowner.id, 'coowner')
    await addJournalEntry(db, coowner, mine.trip.id, { date: '2026-05-05', body: 'Kim wrote this' })
    await addPhoto(db, coowner, storage(), mine.trip.id, await file('k.png'), { visibility: 'private' })
  })

  const viewers = (): Viewer[] => [
    null,
    a,
    b,
    companion,
    editor,
    coowner,
    stranger,
    { ...coowner, standIn: true },
  ]

  it('agree on reading every trip and photo', async () => {
    await agreeOnReading(viewers())
  })

  it('agree on adding to, running and deleting every trip and changing every entry and photo', async () => {
    await agreeOnChanging(viewers())
  })
})

describe('a site with nobody on any trip', () => {
  it('reads and writes as it did before', async () => {
    await db.delete(tripMembers)

    expect(await canReadTrip(db, companion, mine.trip)).toBe(false)
    expect(await canContributeTo(db, a, mine.trip)).toBe(true)
    expect(await canContributeTo(db, editor, mine.trip)).toBe(false)
    expect((await canEditAdditions(db, a, mine.trip))(mine.entry)).toBe(true)
  })
})

describe('postcards about what an editor did', () => {
  it('go to everyone following but the editor who did it', async () => {
    await db.update(trips).set({ visibility: 'guests' }).where(eq(trips.id, mine.trip.id))
    await followEverything(db, editor.id, a.id)
    await followEverything(db, stranger.id, a.id)
    const told = async () => (await db.select({ userId: notifications.userId, kind: notifications.kind })
      .from(notifications)
      .orderBy(asc(notifications.id)))
      .map(row => [row.userId, row.kind])

    await addJournalEntryCommand(db, editor, mine.trip.id, { date: '2026-05-03', body: 'Mine to tell' })
    await addPhotosCommand(db, editor, storage(), mine.trip.id, [
      new File([(await file()).buffer], 'c.png', { type: 'image/png' }),
    ])
    expect(await told()).toEqual([
      [stranger.id, 'journal'],
      [stranger.id, 'photos'],
    ])

    await db.delete(notifications)
    await addJournalEntryCommand(db, a, mine.trip.id, { date: '2026-05-04', body: 'Mine to tell' })
    expect((await told()).map(([userId]) => userId).sort()).toEqual([editor.id, stranger.id].sort())
  })
})

describe('postcard lines about a traveller\'s trip', () => {
  afterEach(() => setSpacesMode('off'))

  it('name the traveller where mine say I', async () => {
    setSpacesMode('invite')
    const sam = await testTraveller(db, 'sam@example.com', 'sam')
    await db.update(users).set({ name: 'Sam Rivers' }).where(eq(users.id, sam.id))
    const reader = await testGuest(db, sam.id, 'reader@example.com')
    const trip = await createTrip(db, sam, { title: 'Up north', startDate: '2026-05-01', visibility: 'guests' })
    const [place] = await db.insert(destinations).values({ ownerId: sam.id, name: 'Tromsø', tripId: trip.id }).returning()

    await followEverything(db, reader.id, sam.id)
    await setMember(db, sam, trip.id, reader.id, 'companion')
    await db.insert(notifications).values({
      userId: reader.id,
      kind: 'destination',
      tripId: trip.id,
      refId: place.id,
    })

    const sent: string[] = []
    await processOutbox(db, async (email) => {
      sent.push(email.text)
      return { error: null }
    }, { force: true })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('Sam Rivers put you on this trip')
    expect(sent[0]).toContain('Sam Rivers is going to Tromsø')
    expect(sent[0]).not.toContain('I put you')
    expect(sent[0]).not.toContain('I\'m going')
  })
})
