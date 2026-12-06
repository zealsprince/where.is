import type { Phase } from '#lib/itinerary.ts'
import type { Home, Trip } from './db/schema.ts'
import type { RedactedPing } from './pings.ts'
import { currentStop, lastDay } from '#lib/itinerary.ts'

interface Leg {
  name: string
  country: string | null
  arriveOn: string | null
  departOn: string | null
}

type Listed = Pick<Trip, 'id' | 'slug' | 'title' | 'startDate' | 'endDate'>

export interface WhereaboutsInput {
  // The trips this reader may see, sorted into phases
  phases: Record<Phase, Listed[]>
  stopsOf: (trip: Listed) => Leg[]
  // The newest check-in this reader may see, already redacted for them
  ping: RedactedPing | null
  // That check-in was made at home, so outside a trip it leaves home as the answer
  pingAtHome?: boolean
  signedIn: boolean
  // A trip this reader can't see is underway
  hiddenUnderway: boolean
  // Where I live today, when I've said
  home?: Home | null
  day: string
  now: Date
}

// Guests are told the town I live in. Two decimals put its pin within a kilometre of whatever I typed for home and
// no closer, so a street address entered there never reaches the map
export function coarse(value: number | null) {
  return value === null
    ? null
    : Math.round(value * 100) / 100
}

// A check-in outside a trip says where I am for two days. After that I've most likely gone home, and it stops speaking for me
export const FRESH_PING_MS = 2 * 24 * 60 * 60 * 1000

// The answer to the question the site is named after, as far as this reader is allowed to know it.
//   trip: on a trip they can see, at a stop when the itinerary has dates
//   seen: no such trip, but a check-in fresh enough to go by
//   home: nothing underway anywhere and no fresh check-in. Only said to people who are signed in, the open web
//         doesn't need to know when the flat is occupied or which town it's in, and never while a trip
//         they can't see is underway, which would make it a lie
//   next: nothing to say about today, but there's a trip coming
export function whereabouts({ phases, stopsOf, ping, pingAtHome = false, signedIn, hiddenUnderway, home = null, day, now }: WhereaboutsInput) {
  const [underway] = phases.now
  const [upcoming] = phases.next

  const next = upcoming
    ? { slug: upcoming.slug, title: upcoming.title, startDate: upcoming.startDate }
    : null

  // During a trip every check-in since it started counts, however long ago
  const fresh = ping !== null && now.getTime() - Date.parse(ping.pingedAt) < FRESH_PING_MS
  const seen = ping !== null && (fresh || (underway !== undefined && ping.pingedAt.slice(0, 10) >= underway.startDate)) && (underway !== undefined || !pingAtHome)
    ? ping
    : null

  if (underway) {
    const legs = stopsOf(underway)
    const stop = currentStop(legs, day)

    return {
      state: 'trip' as const,
      place: stop
        ? { name: stop.name, country: stop.country }
        : null,
      trip: {
        slug: underway.slug,
        title: underway.title,
        // A stop without a departure runs to the end of the trip
        until: stop?.departOn ?? lastDay(underway, legs),
      },
      seen,
      next: null,
      home: null,
    }
  }

  const rest = {
    place: null,
    trip: null,
    seen: null,
    next,
    home: null,
  }

  if (seen) {
    return {
      ...rest,
      state: 'seen' as const,
      place: { name: seen.place, country: seen.country },
      seen,
    }
  }

  if (signedIn && !hiddenUnderway) {
    return {
      ...rest,
      state: 'home' as const,
      home: home && {
        name: home.name,
        country: home.country,
        lat: coarse(home.lat),
        lng: coarse(home.lng),
      },
    }
  }

  return next
    ? { ...rest, state: 'next' as const }
    : null
}

export type Whereabouts = ReturnType<typeof whereabouts>
