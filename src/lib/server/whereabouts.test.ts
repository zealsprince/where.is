import type { RedactedPing } from './pings.ts'
import type { WhereaboutsInput } from './whereabouts.ts'
import { describe, expect, it } from 'vitest'
import { whereabouts } from './whereabouts.ts'

const now = new Date('2026-11-29T18:00:00Z')

const caucasus = {
  id: 2,
  slug: 'caucasus',
  title: 'Caucasus loop',
  startDate: '2026-11-20',
  endDate: '2026-12-05',
}
const lapland = {
  id: 3,
  slug: 'lapland',
  title: 'Winter in Lapland',
  startDate: '2026-12-20',
  endDate: '2026-12-28',
}
const legs = [
  {
    name: 'Tbilisi',
    country: 'Georgia',
    arriveOn: '2026-11-20',
    departOn: '2026-11-27',
  },
  {
    name: 'Kutaisi',
    country: 'Georgia',
    arriveOn: '2026-11-27',
    departOn: null,
  },
]

function ping(pingedAt: string, values: Partial<RedactedPing> = {}): RedactedPing {
  return {
    id: 1,
    place: 'Kutaisi',
    country: 'Georgia',
    lat: 42.27,
    lng: 42.7,
    note: null,
    pingedAt,
    tripSlug: null,
    tripTitle: null,
    redacted: false,
    ...values,
  }
}

function where(input: Partial<WhereaboutsInput>) {
  return whereabouts({
    phases: { now: [], next: [], past: [] },
    stopsOf: () => [],
    ping: null,
    signedIn: true,
    hiddenUnderway: false,
    day: '2026-11-29',
    now,
    ...input,
  })
}

describe('whereabouts', () => {
  it('is the stop I am at while a trip is underway, until I leave it or the trip ends', () => {
    const on = where({
      phases: {
        now: [caucasus],
        next: [lapland],
        past: [],
      },
      stopsOf: () => legs,
    })

    expect(on).toMatchObject({
      state: 'trip',
      place: { name: 'Kutaisi', country: 'Georgia' },
      trip: { slug: 'caucasus', until: '2026-12-05' },
      seen: null,
      next: null,
    })
  })

  it('falls back to the trip itself when no stop has dates', () => {
    expect(where({
      phases: {
        now: [caucasus],
        next: [],
        past: [],
      },
    })).toMatchObject({
      state: 'trip',
      place: null,
      trip: { title: 'Caucasus loop', until: '2026-12-05' },
    })
  })

  it('keeps every check-in since the trip began, and drops an older one that has gone stale', () => {
    const phases = {
      now: [caucasus],
      next: [],
      past: [],
    }

    expect(where({
      phases,
      ping: ping('2026-11-21T09:00:00Z'),
    })?.seen).toMatchObject({ place: 'Kutaisi' })
    expect(where({
      phases,
      ping: ping('2026-11-10T09:00:00Z'),
    })?.seen).toBeNull()
    // The airport the evening before still counts, it's fresh
    expect(where({
      phases: {
        now: [
          { ...caucasus, startDate: '2026-11-29' },
        ],
        next: [],
        past: [],
      },
      ping: ping('2026-11-28T20:00:00Z'),
    })?.seen).not.toBeNull()
  })

  it('goes by a fresh check-in when no trip is underway', () => {
    expect(where({
      phases: {
        now: [],
        next: [lapland],
        past: [caucasus],
      },
      ping: ping('2026-11-28T19:00:00Z'),
    })).toMatchObject({
      state: 'seen',
      place: { name: 'Kutaisi', country: 'Georgia' },
      seen: { lat: 42.27 },
      next: { slug: 'lapland', startDate: '2026-12-20' },
    })
  })

  it('says I am home once the last check-in is two days old', () => {
    expect(where({
      phases: {
        now: [],
        next: [lapland],
        past: [caucasus],
      },
      ping: ping('2026-11-27T17:00:00Z'),
    })).toMatchObject({
      state: 'home',
      place: null,
      seen: null,
      next: { slug: 'lapland' },
    })
    expect(where({})).toMatchObject({ state: 'home', next: null })
  })

  it('stays home through a fresh check-in made at home, but keeps one made at home during a trip', () => {
    const atHome = ping('2026-11-29T09:00:00Z', { place: 'Calgary' })

    expect(where({
      ping: atHome,
      pingAtHome: true,
    })).toMatchObject({ state: 'home', seen: null })
    expect(where({
      phases: {
        now: [caucasus],
        next: [],
        past: [],
      },
      ping: atHome,
      pingAtHome: true,
    })?.seen).toMatchObject({ place: 'Calgary' })
  })

  it('names the home I have on file, to signed-in readers only', () => {
    const home = {
      id: 1,
      name: 'Calgary',
      country: 'Canada',
      lat: 51.05,
      lng: -114.07,
      since: '2024-06-01',
      createdAt: '2026-01-01T00:00:00.000Z',
    }

    expect(where({ home })).toMatchObject({
      state: 'home',
      home: {
        name: 'Calgary',
        country: 'Canada',
        lat: 51.05,
      },
    })
    expect(where({ home, signedIn: false })).toBeNull()
    expect(where({
      home,
      phases: {
        now: [caucasus],
        next: [],
        past: [],
      },
    })).toMatchObject({ state: 'trip', home: null })
    expect(where({})).toMatchObject({ state: 'home', home: null })
  })

  it('never tells the open web I am home, only what is coming', () => {
    expect(where({
      signedIn: false,
      phases: {
        now: [],
        next: [lapland],
        past: [],
      },
    })).toMatchObject({
      state: 'next',
      next: { slug: 'lapland' },
    })
    expect(where({ signedIn: false })).toBeNull()
  })

  it('does not claim I am home while a trip this reader cannot see is underway', () => {
    expect(where({ hiddenUnderway: true })).toBeNull()
    expect(where({
      hiddenUnderway: true,
      phases: {
        now: [],
        next: [lapland],
        past: [],
      },
    })).toMatchObject({ state: 'next' })
  })

  it('passes a redacted check-in through as a country only', () => {
    const redacted = ping('2026-11-29T10:00:00Z', {
      place: null,
      lat: null,
      lng: null,
      redacted: true,
    })

    expect(where({ signedIn: false, ping: redacted })).toMatchObject({
      state: 'seen',
      place: { name: null, country: 'Georgia' },
    })
  })
})
