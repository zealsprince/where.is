import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { actor, direction, endpoint, pathId, readBody, stopById } from '#lib/server/api.ts'
import { db } from '#lib/server/db/index.ts'
import { moveStop } from '#lib/server/trips.ts'

export const POST: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const stop = await stopById(me, pathId(params.id))

  await moveStop(db, me, stop.id, direction(await readBody(request)))
  return json(await stopById(me, stop.id))
})
