import { describe, expect, it } from 'vitest'
import { INK_NAMES, inkColor, INKS, STAMP_SHAPES, tripLook } from './look.ts'

describe('tripLook', () => {
  it('uses what the trip says', () => {
    expect(tripLook({ id: 1, ink: 'plum', stamp: 'hex' })).toEqual({
      ink: 'plum',
      color: inkColor('plum'),
      stamp: 'hex',
    })
  })

  it('falls back to the id for anything unset or unknown, one field at a time', () => {
    const auto = tripLook({ id: 9 })

    expect(tripLook({ id: 9, ink: null, stamp: null })).toEqual(auto)
    expect(tripLook({ id: 9, ink: 'neon', stamp: 'star' })).toEqual(auto)
    expect(tripLook({ id: 9, ink: 'teal' })).toEqual({
      ink: 'teal',
      color: inkColor('teal'),
      stamp: auto.stamp,
    })
  })

  it('points at the ink\'s custom property and carries the day colour for when it can\'t be read', () => {
    expect(inkColor('navy')).toBe(`var(--trip-navy, ${INKS.navy})`)
  })

  it('gives neighbouring trips different looks and repeats a pair only after every combination', () => {
    const looks = Array.from({ length: INK_NAMES.length * STAMP_SHAPES.length }, (_, id) => tripLook({ id }))

    expect(new Set(looks.map(({ ink, stamp }) => `${ink} ${stamp}`)).size).toBe(looks.length)
    expect(looks[1].ink).not.toBe(looks[2].ink)
    expect(looks[1].stamp).not.toBe(looks[2].stamp)
  })
})
