import { describe, expect, it } from 'vitest'
import { INK_NAMES } from './look.ts'
import { countryInk, countryTally } from './passport.ts'

describe('countryTally', () => {
  it('stamps each country once, in the order I first went there, with how many trips went', () => {
    const tally = countryTally([
      {
        startDate: '2026-10-11',
        countries: ['Poland', 'Georgia', 'Poland'],
      },
      {
        startDate: '2013-07-20',
        countries: ['Germany'],
      },
      {
        startDate: '2022-04-11',
        countries: ['Czechia', null],
      },
      {
        startDate: '2025-10-22',
        countries: [
          'Denmark',
          'Sweden',
          'Czechia',
          'Germany',
        ],
      },
    ])

    expect(tally.map(({ country, trips, first, last }) => [country, trips, first, last])).toEqual([
      [
        'Germany',
        2,
        '2013-07-20',
        '2025-10-22',
      ],
      [
        'Czechia',
        2,
        '2022-04-11',
        '2025-10-22',
      ],
      [
        'Denmark',
        1,
        '2025-10-22',
        '2025-10-22',
      ],
      [
        'Sweden',
        1,
        '2025-10-22',
        '2025-10-22',
      ],
      [
        'Georgia',
        1,
        '2026-10-11',
        '2026-10-11',
      ],
      [
        'Poland',
        1,
        '2026-10-11',
        '2026-10-11',
      ],
    ])
  })

  it('has nothing to stamp without countries', () => {
    expect(countryTally([])).toEqual([])
    expect(countryTally([
      {
        startDate: '2020-01-01',
        countries: [null],
      },
    ])).toEqual([])
  })

  it('gives a country the same ink every time', () => {
    expect(countryInk('Germany')).toBe(countryInk('Germany'))
    expect(INK_NAMES).toContain(countryInk('Iceland'))
  })
})
