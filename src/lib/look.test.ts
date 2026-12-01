import { describe, expect, it } from 'vitest'
import { DATE_EDGES, dateMark, INK_NAMES, inkColor, INKS, POSTMARKS, STAMP_SHAPES, tripLook } from './look.ts'

describe('tripLook', () => {
  it('keeps the airplane stamp for flights and skips it for a trip that went another way', () => {
    // Id 9 is the first after 0 to land on the entry stamp
    expect(STAMP_SHAPES[9 % STAMP_SHAPES.length]).toBe('entry')

    expect(tripLook({ id: 9 }).stamp).toBe('entry')
    expect(tripLook({ id: 9, mode: 'flight' }).stamp).toBe('entry')
    expect(tripLook({ id: 9, mode: 'train' }).stamp).toBe(STAMP_SHAPES[1])
    expect(tripLook({ id: 9, mode: 'road', stamp: 'entry' }).stamp).toBe('entry')
  })

  it('uses what the trip says', () => {
    expect(tripLook({ id: 1, ink: 'plum', stamp: 'hex' })).toEqual({
      ...dateMark(1),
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
      ...dateMark(9),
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

  it('cancels neighbouring dates differently and goes through every pairing of mark and border', () => {
    const marks = Array.from({ length: POSTMARKS.length * DATE_EDGES.length }, (_, id) => dateMark(id))

    expect(new Set(marks.map(({ postmark, edge }) => `${postmark} ${edge}`)).size).toBe(marks.length)
    expect(marks[1].postmark).not.toBe(marks[2].postmark)
    expect(marks[1].edge).not.toBe(marks[2].edge)
  })
})
