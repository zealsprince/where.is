import type { Db } from './db/client.ts'
import type { User } from './db/schema.ts'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, asc, eq } from 'drizzle-orm'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApiKey, listApiKeys, resolveApiKey, revokeApiKey } from './auth/apikeys.ts'
import { listGuests, removeGuest, renameGuest } from './auth/guests.ts'
import { createInvite, redeemInvite } from './auth/invites.ts'
import { ensureOwner } from './auth/owner.ts'
import { approveRequest, denyRequest, forgetRequest, upsertAccessRequest } from './auth/requests.ts'
import { addDayTripCommand, addDayTripPinCommand, addJournalEntryCommand, addPhotosCommand, addStopCommand, addStopHereCommand, deleteDayTripPinCommand, moveDayTripPinCommand, planDestinationCommand, routeDayTrip, routeLeg, setStretchCommand, updateDayTripCommand, updateDayTripPinCommand, updateDestinationCommand, updateHomeCommand, updateStopCommand, updateTripCommand } from './commands.ts'
import { addDayTrip, addDayTripPin, deleteDayTrip, deleteDayTripPin, moveDayTrip, moveDayTripPin, setDayTripPath, updateDayTrip, updateDayTripPin } from './daytrips.ts'
import { accessRequests, apiKeys, dayTripPins, dayTrips, destinations, guests, homes, invites, journalEntries, legs, photos, stops, subscriptions, suggestions, trips, users } from './db/schema.ts'
import { MATCHUPS, testDb, testGuest, testSides } from './db/testing.ts'
import { createDestination, deleteDestination, findDestination, listDestinations, planDestination, readableDestination, updateDestination, visibleDestinations } from './destinations.ts'
import { createHome, deleteHome, updateHome } from './homes.ts'
import { addLeg, deleteLeg, moveLeg, replaceStretch, setLegRoute, updateLeg } from './legs.ts'
import { recipientsFor } from './notifications.ts'
import { addPhoto, assignEntryPhotos, deletePhoto, deleteTripPhotos, movePhoto, orderByTakenAt, replacePhoto, updatePhoto } from './photos.ts'
import { canDeleteTrip, canEditDestination, canEditTrip, canReadDestination, canReadTrip, canSeeHomesOf, destinationsReadableBy, isGuestOf, photosReadableBy, setSpacesMode, tripsReadableBy } from './policy.ts'
import { createLocalStorage } from './storage/client.ts'
import { followDestination, followEverything } from './subscriptions.ts'
import { acceptSuggestion, declineSuggestion, findSuggestion, listSuggestions, suggest, waitingSuggestions, withdrawSuggestion } from './suggestions.ts'
import { addJournalEntry, addStop, createTrip, deleteJournalEntry, deleteStop, deleteTrip, moveStop, updateJournalEntry, updateStop, updateTrip, ValidationError } from './trips.ts'

// Postcards are switched off on the site. Here they're on, so a follower of the wrong owner would show up
vi.mock('#lib/postcards.ts', () => ({ POSTCARDS: true }))
vi.mock('$app/env/private', () => ({
  ORIGIN: 'https://where.example',
  OWNER_EMAIL: 'owner@example.com',
  RESEND_API_KEY: undefined,
  ORS_API_KEY: undefined,
  EMAIL_FROM: 'test@example.com',
}))

// Two people who can each own things on one site: the site's owner, a second owner made by hand, or a traveller with a
// space of their own, in each pairing MATCHUPS lists. Everything here is A reaching for what's B's, and has to find
// nothing there

let db: Db
let root: string
let a: User
let b: User
let guestOfA: User
let guestOfB: User

