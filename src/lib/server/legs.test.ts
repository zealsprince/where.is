import type { MessageKey } from '#lib/i18n/index.ts'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDb } from './db/client.ts'
import { runMigrations } from './db/migrate.ts'
import { addLeg, deleteLeg, legsOf, moveLeg, updateLeg } from './legs.ts'
import { addStop, createTrip, deleteStop, deleteTrip, ValidationError } from './trips.ts'

let db: ReturnType<typeof createDb>

beforeEach(() => {
  db = createDb(':memory:')
  runMigrations(db)
})

function expectInvalid(run: () => unknown, key: MessageKey) {
  try {
    run()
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
  it('keeps the legs of a stretch in the order they were added, each stretch on its own', () => {
    const trip = createTrip(db, { title: 'Europe', startDate: '2025-10-18' })
    const first = addLeg(db, trip.id, leg('out', CALGARY, FRANKFURT, { mode: 'flight', date: '2025-10-18', label: 'OCN 77' }))
    const second = addLeg(db, trip.id, leg('out', FRANKFURT, BREMEN, { mode: 'flight' }))
    const home = addLeg(db, trip.id, leg('back', BREMEN, CALGARY))

    expect([first.position, second.position, home.position]).toEqual([1, 2, 1])
    expect(first).toMatchObject({
      segment: 'out',
      stopId: null,
      mode: 'flight',
      label: 'OCN 77',
      date: '2025-10-18',
    })
    expect(legsOf(db, [trip.id]).map(row => row.toName)).toEqual(['Calgary', 'Frankfurt', 'Bremen'])
  })

  it('ties an arrive leg to a stop of the same trip and nothing else', () => {
    const trip = createTrip(db, { title: 'Europe', startDate: '2025-10-18' })
    const other = createTrip(db, { title: 'Elsewhere', startDate: '2025-01-01' })
    const stop = addStop(db, trip.id, { name: 'Prague' })
    const foreign = addStop(db, other.id, { name: 'Lisbon' })

    expect(addLeg(db, trip.id, leg('arrive', BREMEN, FRANKFURT, { stopId: stop.id })).stopId).toBe(stop.id)
    expectInvalid(() => addLeg(db, trip.id, leg('arrive', BREMEN, FRANKFURT)), 'errors.invalidStop')
    expectInvalid(() => addLeg(db, trip.id, leg('arrive', BREMEN, FRANKFURT, { stopId: foreign.id })), 'errors.invalidStop')
    expect(addLeg(db, trip.id, leg('out', CALGARY, BREMEN, { stopId: stop.id })).stopId).toBeNull()
  })

  it('needs a segment it knows, both names, both ends on the map and a mode it knows', () => {
    const trip = createTrip(db, { title: 'Europe', startDate: '2025-10-18' })

    expectInvalid(() => addLeg(db, trip.id, leg('sideways', CALGARY, BREMEN)), 'errors.invalidSegment')
    expectInvalid(() => addLeg(db, trip.id, leg('out', { ...CALGARY, name: ' ' }, BREMEN)), 'errors.nameRequired')
    expectInvalid(() => addLeg(db, trip.id, {
      ...leg('out', CALGARY, BREMEN),
      toLat: '',
    }), 'errors.invalidCoordinates')
    expectInvalid(() => addLeg(db, trip.id, leg('out', CALGARY, BREMEN, { mode: 'teleport' })), 'errors.invalidMode')
  })

  it('renumbers what is left after a delete, moves within its stretch and joins the end of a new one', () => {
    const trip = createTrip(db, { title: 'Europe', startDate: '2025-10-18' })
    const a = addLeg(db, trip.id, leg('out', CALGARY, FRANKFURT))
    const b = addLeg(db, trip.id, leg('out', FRANKFURT, BREMEN))
    const c = addLeg(db, trip.id, leg('out', BREMEN, CALGARY))

    expect(moveLeg(db, c.id, 'up')).toBe(true)
    expect(moveLeg(db, a.id, 'up')).toBe(false)
    expect(legsOf(db, [trip.id]).map(row => row.id)).toEqual([a.id, c.id, b.id])

    expect(deleteLeg(db, c.id)).toBe(true)
    expect(legsOf(db, [trip.id]).map(row => row.position)).toEqual([1, 2])

    const back = addLeg(db, trip.id, leg('back', BREMEN, CALGARY))
    expect(updateLeg(db, a.id, leg('back', CALGARY, FRANKFURT))?.position).toBe(back.position + 1)
    expect(legsOf(db, [trip.id]).find(row => row.id === b.id)?.position).toBe(1)
  })

  it('goes with its stop and its trip', () => {
    const trip = createTrip(db, { title: 'Europe', startDate: '2025-10-18' })
    const stop = addStop(db, trip.id, { name: 'Prague' })
    addLeg(db, trip.id, leg('arrive', BREMEN, FRANKFURT, { stopId: stop.id }))
    addLeg(db, trip.id, leg('out', CALGARY, BREMEN))

    deleteStop(db, stop.id)
    expect(legsOf(db, [trip.id]).map(row => row.segment)).toEqual(['out'])

    deleteTrip(db, trip.id)
    expect(legsOf(db, [trip.id])).toEqual([])
  })
})

describe('base stops', () => {
  it('marks a stop the trip ran from, off by default', () => {
    const trip = createTrip(db, { title: 'Europe', startDate: '2025-10-18' })

    expect(addStop(db, trip.id, { name: 'Butjadingen', base: 'true' }).base).toBe(true)
    expect(addStop(db, trip.id, { name: 'Copenhagen', base: 'on' }).base).toBe(true)
    expect(addStop(db, trip.id, { name: 'Prague' }).base).toBe(false)
    expect(addStop(db, trip.id, { name: 'Leipzig', base: 'false' }).base).toBe(false)
  })
})
