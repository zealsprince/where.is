import type { Db } from './db/client.ts'
import type { Leg, Trip, User } from './db/schema.ts'
import { asc, eq, inArray } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setStretchCommand } from './commands.ts'
import { addDayTrip } from './daytrips.ts'
import { homes, legs, stops, users } from './db/schema.ts'
import { testDb, testGuest, testOwner } from './db/testing.ts'
import { createHome } from './homes.ts'
import { addLeg, deleteLeg, legInTrip, legsOf, moveLeg, replaceStretch, setLegRoute, touchableLeg, updateLeg } from './legs.ts'
import { setMember } from './members.ts'
import { legsHiddenIn, legsShownTo, legsTouchingHome, NEAR_HOME_KM } from './policy.ts'
import { addStop, createTrip } from './trips.ts'

vi.mock('$app/env/private', () => ({
  ORIGIN: 'https://where.example',
  OWNER_EMAIL: 'owner@example.com',
  RESEND_API_KEY: undefined,
  ORS_API_KEY: undefined,
  EMAIL_FROM: 'test@example.com',
}))

// The way out and back for someone who may not see my home: the legs that touch it never reach them, and nothing they
// write moves or changes those legs. I live in Calgary and fly out of its airport, ten kilometres up the road

const HOME = { name: 'Bowness Road', lat: 51.05, lng: -114.07 }
const YYC = { name: 'Calgary Airport', lat: 51.13, lng: -114.01 }
const FRA = { name: 'Frankfurt', lat: 50.03, lng: 8.57 }
const MUC = { name: 'Munich', lat: 48.35, lng: 11.79 }
const LIS = { name: 'Lisbon', lat: 38.72, lng: -9.14 }
const OPO = { name: 'Porto', lat: 41.15, lng: -8.61 }

type Place = typeof HOME

function ends(from: Place, to: Place, mode = 'flight') {
  return {
    fromName: from.name,
    fromLat: from.lat,
    fromLng: from.lng,
    toName: to.name,
    toLat: to.lat,
    toLng: to.lng,
    mode,
  }
}

let db: Db
let owner: User
let editor: User
let coowner: User
let trip: Trip

async function setting(homes: string | null) {
  await db.update(users).set({ homesVisibility: homes as never }).where(eq(users.id, owner.id))
}

async function chain(segment: 'out' | 'back', places: Place[]) {
  const added: Leg[] = []
  for (let index = 1; index < places.length; index++) {
    added.push((await addLeg(db, owner, trip.id, {
      segment,
      ...ends(places[index - 1], places[index], places[index - 1] === HOME || places[index] === HOME
        ? 'road'
        : 'flight'),
    }))!)
  }
  return added
}

const names = (rows: readonly Pick<Leg, 'fromName' | 'toName'>[]) => rows.map(leg => `${leg.fromName} > ${leg.toName}`)

async function rowsOf(ids: readonly number[]) {
  return db.select().from(legs).where(inArray(legs.id, [...ids])).orderBy(asc(legs.id))
}

async function segmentOf(segment: 'out' | 'back') {
  return (await legsOf(db, [trip.id])).filter(leg => leg.segment === segment)
}

beforeEach(async () => {
  db = await testDb()
  owner = await testOwner(db)
  editor = await testGuest(db, owner.id, 'editor@example.com')
  coowner = await testGuest(db, owner.id, 'coowner@example.com')
  await createHome(db, owner, {
    name: HOME.name,
    lat: HOME.lat,
    lng: HOME.lng,
    since: '2020-01-01',
  })

  trip = await createTrip(db, owner, {
    title: 'Portugal',
    startDate: '2025-05-01',
    endDate: '2025-05-10',
    visibility: 'public',
  })
  await addStop(db, owner, trip.id, { name: LIS.name, lat: LIS.lat, lng: LIS.lng })
  await addStop(db, owner, trip.id, { name: OPO.name, lat: OPO.lat, lng: OPO.lng })
  await setMember(db, owner, trip.id, editor.id, 'editor')
  await setMember(db, owner, trip.id, coowner.id, 'coowner')
})