const storage = () => createLocalStorage(root)
const noRoute = {
  route: async () => null,
}
const noGeocode = {
  geocode: async () => null,
  reverseGeocode: async () => null,
}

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
  const open = await createTrip(db, owner, { title: `${name} open`, startDate: '2026-04-01', visibility: 'public' })
  const trip = await createTrip(db, owner, { title: `${name} guests`, startDate: '2026-05-01', visibility: 'guests' })
  const hidden = await createTrip(db, owner, { title: `${name} private`, startDate: '2026-06-01', visibility: 'private' })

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
  const other = (await addLeg(db, owner, trip.id, {
    segment: 'out',
    fromName: 'Home',
    fromLat: 53.08,
    fromLng: 8.81,
    toName: 'Porto',
    toLat: 41.15,
    toLng: -8.61,
  }))!
  const entry = (await addJournalEntry(db, owner, trip.id, { date: '2026-05-02', body: `${name} wrote this` }))!
  const dayTrip = (await addDayTrip(db, owner, stop.id, { title: `${name} day out` }))!
  const second = (await addDayTrip(db, owner, stop.id, { title: `${name} other day` }))!
  const pin = (await addDayTripPin(db, owner, dayTrip.id, { name: 'Pin', lat: 41.1, lng: -8.6 }))!
  const nextPin = (await addDayTripPin(db, owner, dayTrip.id, { name: 'Next pin', lat: 41.2, lng: -8.7 }))!
  const photo = (await addPhoto(db, owner, storage(), trip.id, { buffer: await png(), type: 'image/png', name: 'a.png' }))!
  const held = (await addPhoto(db, owner, storage(), trip.id, { buffer: await png(), type: 'image/png', name: 'b.png' }, { visibility: 'private' }))!
  const place = await createDestination(db, owner, { name: `${name} place`, visibility: 'private' })
  const shared = await createDestination(db, owner, { name: `${name} shared`, visibility: 'guests' })
  const home = await createHome(db, owner, {
    name: `${name} home`,
    lat: 51.05,
    lng: -114.07,
    since: '2024-01-01',
  })
  const key = await createApiKey(db, owner.id, `${name} laptop`)
  const invite = await createInvite(db, owner.id, `${name} invite`)

  await upsertAccessRequest(db, owner.id, `knock-${name}@example.com`, 'let me in')
  const [request] = await db.select().from(accessRequests).where(eq(accessRequests.ownerId, owner.id))

  return {
    open,
    trip,
    hidden,
    stop,
    next,
    leg,
    other,
    entry,
    dayTrip,
    second,
    pin,
    nextPin,
    photo,
    held,
    place,
    shared,
    home,
    key,
    invite,
    request,
  }
}

let mine: Awaited<ReturnType<typeof world>>
let theirs: Awaited<ReturnType<typeof world>>

beforeEach(async () => {
  db = await testDb()
  root = mkdtempSync(join(tmpdir(), 'isolation-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  setSpacesMode('off')
})

async function setUp(matchup: typeof MATCHUPS[number]) {
  ;({ a, b } = await testSides(db, matchup))
  guestOfA = await testGuest(db, a.id, 'guest-a@example.com')
  guestOfB = await testGuest(db, b.id, 'guest-b@example.com')

  mine = await world(a, 'A')
  theirs = await world(b, 'B')
}

// Every row in every table I own things in. A refused write leaves all of it exactly as it was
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
    users,
    subscriptions,
  }
  const rows: Record<string, unknown[]> = {}
  for (const [name, table] of Object.entries(tables))
    rows[name] = await db.select().from(table).orderBy(asc(table.id))
  return {
    rows,
    files: readdirSync(root, { recursive: true }).map(String).sort(),
  }
}

// Someone else's record looks like one that isn't there: no row back, false, or the not-found a validation gives
async function nothingThere(run: () => Promise<unknown>) {
  let result: unknown
  try {
    result = await run()
  }
  catch (thrown) {
    expect(thrown).toBeInstanceOf(ValidationError)
    expect((thrown as ValidationError).key).toMatch(/NotFound$|invalidStop/)
    return
  }
  expect([undefined, null, false], String(run)).toContain(result)
}

