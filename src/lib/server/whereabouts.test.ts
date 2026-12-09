import type { WhereaboutsInput } from './whereabouts.ts'
import { describe, expect, it } from 'vitest'
import { whereabouts } from './whereabouts.ts'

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

function where(input: Partial<WhereaboutsInput>) {
  return whereabouts({
    phases: { now: [], next: [], past: [] },
    stopsOf: () => [],
    signedIn: true,
    hiddenUnderway: false,
    day: '2026-11-29',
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

  it('says I am home when no trip is underway', () => {
    expect(where({
      phases: {
        now: [],
        next: [lapland],
        past: [caucasus],
      },
    })).toMatchObject({
      state: 'home',
      place: null,
      next: { slug: 'lapland' },
    })
    expect(where({})).toMatchObject({ state: 'home', next: null })
  })

  it('names the home I have on file, to signed-in readers only', () => {
    const home = {
      id: 1,
      ownerId: 1,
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
})
