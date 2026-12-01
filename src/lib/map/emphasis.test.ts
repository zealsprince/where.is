import { describe, expect, it } from 'vitest'
import { FADED, strengthOf, tripStrengths, withHidden } from './emphasis.ts'

const order = [1, 2, 3, 4, 5, 6, 7, 8]

describe('tripStrengths', () => {
  it('shows every trip in full when nothing is on screen or picked', () => {
    const strengths = tripStrengths({ order })

    expect(strengths.size).toBe(0)
    expect(strengthOf(strengths, 3)).toBe(1)
  })

  it('gives the cards on screen the map and fades the rest by how far down the list they are', () => {
    const strengths = tripStrengths({
      order,
      inView: [3, 4],
    })

    expect(order.map(id => strengths.get(id))).toEqual([
      0.45,
      0.55,
      1,
      1,
      0.55,
      0.45,
      0.35,
      0.25,
    ])
  })

  it('never fades a trip out entirely', () => {
    const strengths = tripStrengths({
      order: Array.from({ length: 30 }, (_, index) => index),
      inView: [0],
    })

    expect(strengths.get(29)).toBe(0.1)
  })

  it('lets a pointed-at card take over from the scroll, and an opened trip over both', () => {
    const hovered = tripStrengths({
      order,
      inView: [1, 2],
      hover: 6,
    })
    expect(hovered.get(6)).toBe(1)
    expect(hovered.get(1)).toBe(FADED)

    const focused = tripStrengths({
      order,
      inView: [1, 2],
      hover: 6,
      focus: 8,
    })
    expect(focused.get(8)).toBe(1)
    expect(focused.get(6)).toBe(FADED)
  })

  it('takes trips the list filtered out off the map and leaves the rest as they were', () => {
    const strengths = withHidden(tripStrengths({
      order,
      inView: [1],
    }), [5, 6])

    expect(strengths.get(1)).toBe(1)
    expect(strengths.get(5)).toBe(0)
    expect(strengthOf(withHidden(new Map(), [3]), 4)).toBe(1)
  })

  it('shows a pin that belongs to no trip in full', () => {
    expect(strengthOf(tripStrengths({ order, focus: 1 }), undefined)).toBe(1)
  })
})
