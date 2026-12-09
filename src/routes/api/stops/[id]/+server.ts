import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { actor, endpoint, found, noContent, notFound, patch, pathId, readBody, STOP_FIELDS, stopById } from '#lib/server/api.ts'
import { updateStopCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { deleteStop } from '#lib/server/trips.ts'

// Clearing a stop's coordinates looks it up again by name, the same as adding one
export const PATCH: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const stop = await stopById(me, pathId(params.id))
  const input = patch(stop, await readBody(request), STOP_FIELDS)

  const updated = await updateStopCommand(db, me, stop.id, input)
  return json({
    ...found(updated.stop),
    geocodeFailed: updated.geocodeFailed,
  })
})

export const DELETE: RequestHandler = endpoint(async ({ params, locals }) => {
  if (!await deleteStop(db, actor(locals), pathId(params.id)))
    notFound()

  return noContent()
})
