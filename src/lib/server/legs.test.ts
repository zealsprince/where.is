import type { MessageKey } from '#lib/i18n/index.ts'
import type { Db } from './db/client.ts'
import type { User } from './db/schema.ts'
import { beforeEach, describe, expect, it } from 'vitest'
import { testDb, testOwner } from './db/testing.ts'
import { addLeg, deleteLeg, legInTrip, legsOf, moveLeg, replaceStretch, updateLeg } from './legs.ts'
import { addStop, createTrip, deleteStop, deleteTrip, ValidationError } from './trips.ts'

let db: Db
let owner: User

beforeEach(async () => {
  db = await testDb()
  owner = await testOwner(db)
})

async function expectInvalid(run: () => unknown, key: MessageKey) {
  try {
    await run()
  }
  catch (error) {
    expect(error).toBeInstanceOf(ValidationError)
    expect((error as ValidationError).key).toBe(key)
    return
  }
  throw new Error(`expected ${key}`)
}

const CALGARY = { name: 'Calgary', lat: 51.04, lng: -114.07 }
const FRANKFURT = { name: 'Frankfurt', lat: 50.11, lng: 8.68 }
const BREMEN = { name: 'Bremen', lat: 53.08, lng: 8.8 }

function leg(segment: string, from: typeof CALGARY, to: typeof CALGARY, extra: Record<string, string | number> = {}) {
  return {
    segment,
    fromName: from.name,
    fromLat: from.lat,
    fromLng: from.lng,
    toName: to.name,
    toLat: to.lat,
    toLng: to.lng,
    ...extra,
  }
}

describe('legs', () => {
  it('keeps the legs of a stretch in the order they were added, each stretch on its own', async () => {
    const trip = await createTrip(db, owner, { title: 'Europe', startDate: '2025-10-18' })
    const first = (await addLeg(db, owner, trip.id, leg('out', CALGARY, FRANKFURT, { mode: 'flight', date: '2025-10-18', label: 'OCN 77' })))!
    const second = (await addLeg(db, owner, trip.id, leg('out', FRANKFURT, BREMEN, { mode: 'flight' })))!
    const home = (await addLeg(db, owner, trip.id, leg('back', BREMEN, CALGARY)))!

    expect([first.position, second.position, home.position]).toEqual([1, 2, 1])
    expect(first).toMatchObject({
      segment: 'out',
      stopId: null,
      mode: 'flight',
      label: 'OCN 77',
      date: '2025-10-18',
    })
    expect((await legsOf(db, [trip.id])).map(row => row.toName)).toEqual(['Calgary', 'Frankfurt', 'Bremen'])
  })

  it('ties an arrive leg to a stop of the same trip and nothing else', async () => {
    const trip = await createTrip(db, owner, { title: 'Europe', startDate: '2025-10-18' })
    const other = await createTrip(db, owner, { title: 'Elsewhere', startDate: '2025-01-01' })
    const stop = (await addStop(db, owner, trip.id, { name: 'Prague' }))!
    const foreign = (await addStop(db, owner, other.id, { name: 'Lisbon' }))!

    expect(((await addLeg(db, owner, trip.id, leg('arrive', BREMEN, FRANKFURT, { stopId: stop.id })))!).stopId).toBe(stop.id)
    await expectInvalid(() => addLeg(db, owner, trip.id, leg('arrive', BREMEN, FRANKFURT)), 'errors.invalidStop')
    await expectInvalid(() => addLeg(db, owner, trip.id, leg('arrive', BREMEN, FRANKFURT, { stopId: foreign.id })), 'errors.invalidStop')
    expect(((await addLeg(db, owner, trip.id, leg('out', CALGARY, BREMEN, { stopId: stop.id })))!).stopId).toBeNull()
  })

  it('needs a segment it knows, both names, both ends on the map and a mode it knows', async () => {
    const trip = await createTrip(db, owner, { title: 'Europe', startDate: '2025-10-18' })

    await expectInvalid(() => addLeg(db, owner, trip.id, leg('sideways', CALGARY, BREMEN)), 'errors.invalidSegment')
    await expectInvalid(() => addLeg(db, owner, trip.id, leg('out', { ...CALGARY, name: ' ' }, BREMEN)), 'errors.nameRequired')
    await expectInvalid(() => addLeg(db, owner, trip.id, {
      ...leg('out', CALGARY, BREMEN),
      toLat: '',
    }), 'errors.invalidCoordinates')
    await expectInvalid(() => addLeg(db, owner, trip.id, leg('out', CALGARY, BREMEN, { mode: 'teleport' })), 'errors.invalidMode')
  })

  it('renumbers what is left after a delete, moves within its stretch and joins the end of a new one', async () => {
    const trip = await createTrip(db, owner, { title: 'Europe', startDate: '2025-10-18' })
    const a = (await addLeg(db, owner, trip.id, leg('out', CALGARY, FRANKFURT)))!
    const b = (await addLeg(db, owner, trip.id, leg('out', FRANKFURT, BREMEN)))!
    const c = (await addLeg(db, owner, trip.id, leg('out', BREMEN, CALGARY)))!

    expect(await moveLeg(db, owner, c.id, 'up')).toBe(true)
    expect(await moveLeg(db, owner, a.id, 'up')).toBe(false)
    expect((await legsOf(db, [trip.id])).map(row => row.id)).toEqual([a.id, c.id, b.id])

    expect(await deleteLeg(db, owner, c.id)).toBe(true)
    expect((await legsOf(db, [trip.id])).map(row => row.position)).toEqual([1, 2])

    const back = (await addLeg(db, owner, trip.id, leg('back', BREMEN, CALGARY)))!
    expect((await updateLeg(db, owner, a.id, leg('back', CALGARY, FRANKFURT)))?.position).toBe(back.position + 1)
    expect((await legsOf(db, [trip.id])).find(row => row.id === b.id)?.position).toBe(1)
  })

  it('goes with its stop and its trip', async () => {
    const trip = await createTrip(db, owner, { title: 'Europe', startDate: '2025-10-18' })
    const stop = (await addStop(db, owner, trip.id, { name: 'Prague' }))!
    await addLeg(db, owner, trip.id, leg('arrive', BREMEN, FRANKFURT, { stopId: stop.id }))
    await addLeg(db, owner, trip.id, leg('out', CALGARY, BREMEN))

    await deleteStop(db, owner, stop.id)
    expect((await legsOf(db, [trip.id])).map(row => row.segment)).toEqual(['out'])

    await deleteTrip(db, owner, trip.id)
    expect(await legsOf(db, [trip.id])).toEqual([])
  })
})

