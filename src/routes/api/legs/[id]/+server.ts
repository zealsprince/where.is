import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { actor, endpoint, found, LEG_FIELDS, legById, noContent, notFound, patch, pathId, readBody } from '#lib/server/api.ts'
import { routeLeg } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { deleteLeg, updateLeg } from '#lib/server/legs.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const leg = await legById(me, pathId(params.id))
  const input = patch(leg, await readBody(request), LEG_FIELDS)

  const updated = await updateLeg(db, me, leg.id, input)

  return json(found(updated && await routeLeg(db, me, updated)))
})

export const DELETE: RequestHandler = endpoint(async ({ params, locals }) => {
  if (!await deleteLeg(db, actor(locals), pathId(params.id)))
    notFound()

  return noContent()
})
