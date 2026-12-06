import { km } from './geo.ts'

interface Place {
  name: string
  lat: number | null
  lng: number | null
}

interface Comparable {
  id: number
  countries: readonly string[]
  stops: readonly Place[]
}

export interface Similar<T> {
  trip: T
  // Names of this trip's places that the other one passed through too, as the other trip calls them
  shared: string[]
}

// Two stops this close are the same place, give or take which side of town I slept on
const NEAR_KM = 25
const MAX = 3

const placed = (stop: Place): stop is Place & { lat: number, lng: number } => stop.lat !== null && stop.lng !== null

// The trips that went where this one went. Places in common count first, and a shared country only breaks a tie,
// so a trip through the same towns beats one that only crossed the same border
export function similarTrips<T extends Comparable>(trip: Comparable, others: readonly T[]): Similar<T>[] {
  const mine = trip.stops.filter(placed)

  return others
    .filter(other => other.id !== trip.id)
    .map((other) => {
      const shared = [
        ...new Set(other.stops
          .filter(stop => placed(stop) && mine.some(place => km(place, stop) <= NEAR_KM))
          .map(stop => stop.name)),
      ]
      const countries = other.countries.filter(country => trip.countries.includes(country)).length

      return { trip: other, shared, countries }
    })
    .filter(({ shared }) => shared.length)
    .sort((a, b) => b.shared.length - a.shared.length || b.countries - a.countries)
    .slice(0, MAX)
    .map(({ trip, shared }) => ({ trip, shared }))
}
