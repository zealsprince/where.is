import type { LadderPlace } from '#lib/stations.ts'
import type { Email } from './email.ts'
import type { Place } from './geocode.ts'
import type { LngLat } from './legs.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { asc, eq } from 'drizzle-orm'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addDayTripCommand,
  addDayTripPinCommand,
  addJournalEntryCommand,
  addLegCommand,
  addPhotosCommand,
  addStopCommand,
  buildTripFromPingsCommand,
  createDestinationCommand,
  createPingCommand,
  createTripCommand,
  deleteDayTripPinCommand,
  planDestinationCommand,
  setStretchCommand,
  updateDayTripCommand,
  updateDestinationCommand,
  updateLegCommand,
  updateStopCommand,
  updateTripCommand,
} from './commands.ts'
import { addDayTrip } from './daytrips.ts'
import { createDb } from './db/client.ts'
import { runMigrations } from './db/migrate.ts'
import { notifications, photos, pings, stops, users } from './db/schema.ts'
import { createDestination } from './destinations.ts'
import { addLeg, legsOf, setLegRoute } from './legs.ts'
import { processOutbox } from './notifications.ts'
import { createLocalStorage } from './storage/client.ts'
import { follow, followDestination } from './subscriptions.ts'
import { addStop, createTrip, ValidationError } from './trips.ts'

vi.mock('$app/env/private', () => ({
  ORIGIN: 'https://where.example',
  OWNER_EMAIL: 'owner@example.com',
  RESEND_API_KEY: undefined,
  ORS_API_KEY: undefined,
  EMAIL_FROM: 'test@example.com',
}))

let db: ReturnType<typeof createDb>

beforeEach(() => {
  db = createDb(':memory:')
  runMigrations(db)

  // Following everything puts the guest on the list for every trip and ping that isn't private
  const guest = db.insert(users).values({ email: 'guest@example.com' }).returning().get()
  follow(db, guest.id, null)
})

const outbox = () => db.select({ kind: notifications.kind, refId: notifications.refId, count: notifications.count }).from(notifications).all()

function geocoder(place: Place | null) {
  const queries: string[] = []
  const geocode = async (query: string) => {
    queries.push(query)
    return place
  }
  return { queries, geocode }
}

const porto = { lat: 41.15, lng: -8.61, country: 'Portugal' }

// Answers every routing request with the same line, and keeps the points it was asked through
function router(path: LngLat[] | null) {
  const calls: LngLat[][] = []
  const profiles: (string | undefined)[] = []
  const route = async (points: readonly LngLat[], options?: { profile?: string }) => {
    calls.push([...points])
    profiles.push(options?.profile)
    return path
  }
  return { calls, profiles, route }
}

describe('createTripCommand', () => {
  it('tells followers about a trip that isn\'t private', () => {
    createTripCommand(db, { title: 'Hidden', startDate: '2026-05-01', visibility: 'private' })
    expect(outbox()).toEqual([])

    createTripCommand(db, { title: 'Portugal', startDate: '2026-05-01' })
    expect(outbox().map(row => row.kind)).toEqual(['trip'])
  })

  it('stays quiet when notify is off', () => {
    const trip = createTripCommand(db, { title: 'Portugal', startDate: '2026-05-01' }, { notify: false })
    expect(trip.title).toBe('Portugal')
    expect(outbox()).toEqual([])
  })
})

describe('updateTripCommand', () => {
  it('tells followers only when a private trip goes visible', () => {
    const trip = createTrip(db, { title: 'Portugal', startDate: '2026-05-01', visibility: 'private' })

    updateTripCommand(db, trip.id, { title: 'Portugal', startDate: '2026-05-01', visibility: 'private' })
    expect(outbox()).toEqual([])

    expect(updateTripCommand(db, trip.id, { title: 'Portugal', startDate: '2026-05-01', visibility: 'guests' })?.visibility).toBe('guests')
    expect(outbox().map(row => row.kind)).toEqual(['trip'])

    updateTripCommand(db, trip.id, { title: 'Portugal', startDate: '2026-05-01', visibility: 'public' })
    expect(outbox()).toHaveLength(1)
  })

  it('stays quiet on the transition when notify is off', () => {
    const trip = createTrip(db, { title: 'Portugal', startDate: '2026-05-01', visibility: 'private' })
    updateTripCommand(db, trip.id, { title: 'Portugal', startDate: '2026-05-01', visibility: 'guests' }, { notify: false })
    expect(outbox()).toEqual([])
  })
})

describe('addStopCommand', () => {
  let tripId: number

  beforeEach(() => {
    tripId = createTrip(db, { title: 'Portugal', startDate: '2026-05-01' }).id
  })

  it('fills the coordinates and country from the geocoder', async () => {
    const { queries, geocode } = geocoder(porto)
    const { stop, geocodeFailed } = await addStopCommand(db, tripId, { name: ' Porto ', country: '' }, { geocode })

    expect(queries).toEqual(['Porto'])
    expect(stop).toMatchObject({
      name: 'Porto',
      lat: 41.15,
      lng: -8.61,
      country: 'Portugal',
    })
    expect(geocodeFailed).toBe(false)
  })

  it('reports geocodeFailed when the geocoder finds nothing and saves the stop anyway', async () => {
    const { queries, geocode } = geocoder(null)
    const { stop, geocodeFailed } = await addStopCommand(db, tripId, { name: 'Porto', country: 'Portugal' }, { geocode })

    expect(queries).toEqual(['Porto, Portugal'])
    expect(stop).toMatchObject({ lat: null, lng: null })
    expect(geocodeFailed).toBe(true)
  })

  it('skips geocoding when coordinates are given', async () => {
    const { queries, geocode } = geocoder(porto)
    const { stop, geocodeFailed } = await addStopCommand(db, tripId, { name: 'Porto', lat: '41.1', lng: '-8.6' }, { geocode })

    expect(queries).toEqual([])
    expect(stop).toMatchObject({ lat: 41.1, lng: -8.6, country: null })
    expect(geocodeFailed).toBe(false)
  })

  it('leaves the found place on the input when validation fails', async () => {
    const { geocode } = geocoder(porto)
    const input = {
      name: 'Porto',
      country: '',
      lat: '',
      lng: '',
      arriveOn: 'soon',
    }

    await expect(addStopCommand(db, tripId, input, { geocode })).rejects.toBeInstanceOf(ValidationError)
    expect(input).toMatchObject({ lat: '41.15', lng: '-8.61', country: 'Portugal' })
  })
})

