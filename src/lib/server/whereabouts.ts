import type { Phase } from '#lib/itinerary.ts'
import type { Home, Trip } from './db/schema.ts'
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
  // This reader may know where I live, as canSeeHomesOf says
  seesHome: boolean
  // A trip this reader can't see is underway
  hiddenUnderway: boolean
  // Where I live today, when I've said
  home?: Home | null
  day: string
}

// Guests are told the town I live in. Two decimals put its pin within a kilometre of whatever I typed for home and
// no closer, so a street address entered there never reaches the map
export function coarse(value: number | null) {
  return value === null
    ? null
    : Math.round(value * 100) / 100
}

// The answer to the question the site is named after, as far as this reader is allowed to know it.
//   trip: on a trip they can see, at a stop when the itinerary has dates
//   home: nothing underway anywhere. Only said to whoever my home setting lets know it, my guests unless I've
//         said otherwise, and never while a trip they can't see is underway, which would make it a lie
//   next: nothing to say about today, but there's a trip coming
export function whereabouts({ phases, stopsOf, seesHome, hiddenUnderway, home = null, day }: WhereaboutsInput) {
  const [underway] = phases.now
  const [upcoming] = phases.next

  const next = upcoming
    ? { slug: upcoming.slug, title: upcoming.title, startDate: upcoming.startDate }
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
      next: null,
      home: null,
    }
  }

  const rest = {
    place: null,
    trip: null,
    next,
    home: null,
  }

  if (seesHome && !hiddenUnderway) {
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
