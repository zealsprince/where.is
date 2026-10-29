import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { endpoint, found, noContent, notFound, patch, pathId, readBody, STOP_FIELDS, stopById } from '#lib/server/api.ts'
import { db } from '#lib/server/db/index.ts'
import { deleteStop, updateStop } from '#lib/server/trips.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request }) => {
  const stop = stopById(pathId(params.id))
  const input = patch(stop, await readBody(request), STOP_FIELDS)

  return json(found(updateStop(db, stop.id, input)))
})

export const DELETE: RequestHandler = endpoint(({ params }) => {
  if (!deleteStop(db, pathId(params.id)))
    notFound()

  return noContent()
})