describe('updateStopCommand', () => {
  let stopId: number

  beforeEach(() => {
    const tripId = createTrip(db, { title: 'Portugal', startDate: '2026-05-01' }).id
    stopId = addStop(db, tripId, { name: 'Lisbon', lat: '38.7', lng: '-9.1' }).id
  })

  it('looks the place up again when the coordinates are cleared', async () => {
    const { queries, geocode } = geocoder(porto)
    const { stop, geocodeFailed } = await updateStopCommand(db, stopId, { name: 'Porto', lat: '', lng: '' }, { geocode })

    expect(queries).toEqual(['Porto'])
    expect(stop).toMatchObject({
      name: 'Porto',
      lat: 41.15,
      lng: -8.61,
      country: 'Portugal',
    })
    expect(geocodeFailed).toBe(false)
  })

  it('keeps the coordinates it was given without asking', async () => {
    const { queries, geocode } = geocoder(porto)
    const { stop } = await updateStopCommand(db, stopId, { name: 'Lisboa', lat: '38.7', lng: '-9.1' }, { geocode })

    expect(queries).toEqual([])
    expect(stop).toMatchObject({ name: 'Lisboa', lat: 38.7, lng: -9.1 })
  })

  it('reports geocodeFailed and saves the stop without coordinates', async () => {
    const { geocode } = geocoder(null)
    const { stop, geocodeFailed } = await updateStopCommand(db, stopId, { name: 'Nowhere', lat: '', lng: '' }, { geocode })

    expect(stop).toMatchObject({ name: 'Nowhere', lat: null, lng: null })
    expect(geocodeFailed).toBe(true)
  })
})

describe('addDayTripPinCommand', () => {
  it('looks the pin up next to its base stop', async () => {
    const tripId = createTrip(db, { title: 'Portugal', startDate: '2026-05-01' }).id
    const lisbon = addStop(db, tripId, { name: 'Lisbon', country: 'Portugal' })
    const sintra = addDayTrip(db, lisbon.id, { title: 'Sintra' })!
    const { queries, geocode } = geocoder({ lat: 38.79, lng: -9.39, country: 'Portugal' })

    const { pin, geocodeFailed } = await addDayTripPinCommand(db, sintra.id, { name: 'Pena Palace', lat: '', lng: '' }, { geocode })
    expect(queries).toEqual(['Pena Palace, Portugal'])
    expect(pin).toMatchObject({ lat: 38.79, lng: -9.39 })
    expect(geocodeFailed).toBe(false)
  })
})

describe('routing a day trip', () => {
  let lisbon: number

  beforeEach(() => {
    const tripId = createTrip(db, { title: 'Portugal', startDate: '2026-05-01' }).id
    lisbon = addStop(db, tripId, { name: 'Lisbon', lat: '38.7', lng: '-9.1' }).id
  })

  const pin = (name: string, lat: string, lng: string) => ({ name, lat, lng })

  it('follows the roads out from the base through the pins and back', async () => {
    const roads = router([
      [-9.1, 38.7],
      [-9.39, 38.79],
      [-9.1, 38.7],
    ])
    const dayTrip = await addDayTripCommand(db, lisbon, { title: 'Sintra', mode: 'road' }, roads)
    expect(roads.calls).toEqual([])

    await addDayTripPinCommand(db, dayTrip!.id, pin('Sintra', '38.79', '-9.39'), roads)
    expect(roads.calls).toEqual([
      [
        [-9.1, 38.7],
        [-9.39, 38.79],
        [-9.1, 38.7],
      ],
    ])
    expect(roads.profiles).toEqual(['driving-car'])
  })

  it('drops the path for a ship and when the last pin goes', async () => {
    const roads = router([
      [-9.1, 38.7],
      [-9.39, 38.79],
    ])
    const dayTrip = await addDayTripCommand(db, lisbon, { title: 'Sintra', mode: 'road' }, roads)
    const { pin: sintra } = await addDayTripPinCommand(db, dayTrip!.id, pin('Sintra', '38.79', '-9.39'), roads)

    const sail = await updateDayTripCommand(db, dayTrip!.id, { title: 'Sintra', mode: 'ship' }, roads)
    expect(sail?.mode).toBe('ship')
    expect(sail?.path).toBeNull()

    const drive = await updateDayTripCommand(db, dayTrip!.id, { title: 'Sintra', mode: 'road' }, roads)
    expect(drive?.path).toHaveLength(2)

    await deleteDayTripPinCommand(db, sintra!.id, roads)
    expect(roads.calls).toHaveLength(2)
  })

  it('keeps its mode when an edit leaves the mode out', async () => {
    const dayTrip = await addDayTripCommand(db, lisbon, { title: 'Sintra', mode: 'train' }, router(null))
    const renamed = await updateDayTripCommand(db, dayTrip!.id, { title: 'Sintra and Cascais' }, router(null))

    expect(renamed?.mode).toBe('train')
  })

  it('goes again when its base moves', async () => {
    const roads = router([
      [-9.1, 38.7],
      [-9.39, 38.79],
    ])
    const dayTrip = await addDayTripCommand(db, lisbon, { title: 'Sintra', mode: 'road' }, roads)
    await addDayTripPinCommand(db, dayTrip!.id, pin('Sintra', '38.79', '-9.39'), roads)

    await updateStopCommand(db, lisbon, { name: 'Lisbon', lat: '38.71', lng: '-9.14' }, roads)
    expect(roads.calls.at(-1)?.[0]).toEqual([-9.14, 38.71])

    await updateStopCommand(db, lisbon, { name: 'Lisboa', lat: '38.71', lng: '-9.14' }, roads)
    expect(roads.calls).toHaveLength(2)
  })
})

