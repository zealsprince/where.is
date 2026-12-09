import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { actor, DAY_TRIP_FIELDS, dayTripById, endpoint, found, noContent, notFound, patch, pathId, readBody } from '#lib/server/api.ts'
import { updateDayTripCommand } from '#lib/server/commands.ts'
import { deleteDayTrip } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const dayTrip = await dayTripById(me, pathId(params.id))
  const input = patch(dayTrip, await readBody(request), DAY_TRIP_FIELDS)

  return json(found(await updateDayTripCommand(db, me, dayTrip.id, input)))
})

export const DELETE: RequestHandler = endpoint(async ({ params, locals }) => {
  if (!await deleteDayTrip(db, actor(locals), pathId(params.id)))
    notFound()

  return noContent()
})
