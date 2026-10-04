import type { PageServerLoad } from './$types'
import { error } from '@sveltejs/kit'
import { asc, eq } from 'drizzle-orm'
import { db } from '#lib/server/db/index.ts'
import { stops, trips } from '#lib/server/db/schema.ts'

export const load: PageServerLoad = ({ params }) => {
  const trip = db.select().from(trips).where(eq(trips.slug, params.slug)).get()
  if (!trip)
    error(404, 'Trip not found')

  return {
    trip,
    stops: db.select().from(stops).where(eq(stops.tripId, trip.id)).orderBy(asc(stops.position)).all(),
  }
}
