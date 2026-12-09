import type { RequestHandler } from './$types'
import { actor, created, endpoint, found, pick, readBody, STOP_FIELDS, tripBySlug } from '#lib/server/api.ts'
import { addStopCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'

export const POST: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const trip = await tripBySlug(me, params.slug)
  const input = pick(await readBody(request), STOP_FIELDS)

  const { stop, geocodeFailed } = await addStopCommand(db, me, trip.id, input)
  return created({
    ...found(stop),
    geocodeFailed,
  })
})
