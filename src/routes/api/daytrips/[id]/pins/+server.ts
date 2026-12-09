import type { RequestHandler } from './$types'
import { actor, created, dayTripById, endpoint, found, pathId, pick, PIN_FIELDS, readBody } from '#lib/server/api.ts'
import { addDayTripPinCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'

export const POST: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const dayTrip = await dayTripById(me, pathId(params.id))
  const input = pick(await readBody(request), PIN_FIELDS)

  const { pin, geocodeFailed } = await addDayTripPinCommand(db, me, dayTrip.id, input)
  return created({
    ...found(pin),
    geocodeFailed,
  })
})
