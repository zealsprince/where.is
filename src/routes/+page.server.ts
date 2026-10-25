import type { Pin } from '#lib/map/bounds.ts'
import type { PageServerLoad } from './$types'
import { asc, desc, eq } from 'drizzle-orm'
import { dayTripRoutes } from '#lib/map/bounds.ts'
import { dayTripsWhere } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { stops, trips } from '#lib/server/db/schema.ts'
import { latestPing } from '#lib/server/pings.ts'
import { tripVisibleTo } from '#lib/server/visibility.ts'

const MAX_COUNTRIES = 3

export const load: PageServerLoad = ({ locals }) => {
  const visible = tripVisibleTo(locals.user)
  const rows = db.select({
    id: stops.id,
    tripId: stops.tripId,
    name: stops.name,
    country: stops.country,
    lat: stops.lat,
    lng: stops.lng,
    position: stops.position,
  })
    .from(stops)
    .innerJoin(trips, eq(trips.id, stops.tripId))
    .where(visible)
    .orderBy(desc(trips.startDate), asc(stops.position))
    .all()

  const pins: Pin[] = []
  const countries = new Map<number, string[]>()
  for (const { country, lat, lng, ...stop } of rows) {
    if (lat !== null && lng !== null)
      pins.push({ ...stop, lat, lng })
    const list = countries.get(stop.tripId) ?? []
    if (country && !list.includes(country) && list.length < MAX_COUNTRIES)
      list.push(country)
    countries.set(stop.tripId, list)
  }

  // Day trips draw on the map but stay out of the legend and the country stamps
  const dayTrips = dayTripRoutes(dayTripsWhere(db, visible))

  return {
    trips: db.select().from(trips).where(visible).orderBy(desc(trips.startDate)).all().map(trip => ({
      ...trip,
      countries: countries.get(trip.id) ?? [],
    })),
    pins,
    dayTrips,
    ping: latestPing(db, locals.user),
    now: new Date().toISOString(),
  }
}