// Answers from a list of known places by name, and counts the waits between lookups
function atlas(places: Record<string, { lat: number, lng: number }>) {
  const queries: string[] = []
  const pauses: number[] = []
  return {
    queries,
    pauses,
    geocode: async (query: string) => {
      queries.push(query)
      const place = places[query]
      return place
        ? { ...place, country: null }
        : null
    },
    pause: async (ms: number) => {
      pauses.push(ms)
    },
  }
}

const STATIONS = {
  'Bremen Hbf': { lat: 53.08, lng: 8.81 },
  'Hamburg Hbf': { lat: 53.55, lng: 10.01 },
  'Copenhagen H': { lat: 55.67, lng: 12.56 },
}

describe('addLegCommand and updateLegCommand', () => {
  let tripId: number

  beforeEach(() => {
    tripId = createTrip(db, { title: 'Europe', startDate: '2025-10-18' }).id
  })

  const ends = (extra: Record<string, string> = {}) => ({
    segment: 'out',
    fromName: 'Bremen Hbf',
    fromLat: '',
    fromLng: '',
    toName: 'Hamburg Hbf',
    toLat: '',
    toLng: '',
    ...extra,
  })

  it('looks up both ends by name, a second apart', async () => {
    const lookup = atlas(STATIONS)
    const leg = await addLegCommand(db, tripId, ends({ mode: 'train' }), lookup)

    expect(lookup.queries).toEqual(['Bremen Hbf', 'Hamburg Hbf'])
    expect(lookup.pauses).toEqual([1000])
    expect(leg).toMatchObject({ fromLat: 53.08, toLng: 10.01, mode: 'train' })
  })

  it('keeps coordinates it was given and names an end it can\'t find', async () => {
    const lookup = atlas(STATIONS)
    const leg = await addLegCommand(db, tripId, ends({ fromLat: '53', fromLng: '8.8' }), lookup)

    expect(lookup.queries).toEqual(['Hamburg Hbf'])
    expect(lookup.pauses).toEqual([])
    expect(leg).toMatchObject({ fromLat: 53, fromLng: 8.8 })

    const error = await updateLegCommand(db, leg.id, ends({ toName: 'Atlantis' }), lookup).catch(caught => caught)
    expect(error).toBeInstanceOf(ValidationError)
    expect(error).toMatchObject({
      key: 'errors.legPlaceNotFound',
      params: { name: 'Atlantis' },
    })
  })

  const placed = ends({
    fromLat: '53.08',
    fromLng: '8.81',
    toLat: '53.55',
    toLng: '10.01',
  })

  it('follows the roads on a leg by road and keeps a ship straight', async () => {
    const roads = router([
      [8.81, 53.08],
      [9.5, 53.3],
      [10.01, 53.55],
    ])
    const drive = await addLegCommand(db, tripId, { ...placed, mode: 'road' }, roads)

    expect(roads.calls).toEqual([
      [
        [8.81, 53.08],
        [10.01, 53.55],
      ],
    ])
    expect(drive.path).toEqual([
      [8.81, 53.08],
      [9.5, 53.3],
      [10.01, 53.55],
    ])

    const sail = await updateLegCommand(db, drive.id, { ...placed, mode: 'ship' }, roads)
    expect(roads.calls).toHaveLength(1)
    expect(sail?.path).toBeNull()
  })

  it('follows the track on a leg by train', async () => {
    const tracks = router([
      [8.81, 53.08],
      [10.01, 53.55],
    ])
    const ride = await addLegCommand(db, tripId, { ...placed, mode: 'train' }, tracks)

    expect(tracks.profiles).toEqual(['rail'])
    expect(ride.path).toHaveLength(2)
  })

  it('follows the trails on a leg on foot', async () => {
    const trails = router([
      [8.81, 53.08],
      [10.01, 53.55],
    ])
    await addLegCommand(db, tripId, { ...placed, mode: 'road' }, trails)
    const walk = await addLegCommand(db, tripId, { ...placed, mode: 'hike' }, trails)

    expect(trails.profiles).toEqual(['driving-car', 'foot-hiking'])
    expect(walk.path).toHaveLength(2)
  })

  it('goes back to a straight line when the roads can\'t be found', async () => {
    const leg = await addLegCommand(db, tripId, { ...placed, mode: 'road' }, router(null))

    expect(leg.path).toBeNull()
  })

  it('keeps the points a leg is bent through until the form moves an end', async () => {
    const roads = router([
      [8.81, 53.08],
      [10.01, 53.55],
    ])
    const leg = await addLegCommand(db, tripId, {
      ...placed,
      fromLat: '53.1',
      fromLng: '8.8',
      mode: 'road',
    }, roads)
    setLegRoute(db, leg.id, {
      via: [
        [9.2, 53.4],
      ],
      path: null,
    })

    const kept = await updateLegCommand(db, leg.id, {
      ...placed,
      fromLat: '53.1',
      fromLng: '8.8',
      mode: 'road',
      label: 'A1',
    }, roads)
    expect(kept?.via).toEqual([
      [9.2, 53.4],
    ])

    const moved = await updateLegCommand(db, leg.id, { ...placed, mode: 'road' }, roads)
    expect(moved?.via).toBeNull()
    expect(roads.calls.at(-1)).toEqual([
      [8.81, 53.08],
      [10.01, 53.55],
    ])
  })
})

