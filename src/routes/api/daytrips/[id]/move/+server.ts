import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { dayTripById, direction, endpoint, pathId, readBody } from '#lib/server/api.ts'
import { moveDayTrip } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'

export const POST: RequestHandler = endpoint(async ({ params, request }) => {
  const dayTrip = await dayTripById(pathId(params.id))

  await moveDayTrip(db, dayTrip.id, direction(await readBody(request)))
  return json(await dayTripById(dayTrip.id))
})
