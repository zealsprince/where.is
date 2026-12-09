import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { actor, endpoint, found, noContent, notFound, patch, pathId, PIN_FIELDS, pinById, readBody } from '#lib/server/api.ts'
import { deleteDayTripPinCommand, updateDayTripPinCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const pin = await pinById(me, pathId(params.id))
  const input = patch(pin, await readBody(request), PIN_FIELDS)

  return json(found(await updateDayTripPinCommand(db, me, pin.id, input)))
})

export const DELETE: RequestHandler = endpoint(async ({ params, locals }) => {
  if (!await deleteDayTripPinCommand(db, actor(locals), pathId(params.id)))
    notFound()

  return noContent()
})