describe('setStretchCommand', () => {
  let tripId: number
  let butjadingen: number
  let copenhagen: number

  const BUTJADINGEN = { name: 'Butjadingen', lat: 53.56, lng: 8.3 }
  const COPENHAGEN = { name: 'Copenhagen', lat: 55.68, lng: 12.57 }
  const typed = (name: string) => ({ name, lat: null, lng: null })
  const by = (mode: string | null, more: { id?: number, label?: string, date?: string, via?: unknown[] } = {}) => ({
    id: null,
    mode,
    label: '',
    date: '',
    via: [],
    ...more,
  })

  beforeEach(() => {
    tripId = createTrip(db, { title: 'Europe', startDate: '2025-10-18', mode: 'flight' }).id
    butjadingen = addStop(db, tripId, { name: 'Butjadingen', lat: '53.56', lng: '8.3' }).id
    copenhagen = addStop(db, tripId, {
      name: 'Copenhagen',
      lat: '55.68',
      lng: '12.57',
      arrivedBy: 'train',
    }).id
  })

  it('joins the places into a stop in place of the old legs, looking up only the ones I typed', async () => {
    addLeg(db, tripId, {
      segment: 'arrive',
      stopId: copenhagen,
      fromName: 'Somewhere',
      fromLat: 1,
      fromLng: 1,
      toName: 'Copenhagen',
      toLat: 55.68,
      toLng: 12.57,
    })
    const lookup = atlas(STATIONS)

    await setStretchCommand(db, tripId, {
      segment: 'arrive',
      stopId: String(copenhagen),
      places: [
        typed('Ignored'),
        typed('Bremen Hbf'),
        { name: 'Hamburg Hbf', lat: 53.55, lng: 10.01 },
        typed('Copenhagen H'),
        typed('Ignored'),
      ],
      legs: [
        by(null),
        by('road'),
        by('train', { label: 'ICE 33' }),
        by(null),
      ],
    }, lookup)

    expect(lookup.queries).toEqual(['Bremen Hbf', 'Copenhagen H'])
    expect(lookup.pauses).toEqual([1000])
    expect(legsOf(db, [tripId]).map(leg => [
      leg.fromName,
      leg.toName,
      leg.mode,
      leg.label,
      leg.position,
    ])).toEqual([
      [
        'Butjadingen',
        'Bremen Hbf',
        'train',
        null,
        1,
      ],
      [
        'Bremen Hbf',
        'Hamburg Hbf',
        'road',
        null,
        2,
      ],
      [
        'Hamburg Hbf',
        'Copenhagen H',
        'train',
        'ICE 33',
        3,
      ],
      [
        'Copenhagen H',
        'Copenhagen',
        'train',
        null,
        4,
      ],
    ])
  })

  it('starts the way out wherever I say and ends it at the first stop, in the trip\'s mode', async () => {
    await setStretchCommand(db, tripId, {
      segment: 'out',
      places: [
        { name: 'Calgary', lat: 51.05, lng: -114.07 },
        typed('Ignored'),
      ],
      legs: [
        by(null, { date: '2025-10-18' }),
      ],
    }, atlas(STATIONS))

    expect(legsOf(db, [tripId]).map(leg => [
      leg.segment,
      leg.stopId,
      leg.fromName,
      leg.toName,
      leg.mode,
      leg.date,
    ])).toEqual([
      [
        'out',
        null,
        'Calgary',
        'Butjadingen',
        'flight',
        '2025-10-18',
      ],
    ])
  })

  it('keeps the bends and roads of a leg whose ends and mode didn\'t change, and routes the rest', async () => {
    const kept = addLeg(db, tripId, {
      segment: 'arrive',
      stopId: copenhagen,
      fromName: 'Butjadingen',
      fromLat: 53.56,
      fromLng: 8.3,
      toName: 'Copenhagen',
      toLat: 55.68,
      toLng: 12.57,
      mode: 'road',
    })
    setLegRoute(db, kept.id, {
      via: [
        [10, 54],
      ],
      path: [
        [8.3, 53.56],
        [10, 54],
        [12.57, 55.68],
      ],
    })
    const roads = router([
      [0, 0],
      [1, 1],
    ])

    await setStretchCommand(db, tripId, {
      segment: 'arrive',
      stopId: String(copenhagen),
      places: [BUTJADINGEN, COPENHAGEN],
      legs: [
        by('road', {
          id: kept.id,
          via: [
            [10, 54],
          ],
        }),
      ],
    }, {
      ...atlas(STATIONS),
      route: roads.route,
    })

    expect(roads.calls).toEqual([])
    expect(legsOf(db, [tripId]).map(leg => [leg.via, leg.path])).toEqual([
      [
        [
          [10, 54],
        ],
        [
          [8.3, 53.56],
          [10, 54],
          [12.57, 55.68],
        ],
      ],
    ])

    const [now] = legsOf(db, [tripId])
    await setStretchCommand(db, tripId, {
      segment: 'arrive',
      stopId: String(copenhagen),
      places: [
        BUTJADINGEN,
        typed('Bremen Hbf'),
        COPENHAGEN,
      ],
      legs: [
        by('road', { id: now.id }),
        by('road'),
      ],
    }, {
      ...atlas(STATIONS),
      route: roads.route,
    })

    expect(roads.calls).toHaveLength(2)
    expect(legsOf(db, [tripId]).map(leg => leg.via)).toEqual([null, null])
  })

  it('keeps a track I recorded through a new mode, a nudged hut and a new label, without routing it', async () => {
    const trails = router([
      [0, 0],
      [1, 1],
    ])
    const day1 = [
      [8.3, 53.56],
      [9.4, 53.5],
      [10, 54],
    ]
    const day2 = [
      [10, 54],
      [11.5, 55.2],
      [12.57, 55.68],
    ]
    const hut = { name: 'Hut', lat: 54, lng: 10 }
    const [first, second] = await setStretchCommand(db, tripId, {
      segment: 'arrive',
      stopId: String(copenhagen),
      places: [BUTJADINGEN, hut, COPENHAGEN],
      legs: [
        {
          ...by('hike'),
          track: day1,
          ascent: 640,
        },
        {
          ...by('hike'),
          track: day2,
          ascent: null,
        },
      ],
    }, {
      ...atlas(STATIONS),
      route: trails.route,
    })

    expect(trails.calls).toEqual([])
    expect([first.path, first.recorded, first.ascent]).toEqual([day1, true, 640])
    expect([second.path, second.recorded, second.ascent]).toEqual([day2, true, null])

    await setStretchCommand(db, tripId, {
      segment: 'arrive',
      stopId: String(copenhagen),
      places: [
        BUTJADINGEN,
        { ...hut, lat: 54.1 },
        COPENHAGEN,
      ],
      legs: [
        by('road', { id: first.id }),
        by('hike', { id: second.id }),
      ],
    }, {
      ...atlas(STATIONS),
      route: trails.route,
    })

    const [walked] = legsOf(db, [tripId])
    expect(trails.calls).toEqual([])
    expect([
      walked.mode,
      walked.path,
      walked.recorded,
      walked.ascent,
    ]).toEqual(['road', day1, true, 640])

    const named = await updateLegCommand(db, walked.id, {
      segment: 'arrive',
      stopId: copenhagen,
      fromName: walked.fromName,
      fromLat: walked.fromLat,
      fromLng: walked.fromLng,
      toName: walked.toName,
      toLat: walked.toLat,
      toLng: walked.toLng,
      mode: 'hike',
      label: 'Day one',
    }, { route: trails.route })
    expect(trails.calls).toEqual([])
    expect(named?.path).toEqual(day1)
  })

  it('routes a leg again once its track is forgotten', async () => {
    const trails = router([
      [0, 0],
      [1, 1],
    ])
    const options = {
      ...atlas(STATIONS),
      route: trails.route,
    }
    const track = [
      [8.3, 53.56],
      [10, 55],
      [12.57, 55.68],
    ]
    await setStretchCommand(db, tripId, {
      segment: 'arrive',
      stopId: String(copenhagen),
      places: [BUTJADINGEN, COPENHAGEN],
      legs: [
        {
          ...by('hike'),
          track,
          ascent: 300,
        },
      ],
    }, options)

    // The page sends a forgotten track's leg without its id
    const [leg] = await setStretchCommand(db, tripId, {
      segment: 'arrive',
      stopId: String(copenhagen),
      places: [BUTJADINGEN, COPENHAGEN],
      legs: [
        by('hike'),
      ],
    }, options)

    expect(trails.profiles).toEqual(['foot-hiking'])
    expect([leg.path, leg.recorded, leg.ascent]).toEqual([
      [
        [0, 0],
        [1, 1],
      ],
      false,
      null,
    ])
  })

  it('turns away a track that isn\'t a line', async () => {
    await expect(setStretchCommand(db, tripId, {
      segment: 'arrive',
      stopId: String(copenhagen),
      places: [BUTJADINGEN, COPENHAGEN],
      legs: [
        {
          ...by('hike'),
          track: [
            [8.3, 53.56],
          ],
        },
      ],
    }, atlas(STATIONS))).rejects.toThrow()
  })

  it('routes a road leg again through the bends I moved', async () => {
    const roads = router([
      [0, 0],
      [1, 1],
    ])
    const options = {
      ...atlas(STATIONS),
      route: roads.route,
    }
    const [leg] = await setStretchCommand(db, tripId, {
      segment: 'arrive',
      stopId: String(copenhagen),
      places: [BUTJADINGEN, COPENHAGEN],
      legs: [
        by('road'),
      ],
    }, options)

    await setStretchCommand(db, tripId, {
      segment: 'arrive',
      stopId: String(copenhagen),
      places: [BUTJADINGEN, COPENHAGEN],
      legs: [
        by('road', {
          id: leg.id,
          via: [
            [10, 54],
          ],
        }),
      ],
    }, options)

    expect(roads.calls.at(-1)).toEqual([
      [8.3, 53.56],
      [10, 54],
      [12.57, 55.68],
    ])
    expect(legsOf(db, [tripId]).map(each => [each.via, each.path])).toEqual([
      [
        [
          [10, 54],
        ],
        [
          [0, 0],
          [1, 1],
        ],
      ],
    ])
  })

  it('names a point I dropped on the map from where it lies', async () => {
    const lookup = atlas(STATIONS)
    const spots: number[][] = []
    const reverseGeocode = async (lat: number, lng: number) => {
      spots.push([lat, lng])
      return lat > 54
        ? null
        : { place: 'Hamburg', country: 'Germany' }
    }

    await setStretchCommand(db, tripId, {
      segment: 'arrive',
      stopId: String(copenhagen),
      places: [
        BUTJADINGEN,
        { name: '', lat: 53.55, lng: 10.01 },
        { name: '', lat: 54.5, lng: 11.2 },
        COPENHAGEN,
      ],
      legs: [
        by('train'),
        by('train'),
        by('train'),
      ],
    }, { ...lookup, reverseGeocode })

    expect(spots).toEqual([
      [53.55, 10.01],
      [54.5, 11.2],
    ])
    expect(lookup.pauses).toEqual([1000])
    expect(legsOf(db, [tripId]).map(leg => leg.toName)).toEqual(['Hamburg', '54.500, 11.200', 'Copenhagen'])
  })

  it('fails the whole save on a place it can\'t find and keeps the legs there were', async () => {
    const old = addLeg(db, tripId, {
      segment: 'arrive',
      stopId: copenhagen,
      fromName: 'Butjadingen',
      fromLat: 53.56,
      fromLng: 8.3,
      toName: 'Copenhagen',
      toLat: 55.68,
      toLng: 12.57,
    })
    const lookup = atlas(STATIONS)

    const error = await setStretchCommand(db, tripId, {
      segment: 'arrive',
      stopId: String(copenhagen),
      places: [
        BUTJADINGEN,
        typed('Bremen Hbf'),
        typed('Hambrug Hbf'),
        typed('Copenhagen H'),
        COPENHAGEN,
      ],
      legs: [
        by(null),
        by(null),
        by(null),
        by(null),
      ],
    }, lookup).catch(caught => caught)

    expect(error).toMatchObject({
      key: 'errors.stationNotFound',
      params: { name: 'Hambrug Hbf' },
    })
    expect(lookup.queries).toEqual(['Bremen Hbf', 'Hambrug Hbf'])
    expect(legsOf(db, [tripId]).map(leg => leg.id)).toEqual([old.id])
  })

  it('needs a stop of this trip with a placed stop before it, named places and good modes', async () => {
    const other = createTrip(db, { title: 'Elsewhere', startDate: '2025-01-01' }).id
    const foreign = addStop(db, other, { name: 'Lisbon', lat: '38.7', lng: '-9.1' }).id
    const unplaced = addStop(db, tripId, { name: 'Nowhere' }).id
    const lookup = atlas(STATIONS)
    const keyOf = (stopId: number, places: LadderPlace[] = [BUTJADINGEN, COPENHAGEN], legs = places.slice(1).map(() => by(null)), segment = 'arrive') =>
      setStretchCommand(db, tripId, {
        segment,
        stopId: String(stopId),
        places,
        legs,
      }, lookup).catch(caught => caught.key)

    expect(await keyOf(foreign)).toBe('errors.invalidStop')
    expect(await keyOf(butjadingen)).toBe('errors.stationsNeedStopBefore')
    expect(await keyOf(unplaced)).toBe('errors.stationsNeedPlacedStops')
    expect(await keyOf(copenhagen, [
      BUTJADINGEN,
      typed(''),
      COPENHAGEN,
    ])).toBe('errors.nameRequired')
    expect(await keyOf(copenhagen, [BUTJADINGEN, COPENHAGEN], [
      by('hovercraft'),
    ])).toBe('errors.invalidMode')
    expect(await keyOf(copenhagen, [BUTJADINGEN, COPENHAGEN], [
      by('road', {
        via: [
          [9, 200],
        ],
      }),
    ])).toBe('errors.invalidCoordinates')
    expect(await keyOf(copenhagen, undefined, undefined, 'sideways')).toBe('errors.invalidSegment')
    expect(await keyOf(copenhagen, [
      BUTJADINGEN,
      ...Array.from({ length: 21 }, (_, index) => typed(`Station ${index}`)),
      COPENHAGEN,
    ])).toBe('errors.tooManyStations')
    expect(lookup.queries).toEqual([])
  })
})

