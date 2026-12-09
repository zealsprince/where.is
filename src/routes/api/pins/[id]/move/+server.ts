import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { actor, direction, endpoint, pathId, pinById, readBody } from '#lib/server/api.ts'
import { moveDayTripPinCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'

export const POST: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const pin = await pinById(me, pathId(params.id))

  await moveDayTripPinCommand(db, me, pin.id, direction(await readBody(request)))
  return json(await pinById(me, pin.id))
})
