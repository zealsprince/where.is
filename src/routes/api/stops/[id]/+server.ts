import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { endpoint, found, noContent, notFound, patch, pathId, readBody, STOP_FIELDS, stopById } from '#lib/server/api.ts'
import { updateStopCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { deleteStop } from '#lib/server/trips.ts'

// Clearing a stop's coordinates looks it up again by name, the same as adding one
export const PATCH: RequestHandler = endpoint(async ({ params, request }) => {
  const stop = await stopById(pathId(params.id))
  const input = patch(stop, await readBody(request), STOP_FIELDS)

  const updated = await updateStopCommand(db, stop.id, input)
  return json({
    ...found(updated.stop),
    geocodeFailed: updated.geocodeFailed,
  })
})

export const DELETE: RequestHandler = endpoint(async ({ params }) => {
  if (!await deleteStop(db, pathId(params.id)))
    notFound()

  return noContent()
})
