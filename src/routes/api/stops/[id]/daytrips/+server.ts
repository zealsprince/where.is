import type { RequestHandler } from './$types'
import { created, DAY_TRIP_FIELDS, endpoint, found, pathId, pick, readBody, stopById } from '#lib/server/api.ts'
import { addDayTripCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'

export const POST: RequestHandler = endpoint(async ({ params, request }) => {
  const stop = await stopById(pathId(params.id))
  const input = pick(await readBody(request), DAY_TRIP_FIELDS)

  return created(found(await addDayTripCommand(db, stop.id, input)))
})