describe('the legs that touch home', () => {
  const leg = (id: number, segment: 'out' | 'back' | 'arrive' | 'day', position: number, from: Place, to: Place) => ({
    id,
    tripId: 1,
    segment,
    position,
    fromLat: from.lat,
    fromLng: from.lng,
    toLat: to.lat,
    toLng: to.lng,
  })

  it('are the first leg out, the last leg back, and any out or back leg with an end near home', () => {
    const touching = legsTouchingHome([
      leg(1, 'out', 1, HOME, YYC),
      leg(2, 'out', 2, YYC, FRA),
      leg(3, 'out', 3, FRA, LIS),
      leg(4, 'back', 1, OPO, MUC),
      leg(5, 'back', 2, MUC, YYC),
      leg(6, 'back', 3, YYC, HOME),
      leg(7, 'arrive', 1, HOME, LIS),
    ], [HOME])

    expect([...touching].sort()).toEqual([1, 2, 5, 6])
  })

  it('take in a day trip\'s step with an end near home, and only that one', () => {
    const SINTRA = { name: 'Sintra', lat: 38.8, lng: -9.39 }

    expect([
      ...legsTouchingHome([
        leg(1, 'day', 1, HOME, YYC),
        leg(2, 'day', 2, YYC, LIS),
        leg(3, 'day', 3, LIS, SINTRA),
        leg(4, 'day', 4, SINTRA, LIS),
      ], [HOME]),
    ].sort()).toEqual([1, 2])
  })

  it('go by position, not by the order they come in', () => {
    expect([
      ...legsTouchingHome([
        leg(2, 'out', 2, FRA, LIS),
        leg(1, 'out', 1, MUC, FRA),
      ], []),
    ]).toEqual([1])
  })

  it('reach as far as a drive to the airport and no further', () => {
    const near = { name: 'Near', lat: HOME.lat + (NEAR_HOME_KM - 5) / 111, lng: HOME.lng }
    const far = { name: 'Far', lat: HOME.lat + (NEAR_HOME_KM + 5) / 111, lng: HOME.lng }

    expect([
      ...legsTouchingHome([
        leg(1, 'out', 1, MUC, FRA),
        leg(2, 'out', 2, near, FRA),
        leg(3, 'out', 3, far, FRA),
      ], [HOME]),
    ].sort()).toEqual([1, 2])
  })
})

describe('what a reader gets of the way out and back', () => {
  async function shown(viewer: User | null) {
    return names(await legsShownTo(db, viewer, [trip], await legsOf(db, [trip.id])))
  }

  it('is nothing from a chain of one leg, for anyone who may not see home', async () => {
    await chain('out', [HOME, LIS])
    await chain('back', [OPO, HOME])

    expect(await shown(null)).toEqual([])
    expect(await shown(owner)).toEqual(['Porto > Bowness Road', 'Bowness Road > Lisbon'])
  })

  it('drops the first leg of a chain of two and keeps the second', async () => {
    await chain('out', [HOME, FRA, LIS])

    expect(await shown(null)).toEqual(['Frankfurt > Lisbon'])
  })

  it('drops a short hop to the airport and the flight from it, both ways', async () => {
    await chain('out', [HOME, YYC, FRA, LIS])
    await chain('back', [OPO, MUC, YYC, HOME])

    expect(await shown(null)).toEqual(['Porto > Munich', 'Frankfurt > Lisbon'])
  })

  it('goes by first and last alone with no home on file', async () => {
    await db.delete(homes)
    await chain('out', [HOME, YYC, FRA, LIS])
    await chain('back', [OPO, MUC, YYC, HOME])

    expect(await shown(null)).toEqual([
      'Porto > Munich',
      'Munich > Calgary Airport',
      'Calgary Airport > Frankfurt',
      'Frankfurt > Lisbon',
    ])
    await setting('public')
    expect(await shown(null)).toHaveLength(6)
  })

  it('is the whole chain once home is shown to them', async () => {
    await chain('out', [HOME, YYC, FRA, LIS])
    await chain('back', [OPO, MUC, YYC, HOME])
    await setting('public')

    expect(await shown(null)).toHaveLength(6)
  })
})

