import { describe, expect, it } from 'vitest'
import { boundsFor, dayTripPath, dayTripRoutes, groupByTrip, stopNumbers } from './bounds.ts'

describe('stopNumbers', () => {
  it('counts the stops up past a base, which gets no number', () => {
    const numbers = stopNumbers([
      { id: 10, base: true },
      { id: 11 },
      { id: 12, base: false },
      { id: 13, base: true },
    ])

    expect([...numbers]).toEqual([
      [10, null],
      [11, 1],
      [12, 2],
      [13, null],
    ])
  })

  it('leaves a stopover on the way unnumbered too', () => {
    const numbers = stopNumbers([
      { id: 20, base: true },
      { id: 21, stopover: true },
      { id: 22 },
    ])

    expect([...numbers]).toEqual([
      [20, null],
      [21, null],
      [22, 1],
    ])
  })
})

describe('boundsFor', () => {
  it('returns null without points', () => {
    expect(boundsFor([])).toBeNull()
  })

  it('collapses a single point to itself', () => {
    expect(boundsFor([
      { lat: 41.1, lng: -8.6 },
    ])).toEqual([
      [-8.6, 41.1],
      [-8.6, 41.1],
    ])
  })

  it('spans every point as southwest and northeast corners', () => {
    expect(boundsFor([
      { lat: 41.1579, lng: -8.6291 },
      { lat: 38.7223, lng: -9.1393 },
      { lat: 40.2033, lng: -8.4103 },
    ])).toEqual([
      [-9.1393, 38.7223],
      [-8.4103, 41.1579],
    ])
  })
})

describe('groupByTrip', () => {
  it('returns nothing for no stops', () => {
    expect(groupByTrip([])).toEqual([])
  })

  it('keeps stops without a trip together', () => {
    const groups = groupByTrip([
      { id: 2, position: 2 },
      { id: 1, position: 1 },
    ])
    expect(groups.map(group => group.map(stop => stop.id))).toEqual([
      [1, 2],
    ])
  })

  it('groups by trip in order of appearance and sorts each by position', () => {
    const groups = groupByTrip([
      { id: 1, tripId: 7, position: 2 },
      { id: 2, tripId: 3, position: 1 },
      { id: 3, tripId: 7, position: 1 },
      { id: 4, tripId: 3, position: 3 },
      { id: 5, tripId: 3, position: 2 },
    ])
    expect(groups.map(group => group.map(stop => stop.id))).toEqual([
      [3, 1],
      [2, 5, 4],
    ])
  })
})

describe('dayTripPath', () => {
  const lisbon = { lat: 38.7223, lng: -9.1393 }
  const sintra = { lat: 38.7971, lng: -9.3904 }
  const roca = { lat: 38.7804, lng: -9.4989 }

  it('goes out to each pin and back to the base', () => {
    expect(dayTripPath(lisbon, [sintra, roca])).toEqual([
      [-9.1393, 38.7223],
      [-9.3904, 38.7971],
      [-9.4989, 38.7804],
      [-9.1393, 38.7223],
    ])
  })

  it('draws one pin as a spoke out and back', () => {
    expect(dayTripPath(lisbon, [sintra])).toEqual([
      [-9.1393, 38.7223],
      [-9.3904, 38.7971],
      [-9.1393, 38.7223],
    ])
  })

  it('joins the pins alone without a base, and draws nothing for less than two points', () => {
    expect(dayTripPath(undefined, [sintra, roca])).toHaveLength(2)
    expect(dayTripPath(undefined, [sintra])).toEqual([])
    expect(dayTripPath(lisbon, [])).toEqual([])
  })
})

describe('dayTripRoutes', () => {
  it('flattens day trips by stop, one route each, keeping only what the map needs', () => {
    expect(dayTripRoutes({
      3: [
        {
          stopId: 3,
          pins: [
            {
              id: 1,
              lat: 38.8,
              lng: -9.4,
              label: '3a',
              name: 'Sintra',
            },
          ],
        },
        { stopId: 3, pins: [] },
      ],
      1: [
        {
          stopId: 1,
          pins: [
            {
              id: 2,
              lat: 41.4,
              lng: -8.3,
              label: '1a',
              name: 'Guimarães',
            },
          ],
        },
      ],
    })).toEqual([
      {
        stopId: 1,
        pins: [
          {
            lat: 41.4,
            lng: -8.3,
            label: '1a',
            name: 'Guimarães',
          },
        ],
      },
      {
        stopId: 3,
        pins: [
          {
            lat: 38.8,
            lng: -9.4,
            label: '3a',
            name: 'Sintra',
          },
        ],
      },
      { stopId: 3, pins: [] },
    ])
  })
})
