import type { RequestHandler } from './$types'
import { actor, created, endpoint, found, LEG_FIELDS, pick, readBody, tripBySlug } from '#lib/server/api.ts'
import { routeLeg } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { addLeg } from '#lib/server/legs.ts'

export const POST: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const trip = await tripBySlug(me, params.slug)
  const input = pick(await readBody(request), LEG_FIELDS)

  return created(await routeLeg(db, me, found(await addLeg(db, me, trip.id, input))))
})
