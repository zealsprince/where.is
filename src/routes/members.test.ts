import type { User } from '#lib/server/db/schema.ts'
import type { Viewer } from '#lib/server/policy.ts'
import type { PageData as TripData } from './[[space=space]]/trips/[slug]/$types'
import type { PageData as AdminTripData } from './admin/trips/[id]/$types'
import type { PageData as MeData } from './me/$types'
import { asc, eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { ensureOwner } from '#lib/server/auth/owner.ts'
import { db } from '#lib/server/db/index.ts'
import { journalEntries, photos, stops, tripMembers, trips, users } from '#lib/server/db/schema.ts'
import { testGuest, testOwner } from '#lib/server/db/testing.ts'
import { setMember } from '#lib/server/members.ts'
import { addJournalEntry, addStop, createTrip } from '#lib/server/trips.ts'
import { actions as tripActions, load as tripLoad } from './[[space=space]]/trips/[slug]/+page.server.ts'
import { load as adminLayoutLoad } from './admin/+layout.server.ts'
import { load as adminGuestsLoad } from './admin/guests/+page.server.ts'
import { load as adminTripsLoad } from './admin/trips/+page.server.ts'
import { actions as adminTripActions, load as adminTripLoad } from './admin/trips/[id]/+page.server.ts'
import { actions as meActions, load as meLoad } from './me/+page.server.ts'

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
vi.mock('#lib/server/geocode.ts', () => ({
  geocode: vi.fn(async () => null),
  reverseGeocode: vi.fn(async () => null),
}))
vi.mock('#lib/server/routing.ts', () => ({
  route: vi.fn(async () => null),
}))

// The trip page, the admin and /me with people on a trip, posted to the way a browser would. I'm A, the site's owner.
// Sam writes with me on the private trip and Kim was there. Lee is a guest of mine on nothing, and B a second owner

let a: User
let b: User
let sam: User
let kim: User
let lee: User
let guestOfB: User
let hidden: Awaited<ReturnType<typeof createTrip>>
let shown: Awaited<ReturnType<typeof createTrip>>
let mineEntry: number
let samEntry: number
let minePhoto: number
let samPhoto: number

beforeAll(async () => {
  a = await ensureOwner(db, 'owner@example.com')
  b = await testOwner(db, 'b@example.com')
  sam = await testGuest(db, a.id, 'sam@example.com')
  kim = await testGuest(db, a.id, 'kim@example.com')
  lee = await testGuest(db, a.id, 'lee@example.com')
  guestOfB = await testGuest(db, b.id, 'guest-b@example.com')
  await db.update(users).set({ name: 'Sam' }).where(eq(users.id, sam.id))
  await db.update(users).set({ name: 'Kim' }).where(eq(users.id, kim.id))

  hidden = await createTrip(db, a, { title: 'Hidden', startDate: '2026-05-01', visibility: 'private' })
  shown = await createTrip(db, a, { title: 'Shown', startDate: '2026-04-01', visibility: 'public' })
  await addStop(db, a, hidden.id, { name: 'Porto', lat: 41.15, lng: -8.61 })

  for (const trip of [hidden, shown]) {
    await setMember(db, a, trip.id, sam.id, 'editor')
    await setMember(db, a, trip.id, kim.id, 'companion')
  }

  mineEntry = (await addJournalEntry(db, a, shown.id, { date: '2026-04-02', body: 'I wrote this' }))!.id
  samEntry = (await addJournalEntry(db, sam, shown.id, { date: '2026-04-03', body: 'Written on the road' }))!.id

  // Rows with no file behind them, so nothing here writes to the photo folder
  ;[{ id: minePhoto }, { id: samPhoto }] = await db.insert(photos).values([
    {
      tripId: shown.id,
      position: 1,
      width: 4,
      height: 3,
      addedBy: a.id,
    },
    {
      tripId: shown.id,
      position: 2,
      width: 4,
      height: 3,
      addedBy: sam.id,
    },
  ]).returning({ id: photos.id })
})

type Action = (event: never) => unknown

function event(user: Viewer, params: Record<string, string>, values: Record<string, string | number> = {}) {
  const form = new FormData()
  for (const [name, value] of Object.entries(values))
    form.set(name, String(value))

  return {
    request: new Request('https://where.example/form', { method: 'POST', body: form }),
    params,
    url: new URL('https://where.example/form'),
    cookies: {
      get: () => undefined,
      set: () => {},
      delete: () => {},
    },
    locals: { user, locale: 'en' },
  }
}

// What a form post came to: ok when it went through, otherwise the status it was turned away with
async function post(user: Viewer, action: Action, params: Record<string, string>, values: Record<string, string | number>) {
  try {
    const result = await action(event(user, params, values) as never) as { status?: number } | undefined
    return result && typeof result.status === 'number' && result.status >= 400
      ? result.status
      : 'ok'
  }
  catch (thrown) {
    return (thrown as { status: number }).status
  }
}

async function opens(user: Viewer, load: Action, params: Record<string, string>) {
  try {
    await load(event(user, params) as never)
    return 'ok'
  }
  catch (thrown) {
    return (thrown as { status: number }).status
  }
}

async function tripData(user: Viewer, slug: string) {
  return await (tripLoad as Action)(event(user, { slug }) as never) as TripData
}

async function rows() {
  return {
    trips: await db.select().from(trips).orderBy(asc(trips.id)),
    stops: await db.select().from(stops).orderBy(asc(stops.id)),
    entries: await db.select().from(journalEntries).orderBy(asc(journalEntries.id)),
    photos: await db.select().from(photos).orderBy(asc(photos.id)),
    members: await db.select().from(tripMembers).orderBy(asc(tripMembers.id)),
  }
}

describe('the trip page for someone who isn\'t signed in', () => {
  it('carries no names and no authors in its data', async () => {
    const data = await tripData(null, shown.slug)

    expect(data.members).toEqual([])
    expect(data.entries.map(entry => entry.by)).toEqual([null, null])
    expect(data.photos.map(photo => photo.by)).toEqual([null, null])

    // Not a name, an address or so much as an id of who added what, anywhere in what the page gets
    const sent = JSON.stringify(data)
    for (const person of [sam, kim])
      expect(sent).not.toContain(person.email)
    expect(sent).not.toContain('Sam')
    expect(sent).not.toContain('Kim')
    expect(sent).not.toContain('addedBy')
  })

  it('won\'t show a private trip, whoever is on it', async () => {
    expect(await opens(null, tripLoad as Action, { slug: hidden.slug })).toBe(404)
  })
})

describe('the trip page for a signed-in reader', () => {
  it('names who was there and whose entries and photos aren\'t mine', async () => {
    const data = await tripData(lee, shown.slug)

    expect(data.members).toEqual([
      { name: 'Sam', kind: 'editor' },
      { name: 'Kim', kind: 'companion' },
    ])
    expect(data.entries.map(entry => [entry.id, entry.by])).toEqual([
      [mineEntry, null],
      [
        samEntry,
        { name: 'Sam' },
      ],
    ])
    expect(data.photos.map(photo => [photo.id, photo.by])).toEqual([
      [minePhoto, null],
      [
        samPhoto,
        { name: 'Sam' },
      ],
    ])
    expect(data.owner).toBe(false)
    expect(data.contributes).toBe(false)
    expect(data.entries.every(entry => entry.body === null && !entry.editable)).toBe(true)
  })

  it('opens a private trip to whoever was on it, and to nobody else of mine', async () => {
    expect(await opens(kim, tripLoad as Action, { slug: hidden.slug })).toBe('ok')
    expect(await opens(sam, tripLoad as Action, { slug: hidden.slug })).toBe('ok')
    expect(await opens(lee, tripLoad as Action, { slug: hidden.slug })).toBe(404)
    expect(await opens(guestOfB, tripLoad as Action, { slug: hidden.slug })).toBe(404)
  })
})

describe('the trip page for an editor', () => {
  it('hands over the tools for what they may change and no more', async () => {
    const data = await tripData(sam, shown.slug)

    expect(data.owner).toBe(false)
    expect(data.contributes).toBe(true)
    expect(data.entries.map(entry => [entry.id, entry.editable, entry.body !== null])).toEqual([
      [mineEntry, false, false],
      [samEntry, true, true],
    ])
    expect(data.photos.map(photo => [photo.id, photo.editable])).toEqual([
      [minePhoto, false],
      [samPhoto, true],
    ])
  })

  it('takes their entries and stops, and turns the trip\'s settings and my things away', async () => {
    const before = await rows()
    const params = { slug: shown.slug }

    expect(await post(sam, tripActions.saveTrip as Action, params, { title: 'Mine now', startDate: '2026-04-01', visibility: 'private' })).toBe(403)
    expect(await post(sam, tripActions.updateEntry as Action, params, { id: mineEntry, date: '2026-04-02', body: 'Rewritten' })).toBe(404)
    expect(await post(sam, tripActions.deleteEntry as Action, params, { id: mineEntry })).toBe('ok')
    expect(await post(sam, tripActions.updatePhoto as Action, params, { id: minePhoto, caption: 'Mine now' })).toBe(404)
    expect(await post(sam, tripActions.photoVisibility as Action, params, { id: minePhoto, visibility: 'private' })).toBe(404)
    expect(await post(sam, tripActions.deletePhoto as Action, params, { id: minePhoto })).toBe(404)
    expect(await post(sam, tripActions.placePhotos as Action, params, { id: minePhoto, before: '' })).toBe(404)

    // Nothing above went through, the delete of my entry included
    expect(await rows()).toEqual(before)

    expect(await post(sam, tripActions.addStop as Action, params, { name: 'Sintra', lat: 38.8, lng: -9.39 })).toBe('ok')
    expect(await post(sam, tripActions.addEntry as Action, params, { date: '2026-04-04', body: 'Again on the road' })).toBe('ok')
    expect(await post(sam, tripActions.updateEntry as Action, params, { id: samEntry, date: '2026-04-03', body: 'Sam rewrote this' })).toBe('ok')
    expect(await post(sam, tripActions.updatePhoto as Action, params, { id: samPhoto, caption: 'Sam\'s' })).toBe('ok')

    const [entry] = await db.select().from(journalEntries).where(eq(journalEntries.id, samEntry))
    expect(entry.body).toBe('Sam rewrote this')
  })

  it('hands a failed save back with what was typed, the ticked photos included', async () => {
    const params = { slug: shown.slug }
    const sent = async (action: Action, values: Record<string, string | number>, on = params) =>
      await action(event(sam, on, values) as never) as { status: number, data: Record<string, unknown> }

    const entry = await sent(tripActions.updateEntry as Action, {
      id: samEntry,
      date: 'not a day',
      title: 'Typed',
      body: 'Typed on the road',
      photos: 'on',
      photoIds: samPhoto,
    })
    expect(entry.status).toBe(400)
    expect(entry.data).toMatchObject({
      scope: `entry-${samEntry}`,
      title: 'Typed',
      body: 'Typed on the road',
      photoIds: [samPhoto],
    })

    const added = await sent(tripActions.addEntry as Action, { date: 'not a day', body: 'New and typed', photos: 'on' })
    expect(added.data).toMatchObject({ scope: 'newEntry', body: 'New and typed', photoIds: [] })

    const [porto] = await db.select().from(stops).where(eq(stops.tripId, hidden.id))
    const stop = await sent(tripActions.updateStop as Action, {
      id: porto.id,
      name: 'Porto typed',
      lat: 200,
      lng: 1,
      note: 'A note',
      base: 'on',
    }, { slug: hidden.slug })
    expect(stop.status).toBe(400)
    expect(stop.data).toMatchObject({
      scope: `stop-${porto.id}`,
      name: 'Porto typed',
      lat: '200',
      note: 'A note',
      base: 'on',
    })
  })

  it('turns a companion\'s every form away', async () => {
    const before = await rows()
    const params = { slug: shown.slug }

    expect(await post(kim, tripActions.addStop as Action, params, { name: 'Planted', lat: 1, lng: 1 })).toBe(403)
    expect(await post(kim, tripActions.addEntry as Action, params, { date: '2026-04-04', body: 'Planted' })).toBe(403)
    expect(await post(kim, tripActions.updateEntry as Action, params, { id: samEntry, date: '2026-04-03', body: 'Planted' })).toBe(403)
    expect(await post(kim, tripActions.deletePhoto as Action, params, { id: samPhoto })).toBe(403)
    expect(await post(kim, tripActions.placePhotos as Action, params, { id: samPhoto, before: '' })).toBe(403)

    expect(await rows()).toEqual(before)
  })
})

describe('managing who was there', () => {
  it('is the owner\'s, in the admin, from the owner\'s own guests', async () => {
    const params = {
      id: String(hidden.id),
    }
    const before = await rows()

    expect(await post(a, adminTripActions.setMember as Action, params, { userId: guestOfB.id, kind: 'companion' })).toBe(404)
    expect(await post(a, adminTripActions.setMember as Action, params, { userId: b.id, kind: 'companion' })).toBe(404)
    expect(await post(a, adminTripActions.setMember as Action, params, { userId: lee.id, kind: 'boss' })).toBe(404)
    expect(await post(a, adminTripActions.removeMember as Action, params, { userId: lee.id })).toBe(404)
    expect(await rows()).toEqual(before)

    // The admin turns anyone else away whole, before an action ever runs
    expect(await post(sam, adminTripActions.setMember as Action, params, { userId: lee.id, kind: 'editor' })).toBe(404)

    const data = await (adminTripLoad as Action)(event(a, params) as never) as AdminTripData
    expect(data.members.map(member => [member.id, member.kind])).toEqual([
      [sam.id, 'editor'],
      [kim.id, 'companion'],
    ])
    expect(data.taggable.map(guest => guest.id)).toEqual([lee.id])

    expect(await post(a, adminTripActions.setMember as Action, params, { userId: lee.id, kind: 'companion' })).toBe('ok')
    expect(await opens(lee, tripLoad as Action, { slug: hidden.slug })).toBe('ok')

    expect(await post(a, adminTripActions.removeMember as Action, params, { userId: lee.id })).toBe('ok')
    expect(await opens(lee, tripLoad as Action, { slug: hidden.slug })).toBe(404)
  })
})

// Max is a guest of mine I made co-owner of a trip of its own, so the rest of this file keeps its rows
describe('a co-owner', () => {
  let max: User
  let run: Awaited<ReturnType<typeof createTrip>>
  let samOnRun: number
  let heldOnRun: number

  beforeAll(async () => {
    max = await testGuest(db, a.id, 'max@example.com')
    run = await createTrip(db, a, { title: 'Run together', startDate: '2026-07-01', visibility: 'private' })
    await setMember(db, a, run.id, max.id, 'coowner')
    await setMember(db, a, run.id, sam.id, 'editor')
    samOnRun = (await addJournalEntry(db, sam, run.id, { date: '2026-07-02', body: 'Sam on the road' }))!.id
    ;[{ id: heldOnRun }] = await db.insert(photos).values({
      tripId: run.id,
      position: 1,
      width: 4,
      height: 3,
      visibility: 'private',
      addedBy: a.id,
    }).returning({ id: photos.id })
  })

  it('gets the owner\'s tools on the trip page, every entry and photo included', async () => {
    const data = await tripData(max, run.slug)

    expect(data.owner).toBe(true)
    expect(data.contributes).toBe(true)
    expect(data.entries.map(entry => [entry.id, entry.editable, entry.body !== null])).toEqual([
      [samOnRun, true, true],
    ])
    expect(data.photos.map(photo => [photo.id, photo.editable])).toEqual([
      [heldOnRun, true],
    ])

    const params = { slug: run.slug }
    expect(await post(max, tripActions.saveTrip as Action, params, { title: 'Run together', startDate: '2026-07-01', visibility: 'guests' })).toBe('ok')
    expect(await post(max, tripActions.updateEntry as Action, params, { id: samOnRun, date: '2026-07-02', body: 'Max tidied this' })).toBe('ok')
    expect(await post(max, tripActions.photoVisibility as Action, params, { id: heldOnRun, visibility: 'guests' })).toBe('ok')

    const [trip] = await db.select().from(trips).where(eq(trips.id, run.id))
    expect([trip.visibility, trip.ownerId]).toEqual(['guests', a.id])
  })

  it('runs the trip from its admin page, in my space, with my guests to pick from', async () => {
    const params = {
      id: String(run.id),
    }
    const data = await (adminTripLoad as Action)(event(max, params) as never) as AdminTripData

    // My trips sit at the site's root, which has no space to name
    expect(data.space).toBeUndefined()
    expect(data.members.map(member => member.id).sort()).toEqual([max.id, sam.id].sort())
    expect(data.taggable.map(guest => guest.id).sort()).toEqual([kim.id, lee.id].sort())

    expect(await post(max, adminTripActions.saveTrip as Action, params, {
      slug: 'run-together',
      visibility: 'guests',
      ink: '',
      stamp: '',
    })).toBe('ok')
    expect(await post(max, adminTripActions.setMember as Action, params, { userId: lee.id, kind: 'companion' })).toBe('ok')
    expect(await post(max, adminTripActions.removeMember as Action, params, { userId: lee.id })).toBe('ok')
    expect(await post(max, adminTripActions.setMember as Action, params, { userId: a.id, kind: 'companion' })).toBe(404)
    expect(await post(max, adminTripActions.removeMember as Action, params, { userId: a.id })).toBe(404)

    // Anyone else on the trip, and anyone on none, gets the admin's 404 for it
    expect(await opens(sam, adminTripLoad as Action, params)).toBe(404)
    expect(await opens(kim, adminTripLoad as Action, params)).toBe(404)
    expect(await opens(null, adminTripLoad as Action, params)).toBe(404)
    expect(await opens(max, adminTripLoad as Action, {
      id: String(hidden.id),
    })).toBe(404)
  })

  it('gets the trip\'s admin page without the rest of the admin', async () => {
    const layout = async (route: string) => {
      try {
        return await (adminLayoutLoad as Action)({
          ...event(max, {}),
          route: { id: route },
        } as never) as { desk: boolean }
      }
      catch (thrown) {
        return (thrown as { status: number }).status
      }
    }

    expect(await layout('/admin/trips/[id]')).toMatchObject({ desk: false, pendingRequests: 0, pendingSuggestions: 0 })
    expect(await layout('/admin/guests')).toBe(404)
    expect(await layout('/admin')).toBe(404)
    expect(await opens(max, adminTripsLoad as Action, {})).toBe(404)
    expect(await opens(max, adminGuestsLoad as Action, {})).toBe(404)
  })

  it('has their own entries go out as text, like an editor\'s', async () => {
    const theirs = (await addJournalEntry(db, max, run.id, { date: '2026-07-03', body: '<script>alert(1)</script>' }))!
    const { entries } = await tripData(a, run.slug)

    expect(entries.find(entry => entry.id === theirs.id)?.html).not.toContain('<script')
  })

  it('deletes the trip and lands back in my space', async () => {
    const doomed = await createTrip(db, a, { title: 'Doomed', startDate: '2026-08-01' })
    await setMember(db, a, doomed.id, max.id, 'coowner')

    try {
      await (adminTripActions.deleteTrip as Action)(event(max, {
        id: String(doomed.id),
      }) as never)
      expect.unreachable()
    }
    catch (thrown) {
      expect(thrown).toMatchObject({ status: 303, location: '/' })
    }
    expect(await db.select().from(trips).where(eq(trips.id, doomed.id))).toEqual([])
  })
})

describe('/me', () => {
  it('lists the trips I\'m on and takes me off one', async () => {
    const listed = async () => (await (meLoad as Action)(event(kim, {}) as never) as MeData).tagged.map(trip => trip.id)

    expect(await listed()).toEqual([hidden.id, shown.id])

    // Another trip's id takes me off nothing
    expect(await post(kim, meActions.leave as Action, {}, { tripId: 999999 })).toBe('ok')
    expect(await listed()).toEqual([hidden.id, shown.id])

    expect(await post(kim, meActions.leave as Action, {}, { tripId: hidden.id })).toBe('ok')
    expect(await listed()).toEqual([shown.id])
    expect(await opens(kim, tripLoad as Action, { slug: hidden.slug })).toBe(404)
  })
})

describe('an editor\'s entry on my page', () => {
  it('goes out with its HTML as text, where mine goes out as written', async () => {
    const theirs = (await addJournalEntry(db, sam, shown.id, { date: '2026-04-05', body: '<script>alert(1)</script>' }))!
    const own = (await addJournalEntry(db, a, shown.id, { date: '2026-04-06', body: '<b>mine</b>' }))!
    const { entries } = await tripData(a, shown.slug)

    expect(entries.find(entry => entry.id === theirs.id)?.html).not.toContain('<script')
    expect(entries.find(entry => entry.id === own.id)?.html).toContain('<b>mine</b>')
  })
})

describe('what the camera wrote, through the photo forms', () => {
  const camera = {
    make: 'Apple',
    lat: 41.1496,
    lng: -8.611,
    altitude: 85,
    width: 4,
    height: 3,
  }
  const details = {
    lat: '',
    lng: '',
    takenAt: '',
    clear: 'camera',
  }

  async function exifOf(id: number) {
    return (await db.select({ exif: photos.exif }).from(photos).where(eq(photos.id, id)))[0].exif
  }

  it('lets only who may edit a photo clear or rewrite it', async () => {
    await db.update(photos).set({ exif: camera }).where(eq(photos.tripId, shown.id))
    const params = { slug: shown.slug }

    // Sam edits the trip, but my photo isn't Sam's. Kim was only there
    expect(await post(sam, tripActions.updatePhoto as Action, params, { id: minePhoto, ...details })).toBe(404)
    expect(await post(kim, tripActions.updatePhoto as Action, params, { id: samPhoto, ...details })).toBe(403)
    expect(await post(sam, adminTripActions.updatePhoto as Action, {
      id: String(shown.id),
    }, { id: minePhoto, ...details })).toBe(404)
    expect(await exifOf(minePhoto)).toEqual(camera)
    expect(await exifOf(samPhoto)).toEqual(camera)

    // A form without the details leaves them alone
    expect(await post(sam, tripActions.updatePhoto as Action, params, { id: samPhoto, caption: 'Sam\'s' })).toBe('ok')
    expect(await exifOf(samPhoto)).toEqual(camera)

    expect(await post(sam, tripActions.updatePhoto as Action, params, {
      id: samPhoto,
      caption: 'Sam\'s',
      lat: '41.1496',
      lng: '-8.611',
      takenAt: '',
      clear: 'place',
    })).toBe('ok')
    expect(await exifOf(samPhoto)).toEqual({ make: 'Apple', width: 4, height: 3 })

    expect(await post(a, adminTripActions.updatePhoto as Action, {
      id: String(shown.id),
    }, { id: minePhoto, ...details })).toBe('ok')
    expect(await exifOf(minePhoto)).toEqual({ width: 4, height: 3 })
  })

  it('hands a failed save back with the position and time that were typed', async () => {
    const failed = await (tripActions.updatePhoto as Action)(event(sam, { slug: shown.slug }, {
      id: samPhoto,
      caption: 'Typed',
      lat: '95',
      lng: '1',
      takenAt: '2026-04-03T10:00',
      clear: '',
    }) as never) as { status: number, data: Record<string, unknown> }

    expect(failed.status).toBe(400)
    expect(failed.data).toMatchObject({
      caption: 'Typed',
      lat: '95',
      lng: '1',
      takenAt: '2026-04-03T10:00',
      clear: '',
    })
  })
})
