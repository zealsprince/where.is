import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { endpoint, found, noContent, notFound, patch, pathId, PIN_FIELDS, pinById, readBody } from '#lib/server/api.ts'
import { deleteDayTripPin, updateDayTripPin } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request }) => {
  const pin = pinById(pathId(params.id))
  const input = patch(pin, await readBody(request), PIN_FIELDS)

  return json(found(updateDayTripPin(db, pin.id, input)))
})

export const DELETE: RequestHandler = endpoint(({ params }) => {
  if (!deleteDayTripPin(db, pathId(params.id)))
    notFound()

  return noContent()
})
