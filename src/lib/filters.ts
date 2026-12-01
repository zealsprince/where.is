import type { Mode } from './look.ts'
import { isMode, MODES } from './look.ts'

// Narrowing the trip list down by how I travelled, where and when. It lives in the address, so a filtered list
// can be linked to, the passport's country stamps included

export interface TripFilter {
  mode: Mode | null
  country: string | null
  year: number | null
}

export interface Filterable {
  mode?: string | null
  startDate: string
  endDate: string | null
  stops: readonly { country: string | null }[]
}

export const FILTER_KEYS = ['mode', 'country', 'year'] as const

// The page's own search params are read-only, so these take anything that can be read and copy it
interface Params {
  get: (name: string) => string | null
  toString: () => string
}

export function readFilter(params: Params): TripFilter {
  const mode = params.get('mode')
  const year = Number(params.get('year'))

  return {
    mode: isMode(mode)
      ? mode
      : null,
    country: params.get('country')?.trim() || null,
    year: Number.isInteger(year) && year > 0
      ? year
      : null,
  }
}

export const filtering = (filter: TripFilter) => filter.mode !== null || filter.country !== null || filter.year !== null

// A trip with no mode set matches no mode, since I haven't said how it went
export function matches(trip: Filterable, filter: TripFilter) {
  if (filter.mode && trip.mode !== filter.mode)
    return false

  if (filter.country && !trip.stops.some(stop => stop.country === filter.country))
    return false

  if (filter.year) {
    const first = Number(trip.startDate.slice(0, 4))
    const last = Number((trip.endDate ?? trip.startDate).slice(0, 4))
    if (filter.year < first || filter.year > last)
      return false
  }

  return true
}

// Only what the trips actually have, so no choice leads to an empty list on its own
export function filterOptions(trips: readonly Filterable[]) {
  const modes = new Set(trips.flatMap(trip => isMode(trip.mode)
    ? [trip.mode]
    : []))
  const countries = new Set(trips.flatMap(trip => trip.stops.flatMap(stop => stop.country ?? [])))
  const years = new Set(trips.flatMap((trip) => {
    const first = Number(trip.startDate.slice(0, 4))
    const last = Number((trip.endDate ?? trip.startDate).slice(0, 4))
    return Array.from({ length: last - first + 1 }, (_, index) => first + index)
  }))

  return {
    modes: MODES.filter(mode => modes.has(mode)),
    countries: [...countries].sort((a, b) => a.localeCompare(b)),
    years: [...years].sort((a, b) => b - a),
  }
}

// The current address with one filter changed, or dropped when the value is null. Everything else in it stays
export function withFilter(params: Params, key: typeof FILTER_KEYS[number], value: string | number | null) {
  const next = new URLSearchParams(params.toString())
  if (value === null)
    next.delete(key)
  else
    next.set(key, String(value))
  return next
}

export function withoutFilters(params: Params) {
  const next = new URLSearchParams(params.toString())
  for (const key of FILTER_KEYS)
    next.delete(key)
  return next
}

// The list narrowed to one country, where a passport stamp leads
export const countryParams = (country: string) => new URLSearchParams({ country })

// A trip opened from the list, with whatever the list was filtered by
export function tripParams(params: Params, slug: string) {
  const next = new URLSearchParams({ trip: slug })
  for (const key of FILTER_KEYS) {
    const value = params.get(key)
    if (value)
      next.set(key, value)
  }
  return next
}
