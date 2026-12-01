import { describe, expect, it } from 'vitest'
import { countryParams, filtering, filterOptions, matches, readFilter, tripParams, withFilter, withoutFilters } from './filters.ts'

const czechia = {
  mode: 'train',
  startDate: '2022-12-28',
  endDate: '2023-01-04',
  stops: [
    { country: 'Czechia' },
    { country: 'Germany' },
  ],
}
const canada = {
  mode: 'road',
  startDate: '2025-09-05',
  endDate: '2025-09-14',
  stops: [
    { country: 'Canada' },
  ],
}
const unset = {
  mode: null,
  startDate: '2013-07-20',
  endDate: null,
  stops: [
    { country: 'Germany' },
    { country: null },
  ],
}

describe('readFilter', () => {
  it('reads what the address asks for and drops what it can\'t use', () => {
    expect(readFilter(new URLSearchParams('mode=train&country=Czechia&year=2023'))).toEqual({ mode: 'train', country: 'Czechia', year: 2023 })
    expect(readFilter(new URLSearchParams('mode=teleport&country=%20&year=soon'))).toEqual({ mode: null, country: null, year: null })
  })
})

describe('matches', () => {
  it('lets everything through with no filter', () => {
    const none = readFilter(new URLSearchParams())
    expect(filtering(none)).toBe(false)
    expect([czechia, canada, unset].every(trip => matches(trip, none))).toBe(true)
  })

  it('narrows by mode, by any stop\'s country and by any year the trip spans', () => {
    expect(matches(czechia, { mode: 'train', country: null, year: null })).toBe(true)
    expect(matches(unset, { mode: 'train', country: null, year: null })).toBe(false)
    expect(matches(czechia, { mode: null, country: 'Germany', year: null })).toBe(true)
    expect(matches(canada, { mode: null, country: 'Germany', year: null })).toBe(false)
    expect(matches(czechia, { mode: null, country: null, year: 2023 })).toBe(true)
    expect(matches(czechia, { mode: null, country: null, year: 2024 })).toBe(false)
    expect(matches(unset, { mode: null, country: null, year: 2013 })).toBe(true)
  })

  it('needs every filter at once', () => {
    expect(matches(czechia, { mode: 'road', country: 'Czechia', year: null })).toBe(false)
  })
})

describe('filterOptions', () => {
  it('offers only what the trips have, years newest first', () => {
    expect(filterOptions([czechia, canada, unset])).toEqual({
      modes: ['train', 'road'],
      countries: ['Canada', 'Czechia', 'Germany'],
      years: [2025, 2023, 2022, 2013],
    })
  })
})

describe('tripParams', () => {
  it('opens a trip with the list\'s filters still on, and leads a stamp to its country', () => {
    expect(tripParams(new URLSearchParams('mode=train&year=2023&trip=old'), 'czechia-2022').toString()).toBe('trip=czechia-2022&mode=train&year=2023')
    expect(countryParams('Czechia').toString()).toBe('country=Czechia')
  })
})

describe('withFilter', () => {
  it('changes one filter and keeps the rest of the address', () => {
    const params = new URLSearchParams('trip=porto-2024&mode=train')
    expect(withFilter(params, 'country', 'Czechia').toString()).toBe('trip=porto-2024&mode=train&country=Czechia')
    expect(withFilter(params, 'mode', null).toString()).toBe('trip=porto-2024')
    expect(withoutFilters(new URLSearchParams('mode=train&year=2023&trip=x')).toString()).toBe('trip=x')
  })
})