describe.each(MATCHUPS)('$a against $b', (matchup) => {
  beforeEach(() => setUp(matchup))

  describe('one owner against another', () => {
    it('leaves every trip, stop, leg, entry, day trip, pin and photo of B\'s untouched', async () => {
      const before = await everything()
      const t = theirs

      await nothingThere(() => updateTrip(db, a, t.trip.id, { title: 'Mine now', startDate: '2026-05-01', visibility: 'public' }))
      await nothingThere(() => updateTripCommand(db, a, t.hidden.id, { title: 'Mine now', startDate: '2026-05-01', visibility: 'public' }, { notify: false }))
      await nothingThere(() => deleteTrip(db, a, t.hidden.id))

      await nothingThere(() => addStop(db, a, t.trip.id, { name: 'Planted' }))
      await nothingThere(async () => (await addStopCommand(db, a, t.trip.id, { name: 'Planted', lat: 1, lng: 1 }, noGeocode)).stop)
      await nothingThere(() => addStopHereCommand(db, a, t.trip.id, { lat: 1, lng: 1, day: '2026-05-03' }, noGeocode))
      await nothingThere(() => updateStop(db, a, t.stop.id, { name: 'Renamed' }))
      await nothingThere(async () => (await updateStopCommand(db, a, t.stop.id, { name: 'Renamed', lat: 1, lng: 1 }, {
        ...noGeocode,
        ...noRoute,
      })).stop)
      await nothingThere(() => moveStop(db, a, t.next.id, 'up'))
      await nothingThere(() => deleteStop(db, a, t.stop.id))

      const ends = {
        fromName: 'X',
        fromLat: 1,
        fromLng: 1,
        toName: 'Y',
        toLat: 2,
        toLng: 2,
      }
      await nothingThere(() => addLeg(db, a, t.trip.id, { segment: 'out', ...ends }))
      await nothingThere(() => replaceStretch(db, a, t.trip.id, 'out', null, []))
      await nothingThere(() => setStretchCommand(db, a, t.trip.id, { segment: 'out', places: [], legs: [] }, {
        ...noGeocode,
        ...noRoute,
        pause: async () => {},
      }))
      await nothingThere(() => updateLeg(db, a, t.leg.id, { segment: 'out', ...ends }))
      await nothingThere(() => moveLeg(db, a, t.leg.id, 'up'))
      await nothingThere(() => setLegRoute(db, a, t.leg.id, {
        path: [
          [1, 1],
          [2, 2],
        ],
      }))
      // routeLeg hands back the leg it was given, so only the rows below can say it wrote nothing
      await routeLeg(db, a, t.leg, {
        route: async () => [
          [1, 1],
          [2, 2],
        ],
      })
      await nothingThere(() => deleteLeg(db, a, t.leg.id))

      await nothingThere(() => addJournalEntry(db, a, t.trip.id, { date: '2026-05-03', body: 'Planted' }))
      await nothingThere(() => addJournalEntryCommand(db, a, t.trip.id, { date: '2026-05-03', body: 'Planted' }, { notify: false }))
      await nothingThere(() => updateJournalEntry(db, a, t.entry.id, { date: '2026-05-03', body: 'Rewritten' }))
      await nothingThere(() => deleteJournalEntry(db, a, t.entry.id))

      await nothingThere(() => addDayTrip(db, a, t.stop.id, { title: 'Planted' }))
      await nothingThere(() => addDayTripCommand(db, a, t.stop.id, { title: 'Planted' }, noRoute))
      await nothingThere(() => updateDayTrip(db, a, t.dayTrip.id, { title: 'Renamed' }))
      await nothingThere(() => updateDayTripCommand(db, a, t.dayTrip.id, { title: 'Renamed' }, noRoute))
      await nothingThere(() => moveDayTrip(db, a, t.second.id, 'up'))
      await nothingThere(() => setDayTripPath(db, a, t.dayTrip.id, [
        [1, 1],
        [2, 2],
      ]))
      await nothingThere(() => routeDayTrip(db, a, t.dayTrip.id, {
        route: async () => [
          [1, 1],
          [2, 2],
        ],
      }))
      await nothingThere(() => deleteDayTrip(db, a, t.dayTrip.id))

      await nothingThere(() => addDayTripPin(db, a, t.dayTrip.id, { name: 'Planted', lat: 1, lng: 1 }))
      await nothingThere(async () => (await addDayTripPinCommand(db, a, t.dayTrip.id, { name: 'Planted', lat: 1, lng: 1 }, {
        ...noGeocode,
        ...noRoute,
      }))?.pin)
      await nothingThere(() => updateDayTripPin(db, a, t.pin.id, { name: 'Moved', lat: 1, lng: 1 }))
      await nothingThere(() => updateDayTripPinCommand(db, a, t.pin.id, { name: 'Moved', lat: 1, lng: 1 }, noRoute))
      await nothingThere(() => moveDayTripPin(db, a, t.nextPin.id, 'up'))
      await nothingThere(() => moveDayTripPinCommand(db, a, t.nextPin.id, 'up', noRoute))
      await nothingThere(() => deleteDayTripPin(db, a, t.pin.id))
      await nothingThere(() => deleteDayTripPinCommand(db, a, t.pin.id, noRoute))

      const file = { buffer: await png(), type: 'image/png', name: 'c.png' }
      await nothingThere(() => addPhoto(db, a, storage(), t.trip.id, file))
      await nothingThere(() => addPhotosCommand(db, a, storage(), t.trip.id, [
        new File([file.buffer], file.name, { type: file.type }),
      ], {}, { notify: false }))
      await nothingThere(() => replacePhoto(db, a, storage(), t.photo.id, file))
      await nothingThere(() => updatePhoto(db, a, t.photo.id, { caption: 'Mine now', visibility: '' }))
      await nothingThere(() => movePhoto(db, a, t.held.id, 'up'))
      await nothingThere(() => deletePhoto(db, a, storage(), t.photo.id))
      await orderByTakenAt(db, a, [
        { ...t.held, position: 1 },
        { ...t.photo, position: 2 },
      ])
      await deleteTripPhotos(db, a, storage(), t.trip.id)
      await assignEntryPhotos(db, a, t.trip.id, t.entry.id, [t.photo.id, t.held.id])

      expect(await everything()).toEqual(before)
    })

    it('can\'t point its own records at B\'s', async () => {
      const t = theirs
      const m = mine

      // My photos and legs only ever name stops of their own trip
      await expect(updatePhoto(db, a, m.photo.id, {
        stopId: String(t.stop.id),
      })).rejects.toThrow(ValidationError)
      await expect(addLeg(db, a, m.trip.id, {
        segment: 'arrive',
        stopId: t.next.id,
        fromName: 'X',
        fromLat: 1,
        fromLng: 1,
        toName: 'Y',
        toLat: 2,
        toLng: 2,
      })).rejects.toThrow(ValidationError)
      await expect(addJournalEntry(db, a, m.trip.id, {
        date: '2026-05-03',
        body: 'x',
        stopId: String(t.stop.id),
      })).rejects.toThrow(ValidationError)

      // B's photo stays off my entry, and my place stays off B's trip
      await assignEntryPhotos(db, a, m.trip.id, m.entry.id, [t.photo.id])
      expect((await db.select().from(photos).where(eq(photos.id, t.photo.id)))[0].entryId).toBeNull()

      await nothingThere(() => planDestination(db, a, m.place.id, t.trip.id))
      await nothingThere(() => planDestinationCommand(db, a, m.place.id, { tripId: t.trip.id }, { notify: false, ...noGeocode }))
      expect((await db.select().from(destinations).where(eq(destinations.id, m.place.id)))[0].tripId).toBeNull()
    })

    it('leaves B\'s places, homes, keys, guests and requests untouched', async () => {
      const before = await everything()
      const t = theirs

      await nothingThere(() => findDestination(db, a, t.place.id))
      await nothingThere(() => updateDestination(db, a, t.place.id, { name: 'Mine now', visibility: 'guests' }))
      await nothingThere(async () => (await updateDestinationCommand(db, a, t.place.id, { name: 'Mine now', lat: 1, lng: 1 }, noGeocode)).destination)
      await nothingThere(() => planDestination(db, a, t.place.id, mine.trip.id))
      await nothingThere(() => planDestinationCommand(db, a, t.place.id, { tripId: mine.trip.id }, { notify: false, ...noGeocode }))
      await nothingThere(() => planDestinationCommand(db, a, t.place.id, {
        trip: { title: 'Stolen', startDate: '2026-09-01' },
      }, { notify: false, ...noGeocode }))
      await nothingThere(() => deleteDestination(db, a, t.place.id))

      await nothingThere(() => updateHome(db, a, t.home.id, {
        name: 'Mine now',
        lat: 1,
        lng: 1,
        since: '2025-01-01',
      }))
      await nothingThere(async () => (await updateHomeCommand(db, a, t.home.id, {
        name: 'Mine now',
        lat: 1,
        lng: 1,
        since: '2025-01-01',
      }, noGeocode)).home)
      await nothingThere(() => deleteHome(db, a, t.home.id))

      await revokeApiKey(db, a, t.key.row.id)
      await nothingThere(() => renameGuest(db, a, guestOfB.id, 'Mine now'))
      await nothingThere(() => removeGuest(db, a, guestOfB.id))
      await nothingThere(() => approveRequest(db, a, t.request.id))
      await denyRequest(db, a, t.request.id)
      await nothingThere(() => forgetRequest(db, a, t.request.id))

      expect(await everything()).toEqual(before)
      expect((await resolveApiKey(db, t.key.key))?.id).toBe(b.id)
    })

    it('keeps B\'s suggestion box to B', async () => {
      const asked = (await suggest(db, guestOfB.id, b.id, { place: 'Kyoto' }))!
      const before = await everything()

      expect(await listSuggestions(db, a)).toEqual([])
      expect(await waitingSuggestions(db, a)).toBe(0)
      await nothingThere(() => findSuggestion(db, a, asked.id))
      await nothingThere(() => acceptSuggestion(db, a, asked.id, mine.shared.id))
      await nothingThere(() => declineSuggestion(db, a, asked.id))
      await nothingThere(() => withdrawSuggestion(db, a.id, asked.id))

      // B can't settle it on a place of mine either
      await nothingThere(() => acceptSuggestion(db, b, asked.id, mine.shared.id))

      expect(await everything()).toEqual(before)
    })

    it('reads nothing of B\'s that isn\'t public', async () => {
      const t = theirs
      const readable = (await db.select({ id: trips.id }).from(trips).where(tripsReadableBy(a))).map(row => row.id)

      expect(readable).toContain(t.open.id)
      expect(readable).not.toContain(t.trip.id)
      expect(readable).not.toContain(t.hidden.id)
      expect(await canReadTrip(db, a, t.trip)).toBe(false)
      expect(await canReadTrip(db, a, t.hidden)).toBe(false)
      expect(await canEditTrip(db, a, t.open)).toBe(false)
      expect(await canDeleteTrip(db, a, t.open)).toBe(false)

      expect(await canReadDestination(db, a, t.shared)).toBe(false)
      expect(canEditDestination(a, t.shared)).toBe(false)
      expect(await readableDestination(db, a, t.shared.id)).toBeUndefined()
      expect((await db.select({ id: destinations.id }).from(destinations).where(destinationsReadableBy(a))).map(row => row.id))
        .not
        .toContain(t.shared.id)
      expect((await visibleDestinations(db, a)).map(row => row.id)).not.toContain(t.shared.id)
      expect((await listDestinations(db, a)).map(row => row.id)).toEqual(expect.not.arrayContaining([t.place.id, t.shared.id]))

      expect(await canSeeHomesOf(db, a, b.id)).toBe(false)
      expect(await isGuestOf(db, a, b.id)).toBe(false)
      expect((await listGuests(db, a)).map(row => row.id)).toEqual([guestOfA.id])
      expect((await listApiKeys(db, a.id)).map(row => row.id)).toEqual([mine.key.row.id])

      // A photo goes by its trip first and its own visibility second, as the photo route asks it
      expect(await db.select({ id: photos.id })
        .from(photos)
        .innerJoin(trips, eq(trips.id, photos.tripId))
        .where(and(eq(photos.tripId, t.trip.id), tripsReadableBy(a), photosReadableBy(a)))).toEqual([])
    })

    it('shows my guests B\'s public trips and nothing B keeps for B\'s own guests', async () => {
      const t = theirs
      const readable = (await db.select({ id: trips.id }).from(trips).where(tripsReadableBy(guestOfA))).map(row => row.id)

      expect(readable).toEqual(expect.arrayContaining([mine.open.id, mine.trip.id, t.open.id]))
      expect(readable).not.toContain(t.trip.id)
      expect(readable).not.toContain(t.hidden.id)
      expect(readable).not.toContain(mine.hidden.id)
      expect(await canReadTrip(db, guestOfA, t.trip)).toBe(false)
      expect(await canReadDestination(db, guestOfA, t.shared)).toBe(false)
      expect(await canReadDestination(db, guestOfA, mine.shared)).toBe(true)
      expect(await canSeeHomesOf(db, guestOfA, b.id)).toBe(false)
      expect(await canSeeHomesOf(db, guestOfA, a.id)).toBe(true)

      // A guest of B's who follows everything hears about B's trips and none of mine
      await followEverything(db, guestOfB.id, b.id)
      await followDestination(db, guestOfB.id, mine.shared.id)
      expect((await recipientsFor(db, mine.trip.id)).map(row => row.id)).not.toContain(guestOfB.id)
      expect((await recipientsFor(db, t.trip.id)).map(row => row.id)).toContain(guestOfB.id)
    })

    it('lets someone be a guest of both, and removing them from one leaves the other', async () => {
      await db.insert(guests).values({ ownerId: b.id, guestId: guestOfA.id })
      expect(await canReadTrip(db, guestOfA, theirs.trip)).toBe(true)

      expect(await removeGuest(db, a, guestOfA.id)).toMatchObject({ id: guestOfA.id })
      expect(await canReadTrip(db, guestOfA, mine.trip)).toBe(false)
      expect(await canReadTrip(db, guestOfA, theirs.trip)).toBe(true)
      expect((await db.select().from(users).where(eq(users.id, guestOfA.id)))).toHaveLength(1)
    })

    it('makes an invite or an approved request a guest of whoever sent or approved it', async () => {
      const invited = (await redeemInvite(db, theirs.invite, 'new@example.com'))!
      expect(await isGuestOf(db, invited, b.id)).toBe(true)
      expect(await isGuestOf(db, invited, a.id)).toBe(false)

      const approved = (await approveRequest(db, b, theirs.request.id))!
      expect(await isGuestOf(db, approved, b.id)).toBe(true)
      expect(await isGuestOf(db, approved, a.id)).toBe(false)
    })
  })

  describe('the policy\'s two answers', () => {
    it('agree on every trip for every kind of viewer', async () => {
      const viewers = [
        null,
        a,
        b,
        guestOfA,
        guestOfB,
        { ...a, role: 'guest' as const, standIn: true },
      ]
      const all = await db.select().from(trips)

      for (const viewer of viewers) {
        const listed = new Set((await db.select({ id: trips.id }).from(trips).where(tripsReadableBy(viewer))).map(row => row.id))
        for (const trip of all)
          expect(await canReadTrip(db, viewer, trip), `${viewer?.email ?? 'anonymous'} on ${trip.title}`).toBe(listed.has(trip.id))
      }
    })

    it('agree on every place for every kind of viewer', async () => {
      const viewers = [
        null,
        a,
        b,
        guestOfA,
        guestOfB,
        { ...a, role: 'guest' as const, standIn: true },
      ]
      const all = await db.select().from(destinations)

      for (const viewer of viewers) {
        const listed = new Set((await db.select({ id: destinations.id }).from(destinations).where(destinationsReadableBy(viewer))).map(row => row.id))
        for (const place of all)
          expect(await canReadDestination(db, viewer, place), `${viewer?.email ?? 'anonymous'} on ${place.name}`).toBe(listed.has(place.id))
      }
    })
  })
})

