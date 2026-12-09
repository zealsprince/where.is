import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { endpoint, found, noContent, notFound, patch, pathId, PIN_FIELDS, pinById, readBody } from '#lib/server/api.ts'
import { deleteDayTripPinCommand, updateDayTripPinCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request }) => {
  const pin = await pinById(pathId(params.id))
  const input = patch(pin, await readBody(request), PIN_FIELDS)

  return json(found(await updateDayTripPinCommand(db, pin.id, input)))
})

export const DELETE: RequestHandler = endpoint(async ({ params }) => {
  if (!await deleteDayTripPinCommand(db, pathId(params.id)))
    notFound()

  return noContent()
})