describe('addJournalEntryCommand', () => {
  it('queues the entry for followers unless notify is off', () => {
    const tripId = createTrip(db, { title: 'Portugal', startDate: '2026-05-01' }).id

    addJournalEntryCommand(db, tripId, { date: '2026-05-02', body: 'Quiet' }, { notify: false })
    expect(outbox()).toEqual([])

    const entry = addJournalEntryCommand(db, tripId, { date: '2026-05-03', body: 'Loud' })
    expect(outbox()).toEqual([
      { kind: 'journal', refId: entry.id, count: 1 },
    ])
  })
})

describe('addPhotosCommand', () => {
  let root: string
  let tripId: number

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'commands-'))
    tripId = createTrip(db, { title: 'Portugal', startDate: '2026-05-01' }).id
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  // taken is an EXIF timestamp like 2026:05:03 14:22:10
  async function photo(name: string, taken?: string) {
    const image = sharp({
      create: {
        width: 40,
        height: 30,
        channels: 3,
        background: '#4a7',
      },
    })
    const buffer = await (taken
      ? image.withExif({
          IFD2: { DateTimeOriginal: taken },
        })
      : image).jpeg().toBuffer()
    return new File([
      new Uint8Array(buffer),
    ], name, { type: 'image/jpeg' })
  }

  it('adds what it can, reports the rest by key and queues one notification with the count', async () => {
    const files = [
      await photo('one.jpg'),
      new File(['not a photo'], 'notes.txt', { type: 'text/plain' }),
      await photo('two.jpg'),
    ]
    const { added, failures } = await addPhotosCommand(db, createLocalStorage(root), tripId, files)

    expect(added).toBe(2)
    expect(failures).toEqual([
      { name: 'notes.txt', key: 'errors.photoType' },
    ])
    expect(outbox()).toEqual([
      { kind: 'photos', refId: null, count: 2 },
    ])
  })

  it('tells followers about photos held back to guests, and says nothing of private ones', async () => {
    await addPhotosCommand(db, createLocalStorage(root), tripId, [await photo('mine.jpg')], { visibility: 'private' })
    expect(outbox()).toEqual([])

    await addPhotosCommand(db, createLocalStorage(root), tripId, [await photo('ours.jpg')], { visibility: 'guests' })
    expect(outbox()).toEqual([
      { kind: 'photos', refId: null, count: 1 },
    ])
  })

  it('stays quiet when notify is off', async () => {
    const { added } = await addPhotosCommand(db, createLocalStorage(root), tripId, [await photo('one.jpg')], {}, { notify: false })

    expect(added).toBe(1)
    expect(outbox()).toEqual([])
  })

  it('puts a batch in the order it was shot, behind what was there, and leaves undated photos in place', async () => {
    const storage = createLocalStorage(root)
    await addPhotosCommand(db, storage, tripId, [await photo('earlier.jpg', '2026:05:09 09:00:00')], { caption: 'earlier upload' }, { notify: false })

    await addPhotosCommand(db, storage, tripId, [
      await photo('dinner.jpg', '2026:05:03 20:00:00'),
      await photo('scan.jpg'),
      await photo('breakfast.jpg', '2026:05:03 08:00:00'),
      await photo('lunch.jpg', '2026:05:03 13:00:00'),
    ], {}, { notify: false })

    const order = db.select({ takenAt: photos.takenAt, caption: photos.caption }).from(photos).orderBy(asc(photos.position)).all()
    expect(order.map(({ takenAt, caption }) => caption ?? takenAt?.slice(11, 16) ?? 'undated')).toEqual([
      'earlier upload',
      '08:00',
      'undated',
      '13:00',
      '20:00',
    ])
  })
})

