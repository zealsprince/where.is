import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { direction, endpoint, pathId, pinById, readBody } from '#lib/server/api.ts'
import { moveDayTripPin } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'

export const POST: RequestHandler = endpoint(async ({ params, request }) => {
  const pin = pinById(pathId(params.id))

  moveDayTripPin(db, pin.id, direction(await readBody(request)))
  return json(pinById(pin.id))
})
