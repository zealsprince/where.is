import { describe, expect, it } from 'vitest'
import { grainSpot } from './ink.ts'

describe('grainSpot', () => {
  it('puts the same text on the same spot', () => {
    expect(grainSpot('12 Mar 2025')).toEqual(grainSpot('12 Mar 2025'))
  })

  it('stays inside the mask and moves between neighbours', () => {
    const spots = ['Portugal', 'Spain', 'France', ''].map(grainSpot)
    for (const { x, y } of spots) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(100)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(100)
    }
    expect(new Set(spots.map(({ x, y }) => `${x},${y}`)).size).toBe(spots.length)
  })
})
