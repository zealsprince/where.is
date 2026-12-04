import type { Mode } from './look.ts'

export interface Station {
  name: string
  lat: number
  lng: number
}

// More than this and the lookups, a second apart, take longer than anyone waits on a form
export const MAX_STATIONS = 20

// Stations as I type them, in the order I passed through, split on commas or new lines
export function parseStations(text: string | null | undefined): string[] {
  return (text ?? '').split(/[,\n]/).map(name => name.trim()).filter(Boolean)
}

// From the stop before, through every station in turn, into the stop, all in one mode. With no stations it's one leg
// straight there
export function stationChain(from: Station, stations: readonly Station[], to: Station, mode: Mode | null) {
  const points = [from, ...stations, to]

  return points.slice(1).map((end, index) => {
    const start = points[index]
    return {
      fromName: start.name,
      fromLat: start.lat,
      fromLng: start.lng,
      toName: end.name,
      toLat: end.lat,
      toLng: end.lng,
      mode: mode ?? undefined,
    }
  })
}

// The other way round, for the form: the stations a chain of legs already passes through, as I'd type them
export function stationsOf(chain: readonly { toName: string }[]) {
  return chain.slice(0, -1).map(leg => leg.toName).join(', ')
}
