import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { desc } from 'drizzle-orm'
import { actor, created, endpoint, notify, pick, readBody, TRIP_FIELDS } from '#lib/server/api.ts'
import { createTripCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { trips } from '#lib/server/db/schema.ts'
import { tripsEditableBy } from '#lib/server/policy.ts'

export const GET: RequestHandler = endpoint(async ({ locals }) => {
  return json(await db.select({
    id: trips.id,
    slug: trips.slug,
    title: trips.title,
    startDate: trips.startDate,
    endDate: trips.endDate,
    visibility: trips.visibility,
    updatedAt: trips.updatedAt,
  })
    .from(trips)
    .where(tripsEditableBy(actor(locals)))
    .orderBy(desc(trips.startDate), desc(trips.id)))
})

export const POST: RequestHandler = endpoint(async ({ request, locals }) => {
  const body = await readBody(request)
  return created(await createTripCommand(db, actor(locals), pick(body, TRIP_FIELDS), {
    notify: notify(body.notify),
  }))
})
