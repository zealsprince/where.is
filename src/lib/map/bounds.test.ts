import { describe, expect, it } from 'vitest'
import { boundsFor, groupByTrip } from './bounds.ts'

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
