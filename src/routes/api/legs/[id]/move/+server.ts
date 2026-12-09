import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { actor, direction, endpoint, legById, pathId, readBody } from '#lib/server/api.ts'
import { db } from '#lib/server/db/index.ts'
import { moveLeg } from '#lib/server/legs.ts'

export const POST: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const leg = await legById(me, pathId(params.id))

  await moveLeg(db, me, leg.id, direction(await readBody(request)))
  return json(await legById(me, leg.id))
})
