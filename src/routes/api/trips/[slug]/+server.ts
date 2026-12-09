import type { Trip } from '#lib/server/db/schema.ts'
import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { asc, eq } from 'drizzle-orm'
import { badRequest, created, endpoint, findTrip, found, noContent, notify, patch, pick, readBody, TRIP_FIELDS, tripBySlug } from '#lib/server/api.ts'
import { createTripCommand, updateTripCommand } from '#lib/server/commands.ts'
import { dayTripsForTrip } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { journalEntries, stops } from '#lib/server/db/schema.ts'
import { legsOf } from '#lib/server/legs.ts'
import { deleteTripPhotos, photosForTrip } from '#lib/server/photos.ts'
import { slugify } from '#lib/server/slug.ts'
import { storage } from '#lib/server/storage/index.ts'
import { deleteTrip } from '#lib/server/trips.ts'

async function details(trip: Trip, viewer: App.Locals['user']) {
  const dayTrips = await dayTripsForTrip(db, trip.id)
  const tripStops = await db.select().from(stops).where(eq(stops.tripId, trip.id)).orderBy(asc(stops.position))

  return {
    ...trip,
    stops: tripStops.map(stop => ({ ...stop, dayTrips: dayTrips[stop.id] ?? [] })),
    entries: await db.select()
      .from(journalEntries)
      .where(eq(journalEntries.tripId, trip.id))
      .orderBy(asc(journalEntries.date), asc(journalEntries.id)),
    photos: await photosForTrip(db, trip.id, viewer),
    legs: await legsOf(db, [trip.id]),
  }
}

export const GET: RequestHandler = endpoint(async ({ params, locals }) => {
  return json(await details(await tripBySlug(params.slug), locals.user))
})

export const PUT: RequestHandler = endpoint(async ({ params, request }) => {
  const body = await readBody(request)
  const input = pick(body, TRIP_FIELDS)
  const slug = input.slug ?? params.slug
  const existing = await findTrip(params.slug)

  if (existing) {
    return json(await updateTripCommand(db, existing.id, { ...input, slug }, {
      notify: notify(body.notify),
    }))
  }

  // createTrip would slugify a path like "Porto 2024" into porto-2024, and the next run would miss it by slug and fail as taken
  if (slugify(slug) !== slug)
    badRequest('The slug must be lowercase letters, digits and single hyphens')

  return created(await createTripCommand(db, { ...input, slug }, {
    notify: notify(body.notify),
  }))
})

export const PATCH: RequestHandler = endpoint(async ({ params, request }) => {
  const trip = await tripBySlug(params.slug)
  const body = await readBody(request)
  const input = patch(trip, body, TRIP_FIELDS)

  return json(found(await updateTripCommand(db, trip.id, input, {
    notify: notify(body.notify),
  })))
})

export const DELETE: RequestHandler = endpoint(async ({ params }) => {
  const trip = await tripBySlug(params.slug)

  await deleteTripPhotos(db, storage, trip.id)
  await deleteTrip(db, trip.id)
  return noContent()
})
