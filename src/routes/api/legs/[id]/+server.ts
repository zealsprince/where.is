import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { endpoint, found, LEG_FIELDS, legById, noContent, notFound, patch, pathId, readBody } from '#lib/server/api.ts'
import { db } from '#lib/server/db/index.ts'
import { deleteLeg, updateLeg } from '#lib/server/legs.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request }) => {
  const leg = legById(pathId(params.id))
  const input = patch(leg, await readBody(request), LEG_FIELDS)

  return json(found(updateLeg(db, leg.id, input)))
})

export const DELETE: RequestHandler = endpoint(({ params }) => {
  if (!deleteLeg(db, pathId(params.id)))
    notFound()

  return noContent()
})
