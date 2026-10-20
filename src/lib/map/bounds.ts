export interface Pin {
  id: number
  tripId?: number
  name: string
  lat: number
  lng: number
  position: number
}

// A check-in, drawn in gold on top of the trip pins
export interface Marker {
  lat: number
  lng: number
  label: string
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
  const groups = new Map<number | undefined, T[]>()
  for (const stop of stops) {
    const group = groups.get(stop.tripId)
    if (group)
      group.push(stop)
    else
      groups.set(stop.tripId, [stop])
  }
  return [
    ...groups.values(),
  ].map(group => group.toSorted((a, b) => a.position - b.position))
}
