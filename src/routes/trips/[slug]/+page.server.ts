import type { PageServerLoad } from './$types'
import { error } from '@sveltejs/kit'
import { and, asc, eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { db } from '#lib/server/db/index.ts'
import { stops, trips } from '#lib/server/db/schema.ts'
import { tripVisibleTo } from '#lib/server/visibility.ts'

export const load: PageServerLoad = ({ params, locals }) => {
  const trip = db.select().from(trips).where(and(eq(trips.slug, params.slug), tripVisibleTo(locals.user))).get()
  if (!trip)
    error(404, createT(locals.locale)('errors.tripNotFound'))

  return {
    trip,
    stops: db.select().from(stops).where(eq(stops.tripId, trip.id)).orderBy(asc(stops.position)).all(),
  }
}
