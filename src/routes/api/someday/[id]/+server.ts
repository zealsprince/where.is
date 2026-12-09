import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { actor, DESTINATION_FIELDS, destinationById, endpoint, found, noContent, notFound, patch, pathId, readBody } from '#lib/server/api.ts'
import { updateDestinationCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { deleteDestination } from '#lib/server/destinations.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const destination = await destinationById(me, pathId(params.id))
  const input = patch(destination, await readBody(request), DESTINATION_FIELDS)

  const updated = await updateDestinationCommand(db, me, destination.id, input)
  return json({
    ...found(updated.destination),
    geocodeFailed: updated.geocodeFailed,
  })
})

export const DELETE: RequestHandler = endpoint(async ({ params, locals }) => {
  if (!await deleteDestination(db, actor(locals), pathId(params.id)))
    notFound()

  return noContent()
})
