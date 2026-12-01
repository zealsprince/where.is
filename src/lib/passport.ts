import type { Ink } from './look.ts'
import { INK_NAMES } from './look.ts'

// Every country I've stopped in on a trip, the way a passport collects them: one stamp a country, in the order I
// first went there

export interface CountryVisit {
  country: string
  // How many trips had at least one stop there
  trips: number
  first: string
  last: string
  ink: Ink
}

interface Visited {
  startDate: string
  countries: readonly (string | null)[]
}

// The same country always comes out in the same ink, wherever its stamp is struck
export function countryInk(country: string): Ink {
  let hash = 0
  for (const char of country)
    hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  return INK_NAMES[hash % INK_NAMES.length]
}

export function countryTally(trips: readonly Visited[]): CountryVisit[] {
  const visits = new Map<string, CountryVisit>()

  for (const { startDate, countries } of trips) {
    // A trip through a country twice still counts once
    for (const country of new Set(countries)) {
      if (!country)
        continue

      const seen = visits.get(country)
      if (!seen) {
        visits.set(country, {
          country,
          trips: 1,
          first: startDate,
          last: startDate,
          ink: countryInk(country),
        })
        continue
      }

      seen.trips++
      if (startDate < seen.first)
        seen.first = startDate
      if (startDate > seen.last)
        seen.last = startDate
    }
  }

  return [
    ...visits.values(),
  ].sort((a, b) => a.first.localeCompare(b.first) || a.country.localeCompare(b.country))
}