describe('createPingCommand', () => {
  it('geocodes the place and queues the ping for followers', async () => {
    const { queries, geocode } = geocoder(porto)
    const { ping, geocodeFailed } = await createPingCommand(db, { place: 'Porto', lat: '', lng: '' }, { geocode })

    expect(queries).toEqual(['Porto'])
    expect(ping).toMatchObject({ lat: 41.15, lng: -8.61, country: 'Portugal' })
    expect(geocodeFailed).toBe(false)
    expect(outbox()).toEqual([
      { kind: 'ping', refId: ping.id, count: 1 },
    ])
  })

  it('stays quiet when notify is off', async () => {
    await createPingCommand(db, { place: 'Porto', lat: '41.15', lng: '-8.61' }, { notify: false })
    expect(outbox()).toEqual([])
  })

  it('names a check-in that comes as bare coordinates', async () => {
    const asked: [number, number][] = []
    const reverseGeocode = async (lat: number, lng: number) => {
      asked.push([lat, lng])
      return { place: 'Porto', country: 'Portugal' }
    }

    const { ping, geocodeFailed } = await createPingCommand(db, { place: '', lat: '41.15', lng: '-8.61' }, { notify: false, reverseGeocode })

    expect(asked).toEqual([
      [41.15, -8.61],
    ])
    expect(ping).toMatchObject({
      place: 'Porto',
      country: 'Portugal',
      lat: 41.15,
      lng: -8.61,
    })
    expect(geocodeFailed).toBe(false)
  })

  it('leaves a name I gave alone and refuses coordinates the map has no name for', async () => {
    const reverseGeocode = vi.fn(async () => null)

    const { ping } = await createPingCommand(db, { place: 'The bridge', lat: '41.15', lng: '-8.61' }, { notify: false, reverseGeocode })
    expect(ping.place).toBe('The bridge')
    expect(reverseGeocode).not.toHaveBeenCalled()

    await expect(createPingCommand(db, { place: '', lat: '41.15', lng: '-8.61' }, { notify: false, reverseGeocode }))
      .rejects
      .toMatchObject({ key: 'errors.placeRequired' })
  })
})