describe('writing legs without seeing home', () => {
  let out: Leg[]
  let back: Leg[]
  let hiddenIds: number[]

  beforeEach(async () => {
    out = await chain('out', [HOME, YYC, FRA, LIS])
    back = await chain('back', [OPO, MUC, YYC, HOME])
    hiddenIds = [
      out[0].id,
      out[1].id,
      back[1].id,
      back[2].id,
    ]
    await setting('private')
  })

  // Every leg hidden from them, every column, read straight from the table
  const untouched = async () => expect(await rowsOf(hiddenIds)).toEqual([out[0], out[1], back[1], back[2]].sort((a, b) => a.id - b.id))

  for (const who of ['editor', 'coowner'] as const) {
    describe(who === 'editor'
      ? 'as an editor'
      : 'as a co-owner', () => {
      const actor = () => who === 'editor'
        ? editor
        : coowner

      it('knows exactly which legs are hidden', async () => {
        expect([
          ...await legsHiddenIn(db, actor(), trip.id),
        ].sort((a, b) => a - b)).toEqual(hiddenIds)
      })

      it('replaces only the part of the way out it can see, after the hidden legs', async () => {
        await replaceStretch(db, actor(), trip.id, 'out', null, [
          ends(MUC, FRA),
          ends(FRA, LIS),
        ])

        await untouched()
        expect(names(await segmentOf('out'))).toEqual([
          'Bowness Road > Calgary Airport',
          'Calgary Airport > Frankfurt',
          'Munich > Frankfurt',
          'Frankfurt > Lisbon',
        ])
      })

      it('replaces only the part of the way back it can see, before the hidden legs', async () => {
        await replaceStretch(db, actor(), trip.id, 'back', null, [
          ends(OPO, LIS),
          ends(LIS, MUC),
        ])

        await untouched()
        expect(names(await segmentOf('back'))).toEqual([
          'Porto > Lisbon',
          'Lisbon > Munich',
          'Munich > Calgary Airport',
          'Calgary Airport > Bowness Road',
        ])
      })

      it('adds to the way back in front of the hidden legs', async () => {
        await addLeg(db, actor(), trip.id, {
          segment: 'back',
          ...ends(LIS, MUC),
        })

        await untouched()
        expect(names(await segmentOf('back'))).toEqual([
          'Porto > Munich',
          'Lisbon > Munich',
          'Munich > Calgary Airport',
          'Calgary Airport > Bowness Road',
        ])
      })

      it('changes, moves and deletes a leg it can see and leaves the hidden ones be', async () => {
        expect(await updateLeg(db, actor(), back[0].id, {
          segment: 'back',
          ...ends(OPO, FRA),
        })).toBeDefined()
        await untouched()

        await addLeg(db, actor(), trip.id, {
          segment: 'back',
          ...ends(FRA, MUC),
        })
        expect(await moveLeg(db, actor(), back[0].id, 'down')).toBe(true)
        await untouched()
        expect(names(await segmentOf('back'))).toEqual([
          'Frankfurt > Munich',
          'Porto > Frankfurt',
          'Munich > Calgary Airport',
          'Calgary Airport > Bowness Road',
        ])

        // The last visible leg has only hidden legs below it, which never count as a neighbour
        expect(await moveLeg(db, actor(), back[0].id, 'down')).toBe(false)

        expect(await setLegRoute(db, actor(), back[0].id, {
          path: [
            [-8.61, 41.15],
            [8.57, 50.03],
          ],
        })).toBeDefined()
        expect(await deleteLeg(db, actor(), back[0].id)).toBe(true)
        expect(await deleteLeg(db, actor(), out[2].id)).toBe(true)
        await untouched()
      })

      it('turns away a hidden leg by id the way it would one on someone else\'s trip', async () => {
        for (const id of hiddenIds) {
          expect(await touchableLeg(db, actor(), id)).toBeUndefined()
          expect(await legInTrip(db, actor(), id, trip.id)).toBe(false)
          expect(await updateLeg(db, actor(), id, {
            segment: 'out',
            ...ends(FRA, LIS),
          })).toBeUndefined()
          expect(await moveLeg(db, actor(), id, 'up')).toBe(false)
          expect(await moveLeg(db, actor(), id, 'down')).toBe(false)
          expect(await setLegRoute(db, actor(), id, { via: [], path: null })).toBeUndefined()
          expect(await deleteLeg(db, actor(), id)).toBe(false)
        }

        await untouched()
      })

      it('can\'t borrow a hidden leg\'s roads by naming it in a stretch', async () => {
        await db.update(legs).set({
          recorded: true,
          path: [
            [-114.07, 51.05],
            [-114.01, 51.13],
          ],
        }).where(eq(legs.id, out[0].id))
        out[0] = (await rowsOf([out[0].id]))[0]

        const [made] = await setStretchCommand(db, actor(), trip.id, {
          segment: 'out',
          places: [
            { name: FRA.name, lat: FRA.lat, lng: FRA.lng },
            { name: LIS.name, lat: LIS.lat, lng: LIS.lng },
          ],
          legs: [
            {
              id: out[0].id,
              mode: 'flight',
              label: '',
              date: '',
              via: [],
            },
          ],
        }, {
          route: async () => null,
        })

        expect(made.path).toBeNull()
        expect(made.recorded).toBe(false)
        await untouched()
      })
    })
  }

  it('lets them do all of it once home is for everyone', async () => {
    await setting('public')

    expect(await legsHiddenIn(db, editor, trip.id)).toEqual(new Set())
    expect(await updateLeg(db, editor, out[0].id, {
      segment: 'out',
      ...ends(HOME, FRA, 'road'),
    })).toMatchObject({ toName: 'Frankfurt' })
    expect(await moveLeg(db, coowner, back[2].id, 'up')).toBe(true)
    expect(await deleteLeg(db, coowner, back[1].id)).toBe(true)
    await replaceStretch(db, editor, trip.id, 'out', null, [
      ends(FRA, LIS),
    ])
    expect(names(await segmentOf('out'))).toEqual(['Frankfurt > Lisbon'])
  })

  it('leaves the trip\'s owner and a co-owner who is my guest under a guests setting as they were', async () => {
    await setting('guests')

    expect(await legsHiddenIn(db, coowner, trip.id)).toEqual(new Set())
    expect(await legsHiddenIn(db, owner, trip.id)).toEqual(new Set())

    await setting('private')
    expect(await legsHiddenIn(db, owner, trip.id)).toEqual(new Set())
    await replaceStretch(db, owner, trip.id, 'out', null, [
      ends(HOME, LIS, 'road'),
    ])
    expect(names(await segmentOf('out'))).toEqual(['Bowness Road > Lisbon'])
    expect((await segmentOf('out'))[0].position).toBe(1)
  })
})

