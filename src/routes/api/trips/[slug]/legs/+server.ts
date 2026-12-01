import type { RequestHandler } from './$types'
import { created, endpoint, LEG_FIELDS, pick, readBody, tripBySlug } from '#lib/server/api.ts'
import { db } from '#lib/server/db/index.ts'
import { addLeg } from '#lib/server/legs.ts'

export const POST: RequestHandler = endpoint(async ({ params, request }) => {
  const trip = tripBySlug(params.slug)
  const input = pick(await readBody(request), LEG_FIELDS)

  return created(addLeg(db, trip.id, input))
})