describe('createDestinationCommand', () => {
  it('fills the coordinates and country from the geocoder', async () => {
    const { queries, geocode } = geocoder({ lat: 60.17, lng: 24.94, country: 'Finland' })
    const { destination, geocodeFailed } = await createDestinationCommand(db, { name: 'Helsinki', lat: '', lng: '' }, { geocode })

    expect(queries).toEqual(['Helsinki'])
    expect(destination).toMatchObject({
      name: 'Helsinki',
      country: 'Finland',
      lat: 60.17,
      lng: 24.94,
      visibility: 'public',
      tripId: null,
    })
    expect(geocodeFailed).toBe(false)
  })

  it('saves it without coordinates when the geocoder finds nothing', async () => {
    const { geocode } = geocoder(null)
    const { destination, geocodeFailed } = await createDestinationCommand(db, { name: 'Somewhere', country: 'Finland' }, { geocode })

    expect(destination).toMatchObject({ lat: null, lng: null, country: 'Finland' })
    expect(geocodeFailed).toBe(true)
  })

  it('refuses a missing name and half a coordinate', async () => {
    const { geocode } = geocoder(null)

    await expect(createDestinationCommand(db, { name: ' ' }, { geocode })).rejects.toMatchObject({ key: 'errors.nameRequired' })
    await expect(createDestinationCommand(db, { name: 'Helsinki', lat: '60', lng: '' }, { geocode })).rejects.toMatchObject({ key: 'errors.invalidCoordinates' })
    await expect(createDestinationCommand(db, { name: 'Helsinki', lat: '91', lng: '24' }, { geocode })).rejects.toMatchObject({ key: 'errors.invalidCoordinates' })
  })

  it('names a place picked off the map from its coordinates', async () => {
    const reverseGeocode = async () => ({ place: 'Rovaniemi', country: 'Finland' })
    const { destination } = await createDestinationCommand(db, { name: '', lat: '66.5', lng: '25.73' }, { reverseGeocode })

    expect(destination).toMatchObject({
      name: 'Rovaniemi',
      country: 'Finland',
      lat: 66.5,
      lng: 25.73,
    })
  })
})

describe('updateDestinationCommand', () => {
  it('looks the place up again only once the coordinates are cleared', async () => {
    const helsinki = createDestination(db, { name: 'Helsinki', lat: 60.17, lng: 24.94 })
    const { queries, geocode } = geocoder({ lat: 60.45, lng: 22.27, country: 'Finland' })

    const kept = await updateDestinationCommand(db, helsinki.id, {
      name: 'Helsinki',
      lat: 60.17,
      lng: 24.94,
      note: 'Sauna',
    }, { geocode })
    expect(queries).toEqual([])
    expect(kept.destination).toMatchObject({ note: 'Sauna', lat: 60.17 })

    const moved = await updateDestinationCommand(db, helsinki.id, { name: 'Turku', lat: null, lng: null }, { geocode })
    expect(queries).toEqual(['Turku'])
    expect(moved.destination).toMatchObject({
      name: 'Turku',
      lat: 60.45,
      lng: 22.27,
      country: 'Finland',
    })
  })

  it('comes back empty for an unknown destination', async () => {
    const { geocode } = geocoder(null)
    expect((await updateDestinationCommand(db, 999, { name: 'Nowhere', lat: 1, lng: 1 }, { geocode })).destination).toBeUndefined()
  })
})

