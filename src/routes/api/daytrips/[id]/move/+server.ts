import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { actor, dayTripById, direction, endpoint, pathId, readBody } from '#lib/server/api.ts'
import { moveDayTrip } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'

export const POST: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const dayTrip = await dayTripById(me, pathId(params.id))

  await moveDayTrip(db, me, dayTrip.id, direction(await readBody(request)))
  return json(await dayTripById(me, dayTrip.id))
})
