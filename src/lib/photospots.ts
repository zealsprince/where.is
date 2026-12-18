// Where a day's photos were taken, boiled down to the places I stopped at. Used to lay out a day trip from the photos
// I took on it, so the camera's GPS stands in for the track I didn't record
import type { LatLng } from './geo.ts'
import { km } from './geo.ts'

export interface PhotoPoint {
  lat: number
  lng: number
  // When it was taken, ISO or EXIF style. Only the order matters
  takenAt: string
}

export interface PhotoSpot {
  lat: number
  lng: number
  // How many photos were taken there, and from when to when
  count: number
  from: string
  to: string
}

// A new place once a photo lands this far from where the last ones were taken, or once this long has gone by without
// one. A walk round a cape stays one place, a drive to the next town doesn't, and neither does an hour somewhere else
// just up the path
const SPREAD_KM = 0.6
const QUIET_MINUTES = 15
// A stop is somewhere I stayed. A burst out of the car window is over in a minute or two
const STAY_MINUTES = 5
// A place within this of where the day starts or ends is the base itself, which the day trip already starts from
const END_KM = 0.4

// EXIF writes its dates with colons, 2024:09:21 14:01:00. Without a zone it's read as local, which is fine for gaps
function minutes(takenAt: string) {
  return Date.parse(takenAt.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3').replace(' ', 'T')) / 60_000
}

// The places in the order I got to them. ends are where the day trip starts and finishes, so a place right there is
// left to them. most keeps the busiest places when there are more than the route can hold
export function photoSpots(points: readonly PhotoPoint[], { ends = [], most = Infinity }: { ends?: readonly LatLng[], most?: number } = {}): PhotoSpot[] {
  const ordered = points
    .filter(point => Number.isFinite(point.lat) && Number.isFinite(point.lng) && !(point.lat === 0 && point.lng === 0))
    .toSorted((a, b) => a.takenAt.localeCompare(b.takenAt))

  const groups: PhotoPoint[][] = []
  for (const point of ordered) {
    const current = groups.at(-1)
    const quiet = current
      ? minutes(point.takenAt) - minutes(current.at(-1)!.takenAt)
      : 0
    if (current && km(centre(current), point) <= SPREAD_KM && !(quiet > QUIET_MINUTES))
      current.push(point)
    else
      groups.push([point])
  }

  const spots = groups
    .filter(group => minutes(group.at(-1)!.takenAt) - minutes(group[0].takenAt) >= STAY_MINUTES)
    .map((group): PhotoSpot => ({
      ...centre(group),
      count: group.length,
      from: group[0].takenAt,
      to: group.at(-1)!.takenAt,
    }))
    .filter(spot => !ends.some(end => km(end, spot) <= END_KM))

  if (spots.length <= most)
    return spots

  // The busiest places, still in the order I got to them
  const kept = new Set(spots.toSorted((a, b) => b.count - a.count).slice(0, most))
  return spots.filter(spot => kept.has(spot))
}

function centre(group: readonly LatLng[]) {
  return {
    lat: group.reduce((sum, point) => sum + point.lat, 0) / group.length,
    lng: group.reduce((sum, point) => sum + point.lng, 0) / group.length,
  }
}