describe('replaceStretch', () => {
  const ends = (from: typeof CALGARY, to: typeof CALGARY) => {
    const { segment: _, ...rest } = leg('arrive', from, to, { mode: 'train' })
    return rest
  }

  it('puts a new chain in place of the stretch and leaves the others alone', async () => {
    const trip = await createTrip(db, owner, { title: 'Europe', startDate: '2025-10-18' })
    const stop = (await addStop(db, owner, trip.id, { name: 'Prague' }))!
    const other = (await addStop(db, owner, trip.id, { name: 'Vienna' }))!
    await addLeg(db, owner, trip.id, leg('arrive', CALGARY, FRANKFURT, { stopId: stop.id }))
    const kept = (await addLeg(db, owner, trip.id, leg('arrive', BREMEN, FRANKFURT, { stopId: other.id })))!
    const out = (await addLeg(db, owner, trip.id, leg('out', CALGARY, BREMEN)))!

    const chain = (await replaceStretch(db, owner, trip.id, 'arrive', stop.id, [
      ends(BREMEN, FRANKFURT),
      ends(FRANKFURT, CALGARY),
    ]))!

    expect(chain.map(row => [
      row.fromName,
      row.toName,
      row.position,
      row.mode,
      row.stopId,
    ])).toEqual([
      [
        'Bremen',
        'Frankfurt',
        1,
        'train',
        stop.id,
      ],
      [
        'Frankfurt',
        'Calgary',
        2,
        'train',
        stop.id,
      ],
    ])
    expect((await legsOf(db, [trip.id])).map(row => row.id).sort()).toEqual([
      kept.id,
      out.id,
      ...chain.map(row => row.id),
    ].sort())
  })

  it('keeps the old legs when one of the new ones won\'t do', async () => {
    const trip = await createTrip(db, owner, { title: 'Europe', startDate: '2025-10-18' })
    const stop = (await addStop(db, owner, trip.id, { name: 'Prague' }))!
    const old = (await addLeg(db, owner, trip.id, leg('arrive', CALGARY, FRANKFURT, { stopId: stop.id })))!

    await expectInvalid(() => replaceStretch(db, owner, trip.id, 'arrive', stop.id, [
      ends(BREMEN, FRANKFURT),
      {
        ...ends(FRANKFURT, CALGARY),
        toLat: 200,
      },
    ]), 'errors.invalidCoordinates')
    expect((await legsOf(db, [trip.id])).map(row => row.id)).toEqual([old.id])
  })
})

describe('legInTrip', () => {
  it('knows a leg only on its own trip', async () => {
    const trip = await createTrip(db, owner, { title: 'Europe', startDate: '2025-10-18' })
    const other = await createTrip(db, owner, { title: 'Elsewhere', startDate: '2025-01-01' })
    const mine = (await addLeg(db, owner, trip.id, leg('out', CALGARY, BREMEN)))!

    expect(await legInTrip(db, owner, mine.id, trip.id)).toBe(true)
    expect(await legInTrip(db, owner, mine.id, other.id)).toBe(false)
    expect(await legInTrip(db, owner, mine.id + 1, trip.id)).toBe(false)
  })
})

describe('base stops', () => {
  it('marks a stop the trip ran from, off by default', async () => {
    const trip = await createTrip(db, owner, { title: 'Europe', startDate: '2025-10-18' })

    expect(((await addStop(db, owner, trip.id, { name: 'Butjadingen', base: 'true' }))!).base).toBe(true)
    expect(((await addStop(db, owner, trip.id, { name: 'Copenhagen', base: 'on' }))!).base).toBe(true)
    expect(((await addStop(db, owner, trip.id, { name: 'Prague' }))!).base).toBe(false)
    expect(((await addStop(db, owner, trip.id, { name: 'Leipzig', base: 'false' }))!).base).toBe(false)
  })
})
