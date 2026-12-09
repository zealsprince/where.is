import type { Db } from './db/client.ts'
import type { Photo, User } from './db/schema.ts'
import type { Viewer } from './policy.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, asc, eq } from 'drizzle-orm'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { removeGuest } from './auth/guests.ts'
import { addJournalEntryCommand, addPhotosCommand, updateTripCommand } from './commands.ts'
import { addDayTrip, addDayTripPin, deleteDayTripPin, updateDayTrip, updateDayTripPin } from './daytrips.ts'
import { dayTripPins, dayTrips, destinations, guests, journalEntries, legs, notifications, photos, stops, tripMembers, trips, users } from './db/schema.ts'
import { testDb, testGuest, testOwner, testTraveller } from './db/testing.ts'
import { addLeg, deleteLeg, updateLeg } from './legs.ts'
import { leaveTrip, listMembers, namesOn, removeMember, setMember, taggable, tripsOn } from './members.ts'
import { processOutbox } from './notifications.ts'
import { addPhoto, assignEntryPhotos, deletePhoto, movePhoto, replacePhoto, updatePhoto } from './photos.ts'
import { canContributeTo, canDeleteTrip, canEditAdditions, canEditTrip, canReadPhoto, canReadTrip, entriesEditableBy, photosEditableBy, photosReadableBy, setSpacesMode, takesLargeBodies, tripsContributableBy, tripsReadableBy } from './policy.ts'
import { createLocalStorage } from './storage/client.ts'
import { followEverything } from './subscriptions.ts'
import { addJournalEntry, addStop, createTrip, deleteJournalEntry, deleteStop, deleteTrip, moveStop, updateJournalEntry, updateStop, updateTrip } from './trips.ts'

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
  const photo = (await addPhoto(db, owner, storage(), trip.id, await file()))!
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
  await nothingThere(async () => replacePhoto(db, actor, storage(), t.photo.id, await file('d.png')))
  await nothingThere(() => movePhoto(db, actor, t.held.id, 'up'))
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
    expect(await updateDayTripPin(db, editor, mine.pin.id, { name: 'Moved', lat: 1, lng: 1 })).toMatchObject({ name: 'Moved' })

    const entry = (await addJournalEntry(db, editor, mine.trip.id, { date: '2026-05-03', body: 'Sam wrote this' }))!
    expect(entry.addedBy).toBe(editor.id)
    expect(await updateJournalEntry(db, editor, entry.id, { date: '2026-05-03', body: 'Sam rewrote this' })).toMatchObject({ body: 'Sam rewrote this' })

    const photo = (await addPhoto(db, editor, storage(), mine.trip.id, await file('e.png'), { visibility: 'private' }))!
    expect(photo.addedBy).toBe(editor.id)
    expect(await updatePhoto(db, editor, photo.id, { caption: 'Mine', visibility: 'private' })).toMatchObject({ caption: 'Mine' })

    // Held back to the owner, it still shows to whoever put it up
    expect(await canReadPhoto(db, editor, mine.trip, photo)).toBe(true)
    expect(await canReadPhoto(db, companion, mine.trip, photo)).toBe(false)

    // Their photos go with their entries, and never take mine along
    await assignEntryPhotos(db, editor, mine.trip.id, entry.id, [photo.id, mine.photo.id])
    const [moved] = await db.select({ entryId: photos.entryId }).from(photos).where(eq(photos.id, photo.id))
    const [kept] = await db.select({ entryId: photos.entryId }).from(photos).where(eq(photos.id, mine.photo.id))
    expect(moved.entryId).toBe(entry.id)
    expect(kept.entryId).toBeNull()

    expect(await deletePhoto(db, editor, storage(), photo.id)).toBe(true)
    expect(await deleteJournalEntry(db, editor, entry.id)).toBe(true)
    expect(await deleteStop(db, editor, stop!.id)).toBe(true)
  })

  it('touches none of the trip\'s settings, members, or my entries and photos', async () => {
    const before = await everything()

    expect(await canEditTrip(db, editor, mine.trip)).toBe(false)
    expect(canDeleteTrip(editor, mine.trip)).toBe(false)
    await ownersOnly(editor, mine)

    expect(await everything()).toEqual(before)
  })

  it('leaves alone what another editor added', async () => {
    const other = await testGuest(db, a.id, 'other@example.com')
    await setMember(db, a, mine.trip.id, other.id, 'editor')
    const entry = (await addJournalEntry(db, other, mine.trip.id, { date: '2026-05-04', body: 'Theirs' }))!
    const photo = (await addPhoto(db, other, storage(), mine.trip.id, await file('f.png')))!
    const before = await everything()

    await nothingThere(() => updateJournalEntry(db, editor, entry.id, { date: '2026-05-04', body: 'Mine now' }))
    await nothingThere(() => deleteJournalEntry(db, editor, entry.id))
    await nothingThere(() => updatePhoto(db, editor, photo.id, { caption: 'Mine now', visibility: '' }))
    await nothingThere(() => deletePhoto(db, editor, storage(), photo.id))

    expect(await everything()).toEqual(before)
  })

  it('gets the large body limit only for an upload to the trip they edit', async () => {
    expect(await takesLargeBodies(db, editor, { tripSlug: mine.trip.slug })).toBe(true)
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
    await addPhoto(db, editor, storage(), mine.trip.id, await file('g.png'), { visibility: 'private' })
    const allTrips = await db.select().from(trips)
    const allPhotos: Photo[] = await db.select().from(photos)

    for (const viewer of viewers()) {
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
  })

  it('agree on adding to every trip and changing every entry and photo', async () => {
    await addJournalEntry(db, editor, mine.trip.id, { date: '2026-05-03', body: 'Sam wrote this' })
    await addPhoto(db, editor, storage(), mine.trip.id, await file('h.png'))
    const allTrips = await db.select().from(trips)
    const entries = await db.select().from(journalEntries)
    const allPhotos = await db.select().from(photos)

    for (const viewer of viewers()) {
      const who = describeViewer(viewer)

      const adds = new Set((await db.select({ id: trips.id }).from(trips).where(tripsContributableBy(viewer))).map(row => row.id))
      for (const trip of allTrips)
        expect(await canContributeTo(db, viewer, trip), `${who} adding to ${trip.title}`).toBe(adds.has(trip.id))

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
