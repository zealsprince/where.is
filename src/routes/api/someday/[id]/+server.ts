import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { DESTINATION_FIELDS, destinationById, endpoint, found, noContent, notFound, patch, pathId, readBody } from '#lib/server/api.ts'
import { updateDestinationCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { deleteDestination } from '#lib/server/destinations.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request }) => {
  const destination = await destinationById(pathId(params.id))
  const input = patch(destination, await readBody(request), DESTINATION_FIELDS)

  const updated = await updateDestinationCommand(db, destination.id, input)
  return json({
    ...found(updated.destination),
    geocodeFailed: updated.geocodeFailed,
  })
})

export const DELETE: RequestHandler = endpoint(async ({ params }) => {
  if (!await deleteDestination(db, pathId(params.id)))
    notFound()

  return noContent()
})
