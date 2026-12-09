import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { direction, endpoint, legById, pathId, readBody } from '#lib/server/api.ts'
import { db } from '#lib/server/db/index.ts'
import { moveLeg } from '#lib/server/legs.ts'

export const POST: RequestHandler = endpoint(async ({ params, request }) => {
  const leg = await legById(pathId(params.id))

  await moveLeg(db, leg.id, direction(await readBody(request)))
  return json(await legById(leg.id))
})
