import { describe, expect, it } from 'vitest'
import { dayTripLabels, letters } from './labels.ts'

describe('letters', () => {
  it('runs a to z, then aa, ab and on', () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(letters))
      .toEqual([
        'a',
        'b',
        'z',
        'aa',
        'ab',
        'az',
        'ba',
        'zz',
        'aaa',
      ])
  })
})

describe('dayTripLabels', () => {
  it('returns nothing for no day trips', () => {
    expect(dayTripLabels(2, [])).toEqual([])
  })

  it('continues the letters across day trips from one stop', () => {
    expect(dayTripLabels(2, [
      {
        pins: [1, 2],
      },
      { pins: [] },
      {
        pins: [3, 4, 5],
      },
    ])).toEqual([
      ['2a', '2b'],
      [],
      ['2c', '2d', '2e'],
    ])
  })

  it('wraps after z', () => {
    const [labels] = dayTripLabels(3, [
      {
        pins: Array.from({ length: 28 }),
      },
    ])
    expect(labels.slice(24)).toEqual(['3y', '3z', '3aa', '3ab'])
  })
})
