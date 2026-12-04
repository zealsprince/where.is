import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { endpoint, found, LEG_FIELDS, legById, noContent, notFound, patch, pathId, readBody } from '#lib/server/api.ts'
import { routeLeg } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { deleteLeg, updateLeg } from '#lib/server/legs.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request }) => {
  const leg = legById(pathId(params.id))
  const input = patch(leg, await readBody(request), LEG_FIELDS)

  const updated = updateLeg(db, leg.id, input)

  return json(found(updated && await routeLeg(db, updated)))
})

export const DELETE: RequestHandler = endpoint(({ params }) => {
  if (!deleteLeg(db, pathId(params.id)))
    notFound()

  return noContent()
})
