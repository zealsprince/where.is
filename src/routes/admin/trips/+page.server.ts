import type { Actions, PageServerLoad } from './$types'
import { resolve } from '$app/paths'
import { redirect } from '@sveltejs/kit'
import { count, desc, eq } from 'drizzle-orm'
import { db } from '#lib/server/db/index.ts'
import { stops, trips } from '#lib/server/db/schema.ts'
import { attempt, fields } from '#lib/server/form.ts'
import { notifyTripPublished } from '#lib/server/notifications.ts'
import { createTrip } from '#lib/server/trips.ts'

export const load: PageServerLoad = () => {
  return {
    trips: db.select({
      id: trips.id,
      title: trips.title,
      startDate: trips.startDate,
      endDate: trips.endDate,
      visibility: trips.visibility,
      stopCount: count(stops.id),
    })
      .from(trips)
      .leftJoin(stops, eq(stops.tripId, trips.id))
      .groupBy(trips.id)
      .orderBy(desc(trips.startDate))
      .all(),
  }
}

export const actions: Actions = {
  create: async ({ request, locals }) => {
    const values = fields(await request.formData(), [
      'title',
      'startDate',
      'endDate',
      'visibility',
      'summary',
    ])
    const created = attempt(locals.locale, 'newTrip', values, () => createTrip(db, values))
    if (!created.ok)
      return created.failure
    notifyTripPublished(db, created.result)
    redirect(303, resolve('/admin/trips/[id]', {
      id: String(created.result.id),
    }))
  },
}
