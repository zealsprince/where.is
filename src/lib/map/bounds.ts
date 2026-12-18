import type { Mode } from '../look.ts'
import { groupBy } from '../group.ts'

export interface Pin {
  id: number
  tripId?: number
  name: string
  lat: number
  lng: number
  position: number
  // The trip's ink as a CSS colour, the site's red when left out
  color?: string
  // How I got to this stop: its own way when it went differently, otherwise the trip's
  mode?: Mode
  // Somewhere the trip ran from: on the map, but without a number
  base?: boolean
  // A few hours on the way: on the map like a base, small and without a number
  stopover?: boolean
  // Its number in the list beside the map. A stop without coordinates still takes a number there, so the map can't
  // count its own pins and match
  number?: number | null
  // How many days I stayed, so a trip played out on the map rests here as long
  days?: number
}

// What each stop of one trip is called, in position order: a base or a stopover gets no number and the rest count up
// past it
export function stopNumbers(stops: readonly { id: number, base?: boolean, stopover?: boolean }[]) {
  let count = 0
  return new Map(stops.map(stop => [
    stop.id,
    stop.base || stop.stopover
      ? null
      : ++count,
  ]))
}

// Where I am, drawn in gold on top of the trip pins, with its own glyph and title
export interface Marker {
  lat: number
  lng: number
  label: string
  glyph: string
  title: string
}

// A place I want to go with no trip planned yet, drawn as an empty pin
export interface SomedayPin {
  id: number
  name: string
  lat: number
  lng: number
}

// One day trip from a stop, drawn as its own loop out from the base and back
export interface DayTripRoute {
  // Which day trip it is, so the map can find the steps laid out for it
  id?: number
  stopId: number
  pins: { lat: number, lng: number, label: string, name?: string }[]
  // The day it happened, so a trip played out on the map draws it in turn while resting at its base
  date?: string
  mode?: Mode
  // The routed loop from the base through the pins and back, [lng, lat] each
  path?: [number, number][]
}

export type Bounds = [[number, number], [number, number]]

export function boundsFor(points: readonly { lat: number, lng: number }[]): Bounds | null {
  if (!points.length)
    return null
  let minLng = Infinity
  let minLat = Infinity
  let maxLng = -Infinity
  let maxLat = -Infinity
  for (const { lat, lng } of points) {
    minLng = Math.min(minLng, lng)
    minLat = Math.min(minLat, lat)
    maxLng = Math.max(maxLng, lng)
    maxLat = Math.max(maxLat, lat)
  }
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ]
}

// Groups come out in the order their trip first appears, each sorted by position
export function groupByTrip<T extends { tripId?: number, position: number }>(stops: readonly T[]): T[][] {
  return [
    ...groupBy(stops, stop => stop.tripId).values(),
  ].map(group => group.toSorted((a, b) => a.position - b.position))
}

// Base to each pin in turn and back to base, or just the pins when the base isn't on the map
export function dayTripPath(base: { lat: number, lng: number } | undefined, pins: readonly { lat: number, lng: number }[]): [number, number][] {
  const points = base && pins.length
    ? [base, ...pins, base]
    : pins
  return points.length > 1
    ? points.map(({ lat, lng }) => [lng, lat])
    : []
}

// Flattens day trips keyed by stop into what the map draws
interface StoredDayTrip<P> {
  id?: number
  stopId: number
  pins: readonly P[]
  date?: string | null
  mode?: Mode | null
  path?: [number, number][] | null
}

export function dayTripRoutes<P extends DayTripRoute['pins'][number]>(byStop: Record<number, readonly StoredDayTrip<P>[]>): DayTripRoute[] {
  return Object.values(byStop).flat().map(({ id, stopId, pins, date, mode, path }) => ({
    ...id === undefined
      ? {}
      : { id },
    stopId,
    pins: pins.map(({ lat, lng, label, name }) => ({ lat, lng, label, name })),
    ...date
      ? { date }
      : {},
    ...mode
      ? { mode }
      : {},
    ...path?.length
      ? { path }
      : {},
  }))
}