describe('planDestinationCommand', () => {
  let followerId: number
  let helsinki: ReturnType<typeof createDestination>

  beforeEach(() => {
    followerId = db.insert(users).values({ email: 'sam@example.com' }).returning().get().id
    helsinki = createDestination(db, {
      name: 'Helsinki',
      country: 'Finland',
      lat: 60.17,
      lng: 24.94,
    })
    followDestination(db, followerId, helsinki.id)
  })

  const queued = () => db.select({
    email: users.email,
    kind: notifications.kind,
    tripId: notifications.tripId,
    refId: notifications.refId,
  })
    .from(notifications)
    .innerJoin(users, eq(users.id, notifications.userId))
    .orderBy(asc(notifications.id))
    .all()

  it('creates a trip with one stop there, then tells everyone once', async () => {
    const { geocode, queries } = geocoder(null)
    const planned = await planDestinationCommand(db, helsinki.id, {
      trip: { title: '', startDate: '2027-06-01' },
    }, { geocode })

    expect(queries).toEqual([])
    expect(planned?.trip).toMatchObject({ title: 'Helsinki', startDate: '2027-06-01', visibility: 'guests' })
    expect(planned?.destination.tripId).toBe(planned?.trip.id)
    expect(db.select().from(stops).all()).toEqual([
      expect.objectContaining({
        tripId: planned?.trip.id,
        name: 'Helsinki',
        country: 'Finland',
        lat: 60.17,
        lng: 24.94,
      }),
    ])

    // The guest follows everything, so they get the trip and not the destination as well
    expect(queued()).toEqual([
      {
        email: 'guest@example.com',
        kind: 'trip',
        tripId: planned?.trip.id,
        refId: null,
      },
      {
        email: 'sam@example.com',
        kind: 'destination',
        tripId: planned?.trip.id,
        refId: helsinki.id,
      },
    ])
  })

  it('links a trip I already have and stays quiet when notify is off', async () => {
    const trip = createTripCommand(db, { title: 'Baltics', startDate: '2027-06-01' }, { notify: false })

    const quiet = await planDestinationCommand(db, helsinki.id, { tripId: trip.id }, { notify: false })
    expect(quiet?.destination.tripId).toBe(trip.id)
    expect(queued()).toEqual([])

    await planDestinationCommand(db, helsinki.id, { tripId: trip.id })
    expect(queued()).toEqual([
      {
        email: 'sam@example.com',
        kind: 'destination',
        tripId: trip.id,
        refId: helsinki.id,
      },
    ])
    expect(db.select().from(stops).all()).toEqual([])
  })

  it('tells nobody about a private trip', async () => {
    const trip = createTripCommand(db, { title: 'Secret', startDate: '2027-06-01', visibility: 'private' })
    await planDestinationCommand(db, helsinki.id, { tripId: trip.id })
    expect(queued()).toEqual([])
  })

  it('refuses an unknown trip and passes over an unknown destination', async () => {
    await expect(planDestinationCommand(db, helsinki.id, { tripId: 999 })).rejects.toMatchObject({ key: 'errors.tripNotFound' })
    expect(await planDestinationCommand(db, 999, {
      trip: { title: 'x', startDate: '2027-06-01' },
    })).toBeUndefined()
  })

  it('leads the digest with where I\'m going', async () => {
    const trip = createTripCommand(db, { title: 'Baltics', startDate: '2027-06-01' }, { notify: false })
    await planDestinationCommand(db, helsinki.id, { tripId: trip.id })

    const sent: Email[] = []
    await processOutbox(db, async (email) => {
      sent.push(email)
      return { error: null }
    }, { force: true })

    expect(sent).toHaveLength(1)
    expect(sent[0].text).toContain('Baltics\n- I\'m going to Helsinki\nhttps://where.example/trips/baltics')
  })
})

describe('buildTripFromPingsCommand', () => {
  it('lays a quiet trip out from the check-ins and hands each one to its stop', async () => {
    const make = async (place: string, lat: string, lng: string, pingedAt: string) =>
      (await createPingCommand(db, {
        place,
        country: 'Poland',
        lat,
        lng,
        pingedAt,
      }, { notify: false })).ping
    const first = await make('Kraków', '50.06', '19.94', '2026-05-01T09:00:00Z')
    const second = await make('Warsaw', '52.23', '21.01', '2026-05-04T10:00:00Z')

    const trip = buildTripFromPingsCommand(db, [second.id, first.id], { title: 'Poland by check-in', visibility: 'private' })

    expect(trip).toMatchObject({
      title: 'Poland by check-in',
      startDate: '2026-05-01',
      endDate: '2026-05-04',
      visibility: 'private',
    })
    const made = db.select().from(stops).where(eq(stops.tripId, trip.id)).orderBy(asc(stops.position)).all()
    expect(made.map(({ name, arriveOn, departOn }) => ({ name, arriveOn, departOn }))).toEqual([
      { name: 'Kraków', arriveOn: '2026-05-01', departOn: '2026-05-04' },
      { name: 'Warsaw', arriveOn: '2026-05-04', departOn: '2026-05-04' },
    ])
    expect(db.select({ id: pings.id, tripId: pings.tripId, stopId: pings.stopId }).from(pings).orderBy(asc(pings.id)).all()).toEqual([
      { id: first.id, tripId: trip.id, stopId: made[0].id },
      { id: second.id, tripId: trip.id, stopId: made[1].id },
    ])
    expect(outbox()).toEqual([])
  })

  it('needs at least one check-in and a title', async () => {
    expect(() => buildTripFromPingsCommand(db, [], { title: 'Nothing' })).toThrow(ValidationError)

    const { ping } = await createPingCommand(db, { place: 'Porto', lat: '41.15', lng: '-8.61' }, { notify: false })
    expect(() => buildTripFromPingsCommand(db, [ping.id], { title: '' })).toThrow(ValidationError)
    expect(db.select().from(stops).all()).toEqual([])
  })
})
