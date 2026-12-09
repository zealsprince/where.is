import type { PlanTarget } from '#lib/server/commands.ts'
import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { badRequest, destinationById, endpoint, findTrip, found, notify, pathId, pick, PLAN_TRIP_FIELDS, readBody } from '#lib/server/api.ts'
import { planDestinationCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { ValidationError } from '#lib/server/trips.ts'

export const POST: RequestHandler = endpoint(async ({ params, request }) => {
  const destination = await destinationById(pathId(params.id))
  const body = await readBody(request)

  let target: PlanTarget
  if (body.tripSlug === undefined || body.tripSlug === null) {
    target = {
      trip: pick(body, PLAN_TRIP_FIELDS),
    }
  }
  else {
    if (PLAN_TRIP_FIELDS.some(name => Object.hasOwn(body, name)))
      badRequest('Send either tripSlug or the fields for a new trip, not both')

    const trip = await findTrip(String(body.tripSlug))
    if (!trip)
      throw new ValidationError('errors.tripNotFound')

    target = { tripId: trip.id }
  }

  const planned = found(await planDestinationCommand(db, destination.id, target, {
    notify: notify(body.notify),
  }))
  return json({ ...planned.destination, trip: planned.trip, geocodeFailed: planned.geocodeFailed })
})
