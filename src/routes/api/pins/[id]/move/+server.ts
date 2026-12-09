import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { direction, endpoint, pathId, pinById, readBody } from '#lib/server/api.ts'
import { moveDayTripPinCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'

export const POST: RequestHandler = endpoint(async ({ params, request }) => {
  const pin = await pinById(pathId(params.id))

  await moveDayTripPinCommand(db, pin.id, direction(await readBody(request)))
  return json(await pinById(pin.id))
})
