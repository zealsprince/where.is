import type { Actions, PageServerLoad } from './$types'
import { resolve } from '$app/paths'
import { redirect } from '@sveltejs/kit'
import { count, desc, eq } from 'drizzle-orm'
import { admin } from '#lib/server/auth/guard.ts'
import { createTripCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { stops, trips } from '#lib/server/db/schema.ts'
import { attempt, fields } from '#lib/server/form.ts'
import { tripsEditableBy } from '#lib/server/policy.ts'

export const load: PageServerLoad = async ({ locals }) => {
  return {
    trips: await db.select({
      id: trips.id,
      title: trips.title,
      startDate: trips.startDate,
      endDate: trips.endDate,
      visibility: trips.visibility,
      stopCount: count(stops.id),
    })
      .from(trips)
      .leftJoin(stops, eq(stops.tripId, trips.id))
      .where(tripsEditableBy(admin(locals)))
      .groupBy(trips.id)
      .orderBy(desc(trips.startDate)),
  }
}

export const actions: Actions = {
  create: async ({ request, locals }) => {
    const values = fields(await request.formData(), [
      'title',
      'startDate',
      'endDate',
      'visibility',
      'mode',
      'summary',
    ])
    const created = await attempt(locals.locale, 'newTrip', values, () => createTripCommand(db, admin(locals), values))
    if (!created.ok)
      return created.failure
    redirect(303, resolve('/admin/trips/[id]', {
      id: String(created.result.id),
    }))
  },
}