// A day trip can start from my own door, so a step near home is hidden the way a leg out is. One from Lisbon to Sintra
// says nothing about where I live
describe('a day trip\'s steps without seeing home', () => {
  const SINTRA = { name: 'Sintra', lat: 38.8, lng: -9.39 }
  let dayTripId: number
  let nearHome: Leg
  let away: Leg

  const daySteps = async () => names((await legsOf(db, [trip.id])).filter(leg => leg.segment === 'day'))

  beforeEach(async () => {
    const [lisbon] = await db.select({ id: stops.id }).from(stops).where(eq(stops.tripId, trip.id)).orderBy(asc(stops.position))
    dayTripId = (await addDayTrip(db, owner, lisbon.id, { title: 'Out and about', mode: 'road' }))!.id
    ;[nearHome, away] = (await replaceStretch(db, owner, trip.id, 'day', dayTripId, [
      ends(HOME, YYC, 'road'),
      ends(LIS, SINTRA, 'train'),
    ]))!
    await setting('private')
  })

  it('never reach a reader who may not see home, and all reach one who may', async () => {
    const shown = async (viewer: User | null) => names(await legsShownTo(db, viewer, [trip], (await legsOf(db, [trip.id])).filter(leg => leg.segment === 'day')))

    for (const reader of [null, editor, coowner])
      expect(await shown(reader)).toEqual(['Lisbon > Sintra'])
    expect(await shown(owner)).toEqual(['Bowness Road > Calgary Airport', 'Lisbon > Sintra'])

    await setting('public')
    expect(await shown(null)).toEqual(['Bowness Road > Calgary Airport', 'Lisbon > Sintra'])
  })

  it('leave the hidden step alone when an editor lays the day out again or reaches for it by id', async () => {
    expect(await legsHiddenIn(db, editor, trip.id)).toEqual(new Set([nearHome.id]))
    expect(await touchableLeg(db, editor, nearHome.id)).toBeUndefined()
    expect(await touchableLeg(db, editor, away.id)).toBeDefined()

    await setStretchCommand(db, editor, trip.id, {
      segment: 'day',
      dayTripId: String(dayTripId),
      places: [
        { name: LIS.name, lat: LIS.lat, lng: LIS.lng },
        { name: OPO.name, lat: OPO.lat, lng: OPO.lng },
      ],
      legs: [
        {
          id: away.id,
          mode: 'train',
          label: '',
          date: '',
          via: [],
        },
      ],
    }, {
      route: async () => null,
    })

    expect(await rowsOf([nearHome.id])).toEqual([nearHome])
    expect(await daySteps()).toEqual(['Bowness Road > Calgary Airport', 'Lisbon > Porto'])
  })
})
