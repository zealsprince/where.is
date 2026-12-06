import { describe, expect, it } from 'vitest'
import { FADED, strengthOf, tripStrengths, withHidden } from './emphasis.ts'

const order = [1, 2, 3, 4, 5, 6, 7, 8]

describe('tripStrengths', () => {
  it('shows every trip in full when nothing is under way or picked', () => {
    const strengths = tripStrengths({ order })

    expect(strengths.size).toBe(0)
    expect(strengthOf(strengths, 3)).toBe(1)
  })

  it('picks out a trip under way, gives a pointed-at card the map over it, and an opened trip over both', () => {
    const underway = tripStrengths({ order, underway: 2 })
    expect(underway.get(2)).toBe(1)
    expect(underway.get(1)).toBe(FADED)

    const hovered = tripStrengths({ order, underway: 2, hover: 6 })
    expect(hovered.get(6)).toBe(1)
    expect(hovered.get(2)).toBe(FADED)

    const focused = tripStrengths({
      order,
      underway: 2,
      hover: 6,
      focus: 8,
    })
    expect(focused.get(8)).toBe(1)
    expect(focused.get(6)).toBe(FADED)
  })

  it('takes trips the list filtered out off the map and leaves the rest as they were', () => {
    const strengths = withHidden(tripStrengths({
      order,
      underway: 1,
    }), [5, 6])

    expect(strengths.get(1)).toBe(1)
    expect(strengths.get(5)).toBe(0)
    expect(strengthOf(withHidden(new Map(), [3]), 4)).toBe(1)
  })

  it('shows a pin that belongs to no trip in full', () => {
    expect(strengthOf(tripStrengths({ order, focus: 1 }), undefined)).toBe(1)
  })
})
