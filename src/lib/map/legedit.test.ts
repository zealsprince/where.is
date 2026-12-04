import { describe, expect, it } from 'vitest'
import { bendIndex, nearestSegment } from './legedit.ts'

// A road that heads right, turns down, then right again
const road = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 },
  { x: 200, y: 100 },
]

describe('nearestSegment', () => {
  it('finds the stretch under a press and how far off it is', () => {
    expect(nearestSegment(road, { x: 50, y: 4 })).toEqual({ index: 0, distance: 4 })
    expect(nearestSegment(road, { x: 106, y: 60 })).toEqual({ index: 1, distance: 6 })
    expect(nearestSegment(road, { x: 150, y: 100 })).toEqual({ index: 2, distance: 0 })
  })

  it('measures past the ends to the end itself', () => {
    expect(nearestSegment(road, { x: -3, y: -4 })).toEqual({ index: 0, distance: 5 })
  })
})

describe('bendIndex', () => {
  it('puts a new bend after the bends the road reaches first', () => {
    const bends = [
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]

    expect(bendIndex(road, bends, 0)).toBe(0)
    expect(bendIndex(road, bends, 1)).toBe(1)
    expect(bendIndex(road, bends, 2)).toBe(2)
  })

  it('is the first bend on a road with none', () => {
    expect(bendIndex(road, [], 2)).toBe(0)
  })
})
