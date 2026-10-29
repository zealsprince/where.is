import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { endpoint, found, noContent, notFound, patch, pathId, PING_FIELDS, pingById, readBody } from '#lib/server/api.ts'
import { db } from '#lib/server/db/index.ts'
import { deletePing, updatePing } from '#lib/server/pings.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request }) => {
  const ping = pingById(pathId(params.id))
  const input = patch(ping, await readBody(request), PING_FIELDS)

  return json(found(updatePing(db, ping.id, input)))
})

export const DELETE: RequestHandler = endpoint(({ params }) => {
  if (!deletePing(db, pathId(params.id)))
    notFound()

  return noContent()
})