// These two are about the site's owner, so only the first matchup, two owners, has them
describe('standing in as a guest', () => {
  beforeEach(() => setUp(MATCHUPS[0]))

  it('sees what my guests see and changes nothing', async () => {
    const standIn = { ...a, role: 'guest' as const, standIn: true }
    const before = await everything()

    expect(await canReadTrip(db, standIn, mine.trip)).toBe(true)
    expect(await canReadTrip(db, standIn, mine.hidden)).toBe(false)
    expect(await canReadTrip(db, standIn, theirs.trip)).toBe(false)
    expect(await canEditTrip(db, standIn, mine.trip)).toBe(false)

    await nothingThere(() => updateTrip(db, standIn, mine.trip.id, { title: 'x', startDate: '2026-05-01' }))
    await nothingThere(() => deleteTrip(db, standIn, mine.hidden.id))
    await nothingThere(() => addStop(db, standIn, mine.trip.id, { name: 'x' }))
    await nothingThere(() => deleteHome(db, standIn, mine.home.id))
    await nothingThere(() => deleteDestination(db, standIn, mine.place.id))

    expect(await everything()).toEqual(before)
  })
})

describe('handing the site over', () => {
  beforeEach(() => setUp(MATCHUPS[0]))

  it('gives the new owner everything and makes the old one and their guests theirs', async () => {
    const before = await db.select({ id: trips.id }).from(trips).where(eq(trips.ownerId, a.id))
    await db.update(users).set({ role: 'guest' }).where(eq(users.id, b.id))
    await db.delete(trips).where(eq(trips.ownerId, b.id))

    const next = await ensureOwner(db, 'next@example.com')

    expect(await db.select({ id: trips.id }).from(trips).where(eq(trips.ownerId, next.id))).toEqual(before)
    expect(await db.select().from(trips).where(eq(trips.ownerId, a.id))).toEqual([])
    expect(await db.select().from(homes).where(eq(homes.ownerId, a.id))).toEqual([])
    expect(await isGuestOf(db, a, next.id)).toBe(true)
    expect(await isGuestOf(db, guestOfA, next.id)).toBe(true)
    expect(await isGuestOf(db, guestOfA, a.id)).toBe(false)
  })
})
