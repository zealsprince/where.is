import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { direction, endpoint, pathId, readBody, stopById } from '#lib/server/api.ts'
import { db } from '#lib/server/db/index.ts'
import { moveStop } from '#lib/server/trips.ts'

export const POST: RequestHandler = endpoint(async ({ params, request }) => {
  const stop = stopById(pathId(params.id))

  moveStop(db, stop.id, direction(await readBody(request)))
  return json(stopById(stop.id))
})
