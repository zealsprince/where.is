import type { Locale } from '#lib/i18n/index.ts'
import type { Actions, PageServerLoad } from './$types'
import { resolve } from '$app/paths'
import { error, fail, redirect } from '@sveltejs/kit'
import { asc, eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import {
  addDayTripPinCommand,
  addJournalEntryCommand,
  addPhotosCommand,
  addStopCommand,
  updateTripCommand,
} from '#lib/server/commands.ts'
import {
  addDayTrip,
  dayTripBase,
  dayTripInTrip,
  dayTripsForTrip,
  deleteDayTrip,
  deleteDayTripPin,
  moveDayTrip,
  moveDayTripPin,
  pinInTrip,
  stopInTrip,
  updateDayTrip,
  updateDayTripPin,
} from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { journalEntries, stops, trips } from '#lib/server/db/schema.ts'
import { attempt, fields } from '#lib/server/form.ts'
import { addLeg, deleteLeg, legsOf, moveLeg, updateLeg } from '#lib/server/legs.ts'
import { deletePhoto, deleteTripPhotos, movePhoto, photosForTrip, updatePhoto } from '#lib/server/photos.ts'
import { storage } from '#lib/server/storage/index.ts'
import {
  deleteJournalEntry,
  deleteStop,
  deleteTrip,
  moveStop,
  updateJournalEntry,
  updateStop,
} from '#lib/server/trips.ts'

const TRIP_FIELDS = [
  'title',
  'slug',
  'summary',
  'startDate',
  'endDate',
  'visibility',
  'ink',
  'stamp',
  'mode',
] as const
const STOP_FIELDS = [
  'name',
  'country',
  'lat',
  'lng',
  'arriveOn',
  'departOn',
  'arrivedBy',
  'base',
  'note',
] as const
const ENTRY_FIELDS = ['date', 'title', 'stopId', 'body'] as const
const LEG_FIELDS = [
  'segment',
  'stopId',
  'fromName',
  'fromLat',
  'fromLng',
  'toName',
  'toLat',
  'toLng',
  'mode',
  'date',
  'label',
] as const
const PHOTO_FIELDS = [
  'caption',
  'stopId',
  'entryId',
  'visibility',
] as const
const DAY_TRIP_FIELDS = ['title', 'date', 'note'] as const
const PIN_FIELDS = ['name', 'lat', 'lng', 'note'] as const

function tripId(params: { id: string }, locale: Locale) {
  const id = Number(params.id)
  const trip = Number.isInteger(id)
    ? db.select({ id: trips.id }).from(trips).where(eq(trips.id, id)).get()
    : undefined
  if (!trip)
    error(404, createT(locale)('errors.tripNotFound'))
  return trip.id
}

type NotFoundKey = 'errors.legNotFound' | 'errors.stopNotFound' | 'errors.entryNotFound' | 'errors.photoNotFound' | 'errors.dayTripNotFound' | 'errors.pinNotFound'

function notFound(locale: Locale, scope: string, key: NotFoundKey) {
  return fail(404, {
    scope,
    error: createT(locale)(key),
  })
}

export const load: PageServerLoad = ({ params, locals }) => {
  const id = tripId(params, locals.locale)
  return {
    trip: db.select().from(trips).where(eq(trips.id, id)).get()!,
    stops: db.select().from(stops).where(eq(stops.tripId, id)).orderBy(asc(stops.position)).all(),
    entries: db.select()
      .from(journalEntries)
      .where(eq(journalEntries.tripId, id))
      .orderBy(asc(journalEntries.date), asc(journalEntries.id))
      .all(),
    photos: photosForTrip(db, id, locals.user),
    dayTrips: dayTripsForTrip(db, id),
    legs: legsOf(db, [id]),
  }
}

export const actions: Actions = {
  saveTrip: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
    const values = fields(await request.formData(), TRIP_FIELDS)
    const saved = await attempt(locals.locale, 'trip', values, () => updateTripCommand(db, id, values))
    if (!saved.ok)
      return saved.failure
    return { scope: 'trip', saved: true }
  },
  deleteTrip: async ({ params, locals }) => {
    const id = tripId(params, locals.locale)
    await deleteTripPhotos(db, storage, id)
    deleteTrip(db, id)
    redirect(303, resolve('/admin/trips'))
  },
  addStop: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
    const values = fields(await request.formData(), STOP_FIELDS)
    const added = await attempt(locals.locale, 'newStop', values, () => addStopCommand(db, id, values))
    return added.ok
      ? { scope: 'newStop', saved: true, geocodeFailed: added.result.geocodeFailed }
      : added.failure
  },
  updateStop: async ({ request, params, locals }) => {
    tripId(params, locals.locale)
    const form = await request.formData()
    const scope = `stop-${form.get('id')}`
    const values = fields(form, STOP_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updateStop(db, Number(form.get('id')), values))
    if (!updated.ok)
      return updated.failure
    return updated.result
      ? { scope, saved: true }
      : notFound(locals.locale, scope, 'errors.stopNotFound')
  },
  moveStop: async ({ request, params, locals }) => {
    tripId(params, locals.locale)
    const form = await request.formData()
    const direction = form.get('direction')
    if (direction === 'up' || direction === 'down')
      moveStop(db, Number(form.get('id')), direction)
  },
  deleteStop: async ({ request, params, locals }) => {
    tripId(params, locals.locale)
    const form = await request.formData()
    if (!deleteStop(db, Number(form.get('id'))))
      return notFound(locals.locale, `stop-${form.get('id')}`, 'errors.stopNotFound')
  },
  addLeg: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
    const values = fields(await request.formData(), LEG_FIELDS)
    const added = await attempt(locals.locale, 'newLeg', values, () => addLeg(db, id, values))
    return added.ok
      ? { scope: 'newLeg', saved: true }
      : added.failure
  },
  updateLeg: async ({ request, params, locals }) => {
    tripId(params, locals.locale)
    const form = await request.formData()
    const scope = `leg-${form.get('id')}`
    const values = fields(form, LEG_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updateLeg(db, Number(form.get('id')), values))
    if (!updated.ok)
      return updated.failure
    return updated.result
      ? { scope, saved: true }
      : notFound(locals.locale, scope, 'errors.legNotFound')
  },
  moveLeg: async ({ request, params, locals }) => {
    tripId(params, locals.locale)
    const form = await request.formData()
    const direction = form.get('direction')
    if (direction === 'up' || direction === 'down')
      moveLeg(db, Number(form.get('id')), direction)
  },
  deleteLeg: async ({ request, params, locals }) => {
    tripId(params, locals.locale)
    const form = await request.formData()
    if (!deleteLeg(db, Number(form.get('id'))))
      return notFound(locals.locale, `leg-${form.get('id')}`, 'errors.legNotFound')
  },
  addEntry: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
    const values = fields(await request.formData(), ENTRY_FIELDS)
    const added = await attempt(locals.locale, 'newEntry', values, () => addJournalEntryCommand(db, id, values))
    if (!added.ok)
      return added.failure
    return { scope: 'newEntry', saved: true }
  },
  updateEntry: async ({ request, params, locals }) => {
    tripId(params, locals.locale)
    const form = await request.formData()
    const scope = `entry-${form.get('id')}`
    const values = fields(form, ENTRY_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updateJournalEntry(db, Number(form.get('id')), values))
    if (!updated.ok)
      return updated.failure
    return updated.result
      ? { scope, saved: true }
      : notFound(locals.locale, scope, 'errors.entryNotFound')
  },
  deleteEntry: async ({ request, params, locals }) => {
    tripId(params, locals.locale)
    const form = await request.formData()
    if (!deleteJournalEntry(db, Number(form.get('id'))))
      return notFound(locals.locale, `entry-${form.get('id')}`, 'errors.entryNotFound')
  },
  addPhotos: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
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
    tripId(params, locals.locale)
    const form = await request.formData()
    const scope = `photo-${form.get('id')}`
    const values = fields(form, PHOTO_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updatePhoto(db, Number(form.get('id')), values))
    if (!updated.ok)
      return updated.failure
    return updated.result
      ? { scope, saved: true }
      : notFound(locals.locale, scope, 'errors.photoNotFound')
  },
  movePhoto: async ({ request, params, locals }) => {
    tripId(params, locals.locale)
    const form = await request.formData()
    const direction = form.get('direction')
    if (direction === 'up' || direction === 'down')
      movePhoto(db, Number(form.get('id')), direction)
  },
  deletePhoto: async ({ request, params, locals }) => {
    tripId(params, locals.locale)
    const form = await request.formData()
    if (!await deletePhoto(db, storage, Number(form.get('id'))))
      return notFound(locals.locale, `photo-${form.get('id')}`, 'errors.photoNotFound')
  },
  addDayTrip: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
    const form = await request.formData()
    const stopId = Number(form.get('stopId'))
    const scope = `newDayTrip-${form.get('stopId')}`
    if (!stopInTrip(db, stopId, id))
      return notFound(locals.locale, scope, 'errors.stopNotFound')
    const values = fields(form, DAY_TRIP_FIELDS)
    const added = await attempt(locals.locale, scope, values, () => addDayTrip(db, stopId, values))
    return added.ok
      ? { scope, saved: true }
      : added.failure
  },
  updateDayTrip: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
    const form = await request.formData()
    const dayTripId = Number(form.get('id'))
    const scope = `daytrip-${form.get('id')}`
    if (!dayTripInTrip(db, dayTripId, id))
      return notFound(locals.locale, scope, 'errors.dayTripNotFound')
    const values = fields(form, DAY_TRIP_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updateDayTrip(db, dayTripId, values))
    return updated.ok
      ? { scope, saved: true }
      : updated.failure
  },
  moveDayTrip: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
    const form = await request.formData()
    const dayTripId = Number(form.get('id'))
    if (!dayTripInTrip(db, dayTripId, id))
      return notFound(locals.locale, `daytrip-${form.get('id')}`, 'errors.dayTripNotFound')
    const direction = form.get('direction')
    if (direction === 'up' || direction === 'down')
      moveDayTrip(db, dayTripId, direction)
  },
  deleteDayTrip: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
    const form = await request.formData()
    const dayTripId = Number(form.get('id'))
    if (!dayTripInTrip(db, dayTripId, id))
      return notFound(locals.locale, `daytrip-${form.get('id')}`, 'errors.dayTripNotFound')
    deleteDayTrip(db, dayTripId)
  },
  addPin: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
    const form = await request.formData()
    const dayTripId = Number(form.get('dayTripId'))
    const scope = `newPin-${form.get('dayTripId')}`
    const base = dayTripBase(db, dayTripId)
    if (base?.tripId !== id)
      return notFound(locals.locale, scope, 'errors.dayTripNotFound')
    const values = fields(form, PIN_FIELDS)
    const added = await attempt(locals.locale, scope, values, () => addDayTripPinCommand(db, dayTripId, values))
    return added.ok
      ? { scope, saved: true }
      : added.failure
  },
  updatePin: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
    const form = await request.formData()
    const pinId = Number(form.get('id'))
    const scope = `pin-${form.get('id')}`
    if (!pinInTrip(db, pinId, id))
      return notFound(locals.locale, scope, 'errors.pinNotFound')
    const values = fields(form, PIN_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updateDayTripPin(db, pinId, values))
    return updated.ok
      ? { scope, saved: true }
      : updated.failure
  },
  movePin: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
    const form = await request.formData()
    const pinId = Number(form.get('id'))
    if (!pinInTrip(db, pinId, id))
      return notFound(locals.locale, `pin-${form.get('id')}`, 'errors.pinNotFound')
    const direction = form.get('direction')
    if (direction === 'up' || direction === 'down')
      moveDayTripPin(db, pinId, direction)
  },
  deletePin: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
    const form = await request.formData()
    const pinId = Number(form.get('id'))
    if (!pinInTrip(db, pinId, id))
      return notFound(locals.locale, `pin-${form.get('id')}`, 'errors.pinNotFound')
    deleteDayTripPin(db, pinId)
  },
}
