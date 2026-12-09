import type { Locale } from '#lib/i18n/index.ts'
import type { Actions, PageServerLoad } from './$types'
import { resolve } from '$app/paths'
import { error, fail, redirect } from '@sveltejs/kit'
import { asc, eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { DAY_TRIP_FIELDS, LEG_FIELDS, PHOTO_FIELDS, PIN_FIELDS } from '#lib/server/api.ts'
import {
  addDayTripCommand,
  addDayTripPinCommand,
  addPhotosCommand,
  deleteDayTripPinCommand,
  moveDayTripPinCommand,
  routeLeg,
  updateDayTripCommand,
  updateDayTripPinCommand,
  updateTripCommand,
} from '#lib/server/commands.ts'
import {
  dayTripBase,
  dayTripInTrip,
  dayTripsForTrip,
  deleteDayTrip,
  moveDayTrip,
  pinInTrip,
  stopInTrip,
} from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { journalEntries, stops, trips } from '#lib/server/db/schema.ts'
import { attempt, fields, notFound } from '#lib/server/form.ts'
import { homeIn, listHomes } from '#lib/server/homes.ts'
import { addLeg, deleteLeg, legInTrip, legsOf, moveLeg, updateLeg } from '#lib/server/legs.ts'
import { deletePhoto, deleteTripPhotos, movePhoto, photoInTrip, photosForTrip, updatePhoto } from '#lib/server/photos.ts'
import { storage } from '#lib/server/storage/index.ts'
import { deleteTrip } from '#lib/server/trips.ts'

// The title, dates and the way I travelled are edited on the trip page, so only these stay here
const SETTINGS = ['slug', 'visibility', 'ink', 'stamp'] as const

async function tripId(params: { id: string }, locale: Locale) {
  const id = Number(params.id)
  const trip = Number.isInteger(id)
    ? (await db.select({ id: trips.id }).from(trips).where(eq(trips.id, id)))[0]
    : undefined
  if (!trip)
    error(404, createT(locale)('errors.tripNotFound'))
  return trip.id
}

export const load: PageServerLoad = async ({ params, locals }) => {
  const id = await tripId(params, locals.locale)
  const trip = (await db.select().from(trips).where(eq(trips.id, id)))[0]!

  // Where home was when I set off and when I got back, to name the ends of the way out and back
  const moves = await listHomes(db)
  const homeAt = (day: string | null) => {
    const home = day === null
      ? undefined
      : homeIn(moves, day)
    return home
      ? { name: home.name, country: home.country }
      : null
  }

  return {
    trip,
    stops: await db.select().from(stops).where(eq(stops.tripId, id)).orderBy(asc(stops.position)),
    entries: await db.select({
      id: journalEntries.id,
      date: journalEntries.date,
      title: journalEntries.title,
      stopId: journalEntries.stopId,
    })
      .from(journalEntries)
      .where(eq(journalEntries.tripId, id))
      .orderBy(asc(journalEntries.date), asc(journalEntries.id)),
    photos: await photosForTrip(db, id, locals.user),
    dayTrips: await dayTripsForTrip(db, id),
    legs: await legsOf(db, [id]),
    home: {
      from: homeAt(trip.startDate),
      to: homeAt(trip.endDate),
    },
  }
}

export const actions: Actions = {
  // A save replaces every field, so what the trip page edits goes back as it is
  saveTrip: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const trip = (await db.select().from(trips).where(eq(trips.id, id)))[0]!
    const values = fields(await request.formData(), SETTINGS)
    const saved = await attempt(locals.locale, 'trip', values, () => updateTripCommand(db, id, {
      ...values,
      title: trip.title,
      summary: trip.summary,
      startDate: trip.startDate,
      endDate: trip.endDate,
      mode: trip.mode,
    }))
    if (!saved.ok)
      return saved.failure
    return { scope: 'trip', saved: true }
  },
  deleteTrip: async ({ params, locals }) => {
    const id = await tripId(params, locals.locale)
    await deleteTripPhotos(db, storage, id)
    await deleteTrip(db, id)
    redirect(303, resolve('/admin/trips'))
  },
  addLeg: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const values = fields(await request.formData(), LEG_FIELDS)
    // Each stretch has its own form for adding to it
    const scope = `newLeg-${values.segment}-${values.stopId}`
    // Routed like a leg from the API, so it follows the roads or rails its mode takes instead of a straight line
    const added = await attempt(locals.locale, scope, values, async () => routeLeg(db, await addLeg(db, id, values)))
    return added.ok
      ? { scope, saved: true }
      : added.failure
  },
  updateLeg: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const form = await request.formData()
    const scope = `leg-${form.get('id')}`
    if (!await legInTrip(db, Number(form.get('id')), id))
      return notFound(locals.locale, scope, 'errors.legNotFound')

    const values = fields(form, LEG_FIELDS)
    const updated = await attempt(locals.locale, scope, values, async () => {
      const leg = await updateLeg(db, Number(form.get('id')), values)
      return leg && await routeLeg(db, leg)
    })
    if (!updated.ok)
      return updated.failure
    return updated.result
      ? { scope, saved: true }
      : notFound(locals.locale, scope, 'errors.legNotFound')
  },
  moveLeg: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const form = await request.formData()
    if (!await legInTrip(db, Number(form.get('id')), id))
      return notFound(locals.locale, `leg-${form.get('id')}`, 'errors.legNotFound')

    const direction = form.get('direction')
    if (direction === 'up' || direction === 'down')
      await moveLeg(db, Number(form.get('id')), direction)
  },
  deleteLeg: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const form = await request.formData()
    if (!await legInTrip(db, Number(form.get('id')), id) || !await deleteLeg(db, Number(form.get('id'))))
      return notFound(locals.locale, `leg-${form.get('id')}`, 'errors.legNotFound')
  },
  addPhotos: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const t = createT(locals.locale)
    const form = await request.formData()
    const stopId = String(form.get('stopId') ?? '')
    const visibility = String(form.get('visibility') ?? '')
    const files = form.getAll('photos').filter((file): file is File => file instanceof File && file.size > 0)
    if (!files.length) {
      return fail(400, {
        scope: 'newPhotos',
        error: t('errors.photosRequired'),
      })
    }

    const { added, failures } = await addPhotosCommand(db, storage, id, files, { stopId, visibility })
    const result = {
      scope: 'newPhotos',
      added,
      failures: failures.map(({ name, key }) => ({
        name,
        error: t(key),
      })),
    }
    return added
      ? result
      : fail(400, result)
  },
  updatePhoto: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const form = await request.formData()
    const scope = `photo-${form.get('id')}`
    if (!await photoInTrip(db, Number(form.get('id')), id))
      return notFound(locals.locale, scope, 'errors.photoNotFound')

    const values = fields(form, PHOTO_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updatePhoto(db, Number(form.get('id')), values))
    if (!updated.ok)
      return updated.failure
    return updated.result
      ? { scope, saved: true }
      : notFound(locals.locale, scope, 'errors.photoNotFound')
  },
  movePhoto: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const form = await request.formData()
    if (!await photoInTrip(db, Number(form.get('id')), id))
      return notFound(locals.locale, `photo-${form.get('id')}`, 'errors.photoNotFound')

    const direction = form.get('direction')
    if (direction === 'up' || direction === 'down')
      await movePhoto(db, Number(form.get('id')), direction)
  },
  deletePhoto: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const form = await request.formData()
    if (!await photoInTrip(db, Number(form.get('id')), id) || !await deletePhoto(db, storage, Number(form.get('id'))))
      return notFound(locals.locale, `photo-${form.get('id')}`, 'errors.photoNotFound')
  },
  addDayTrip: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const form = await request.formData()
    const stopId = Number(form.get('stopId'))
    const scope = `newDayTrip-${form.get('stopId')}`
    if (!await stopInTrip(db, stopId, id))
      return notFound(locals.locale, scope, 'errors.stopNotFound')
    const values = fields(form, DAY_TRIP_FIELDS)
    const added = await attempt(locals.locale, scope, values, () => addDayTripCommand(db, stopId, values))
    return added.ok
      ? { scope, saved: true }
      : added.failure
  },
  updateDayTrip: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const form = await request.formData()
    const dayTripId = Number(form.get('id'))
    const scope = `daytrip-${form.get('id')}`
    if (!await dayTripInTrip(db, dayTripId, id))
      return notFound(locals.locale, scope, 'errors.dayTripNotFound')
    const values = fields(form, DAY_TRIP_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updateDayTripCommand(db, dayTripId, values))
    return updated.ok
      ? { scope, saved: true }
      : updated.failure
  },
  moveDayTrip: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const form = await request.formData()
    const dayTripId = Number(form.get('id'))
    if (!await dayTripInTrip(db, dayTripId, id))
      return notFound(locals.locale, `daytrip-${form.get('id')}`, 'errors.dayTripNotFound')
    const direction = form.get('direction')
    if (direction === 'up' || direction === 'down')
      await moveDayTrip(db, dayTripId, direction)
  },
  deleteDayTrip: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const form = await request.formData()
    const dayTripId = Number(form.get('id'))
    if (!await dayTripInTrip(db, dayTripId, id))
      return notFound(locals.locale, `daytrip-${form.get('id')}`, 'errors.dayTripNotFound')
    await deleteDayTrip(db, dayTripId)
  },
  addPin: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const form = await request.formData()
    const dayTripId = Number(form.get('dayTripId'))
    const scope = `newPin-${form.get('dayTripId')}`
    const base = await dayTripBase(db, dayTripId)
    if (base?.tripId !== id)
      return notFound(locals.locale, scope, 'errors.dayTripNotFound')
    const values = fields(form, PIN_FIELDS)
    const added = await attempt(locals.locale, scope, values, () => addDayTripPinCommand(db, dayTripId, values))
    return added.ok
      ? { scope, saved: true }
      : added.failure
  },
  updatePin: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const form = await request.formData()
    const pinId = Number(form.get('id'))
    const scope = `pin-${form.get('id')}`
    if (!await pinInTrip(db, pinId, id))
      return notFound(locals.locale, scope, 'errors.pinNotFound')
    const values = fields(form, PIN_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updateDayTripPinCommand(db, pinId, values))
    return updated.ok
      ? { scope, saved: true }
      : updated.failure
  },
  movePin: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const form = await request.formData()
    const pinId = Number(form.get('id'))
    if (!await pinInTrip(db, pinId, id))
      return notFound(locals.locale, `pin-${form.get('id')}`, 'errors.pinNotFound')
    const direction = form.get('direction')
    if (direction === 'up' || direction === 'down')
      await moveDayTripPinCommand(db, pinId, direction)
  },
  deletePin: async ({ request, params, locals }) => {
    const id = await tripId(params, locals.locale)
    const form = await request.formData()
    const pinId = Number(form.get('id'))
    if (!await pinInTrip(db, pinId, id))
      return notFound(locals.locale, `pin-${form.get('id')}`, 'errors.pinNotFound')
    await deleteDayTripPinCommand(db, pinId)
  },
}
