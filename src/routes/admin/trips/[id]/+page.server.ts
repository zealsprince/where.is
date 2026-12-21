import type { Actions, PageServerLoad } from './$types'
import { resolve } from '$app/paths'
import { error, fail, redirect } from '@sveltejs/kit'
import { and, asc, eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { DAY_TRIP_FIELDS, LEG_FIELDS, PHOTO_DETAIL_FIELDS, PHOTO_FIELDS, PIN_FIELDS } from '#lib/server/api.ts'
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
import { attempt, fields, notFound, placement } from '#lib/server/form.ts'
import { homeIn, listHomes } from '#lib/server/homes.ts'
import { addLeg, deleteLeg, legInTrip, legsOf, moveLeg, updateLeg } from '#lib/server/legs.ts'
import { listMembers, removeMember, setMember, taggable } from '#lib/server/members.ts'
import { deletePhoto, deleteTripPhotos, movePhoto, photoInTrip, photosForTrip, placePhotos, updatePhoto } from '#lib/server/photos.ts'
import { canDeleteTrip, canSeeHomesOf, canUseAdmin, legsShownTo, tripsEditableBy } from '#lib/server/policy.ts'
import { spaceParamFor } from '#lib/server/spaces.ts'
import { storage } from '#lib/server/storage/index.ts'
import { deleteTrip } from '#lib/server/trips.ts'

// The title, dates and the way I travelled are edited on the trip page, so only these stay here
const SETTINGS = ['slug', 'visibility', 'ink', 'stamp'] as const

// This one admin page is also for a trip's co-owners, who may have no admin of their own: the hook lets the route
// through and the trip decides. Anyone who doesn't run this trip gets the same 404 as for one that isn't there, so
// nothing past this reaches anyone else
function runner(locals: App.Locals) {
  if (!locals.user)
    error(404, createT(locals.locale)('errors.notFound'))
  return locals.user
}

async function tripId(params: { id: string }, locals: App.Locals) {
  const id = Number(params.id)
  const trip = Number.isInteger(id)
    ? (await db.select({ id: trips.id }).from(trips).where(and(eq(trips.id, id), tripsEditableBy(runner(locals)))))[0]
    : undefined
  if (!trip)
    error(404, createT(locals.locale)('errors.tripNotFound'))
  return trip.id
}

export const load: PageServerLoad = async ({ params, locals }) => {
  const id = await tripId(params, locals)
  const trip = (await db.select().from(trips).where(eq(trips.id, id)))[0]!

  // Where home was when I set off and when I got back, to name the ends of the way out and back. A co-owner my setting
  // keeps my home from gets neither it nor the legs that touch it
  const seesHome = await canSeeHomesOf(db, runner(locals), trip.ownerId)
  const moves = seesHome
    ? await listHomes(db, trip.ownerId)
    : []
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
    // The trip lives in its owner's space, whoever is running it from here
    space: await spaceParamFor(db, trip.ownerId),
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
    legs: await legsShownTo(db, runner(locals), [trip], await legsOf(db, [id])),
    members: await listMembers(db, runner(locals), id),
    // My guests not on the trip yet, the only people anyone can put on it
    taggable: await taggable(db, runner(locals), id),
    home: {
      from: homeAt(trip.startDate),
      to: homeAt(trip.endDate),
    },
  }
}

export const actions: Actions = {
  // A save replaces every field, so what the trip page edits goes back as it is
  saveTrip: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const trip = (await db.select().from(trips).where(eq(trips.id, id)))[0]!
    const values = fields(await request.formData(), SETTINGS)
    const saved = await attempt(locals.locale, 'trip', values, () => updateTripCommand(db, runner(locals), id, {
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
    const id = await tripId(params, locals)
    const [trip] = await db.select({ id: trips.id, ownerId: trips.ownerId }).from(trips).where(eq(trips.id, id))
    if (!await canDeleteTrip(db, runner(locals), trip))
      error(404, createT(locals.locale)('errors.tripNotFound'))

    const space = await spaceParamFor(db, trip.ownerId)
    await deleteTripPhotos(db, runner(locals), storage, id)
    await deleteTrip(db, runner(locals), id)

    // A co-owner without an admin of their own goes back to the space the trip was in
    redirect(303, canUseAdmin(runner(locals))
      ? resolve('/admin/trips')
      : resolve('/[[space=space]]', { space }))
  },
  addLeg: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const values = fields(await request.formData(), LEG_FIELDS)
    // Each stretch has its own form for adding to it
    const scope = `newLeg-${values.segment}-${values.stopId}`
    // Routed like a leg from the API, so it follows the roads or rails its mode takes instead of a straight line
    const added = await attempt(locals.locale, scope, values, async () => {
      const leg = await addLeg(db, runner(locals), id, values)
      return leg && await routeLeg(db, runner(locals), leg)
    })
    return added.ok
      ? { scope, saved: true }
      : added.failure
  },
  updateLeg: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    const scope = `leg-${form.get('id')}`
    if (!await legInTrip(db, runner(locals), Number(form.get('id')), id))
      return notFound(locals.locale, scope, 'errors.legNotFound')

    const values = fields(form, LEG_FIELDS)
    const updated = await attempt(locals.locale, scope, values, async () => {
      const leg = await updateLeg(db, runner(locals), Number(form.get('id')), values)
      return leg && await routeLeg(db, runner(locals), leg)
    })
    if (!updated.ok)
      return updated.failure
    return updated.result
      ? { scope, saved: true }
      : notFound(locals.locale, scope, 'errors.legNotFound')
  },
  moveLeg: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    if (!await legInTrip(db, runner(locals), Number(form.get('id')), id))
      return notFound(locals.locale, `leg-${form.get('id')}`, 'errors.legNotFound')

    const direction = form.get('direction')
    if (direction === 'up' || direction === 'down')
      await moveLeg(db, runner(locals), Number(form.get('id')), direction)
  },
  deleteLeg: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    if (!await legInTrip(db, runner(locals), Number(form.get('id')), id) || !await deleteLeg(db, runner(locals), Number(form.get('id'))))
      return notFound(locals.locale, `leg-${form.get('id')}`, 'errors.legNotFound')
  },
  addPhotos: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const t = createT(locals.locale)
    const form = await request.formData()
    const stopId = String(form.get('stopId') ?? '')
    const visibility = String(form.get('visibility') ?? '')
    const metadata = String(form.get('metadata') ?? '')
    const files = form.getAll('photos').filter((file): file is File => file instanceof File && file.size > 0)
    if (!files.length) {
      return fail(400, {
        scope: 'newPhotos',
        error: t('errors.photosRequired'),
        metadata,
      })
    }

    const uploaded = await addPhotosCommand(db, runner(locals), storage, id, files, { stopId, visibility, metadata }, { before: placement(form).before })
    if (!uploaded)
      error(404, t('errors.tripNotFound'))

    const { added, failures } = uploaded
    const result = {
      scope: 'newPhotos',
      metadata,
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
    const id = await tripId(params, locals)
    const form = await request.formData()
    const scope = `photo-${form.get('id')}`
    if (!await photoInTrip(db, Number(form.get('id')), id))
      return notFound(locals.locale, scope, 'errors.photoNotFound')

    const values = fields(form, [
      ...PHOTO_FIELDS,
      ...PHOTO_DETAIL_FIELDS,
    ])
    const details = form.has('clear')
      ? values
      : undefined
    const updated = await attempt(locals.locale, scope, values, () => updatePhoto(db, runner(locals), Number(form.get('id')), values, details))
    if (!updated.ok)
      return updated.failure
    return updated.result
      ? { scope, saved: true }
      : notFound(locals.locale, scope, 'errors.photoNotFound')
  },
  movePhoto: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    if (!await photoInTrip(db, Number(form.get('id')), id))
      return notFound(locals.locale, `photo-${form.get('id')}`, 'errors.photoNotFound')

    const direction = form.get('direction')
    if (direction === 'up' || direction === 'down')
      await movePhoto(db, runner(locals), Number(form.get('id')), direction)
  },
  placePhotos: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    const ids = form.getAll('id').map(Number)
    const scope = `photo-${ids[0]}`
    const placed = await attempt(locals.locale, scope, {}, () => placePhotos(db, runner(locals), id, ids, placement(form)))
    if (!placed.ok)
      return placed.failure
    return placed.result
      ? { scope, placed: true }
      : notFound(locals.locale, scope, 'errors.photoNotFound')
  },
  deletePhoto: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    if (!await photoInTrip(db, Number(form.get('id')), id) || !await deletePhoto(db, runner(locals), storage, Number(form.get('id'))))
      return notFound(locals.locale, `photo-${form.get('id')}`, 'errors.photoNotFound')
  },
  addDayTrip: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    const stopId = Number(form.get('stopId'))
    const scope = `newDayTrip-${form.get('stopId')}`
    if (!await stopInTrip(db, stopId, id))
      return notFound(locals.locale, scope, 'errors.stopNotFound')
    const values = fields(form, DAY_TRIP_FIELDS)
    const added = await attempt(locals.locale, scope, values, () => addDayTripCommand(db, runner(locals), stopId, values))
    return added.ok
      ? { scope, saved: true }
      : added.failure
  },
  updateDayTrip: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    const dayTripId = Number(form.get('id'))
    const scope = `daytrip-${form.get('id')}`
    if (!await dayTripInTrip(db, dayTripId, id))
      return notFound(locals.locale, scope, 'errors.dayTripNotFound')
    const values = fields(form, DAY_TRIP_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updateDayTripCommand(db, runner(locals), dayTripId, values))
    return updated.ok
      ? { scope, saved: true }
      : updated.failure
  },
  moveDayTrip: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    const dayTripId = Number(form.get('id'))
    if (!await dayTripInTrip(db, dayTripId, id))
      return notFound(locals.locale, `daytrip-${form.get('id')}`, 'errors.dayTripNotFound')
    const direction = form.get('direction')
    if (direction === 'up' || direction === 'down')
      await moveDayTrip(db, runner(locals), dayTripId, direction)
  },
  deleteDayTrip: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    const dayTripId = Number(form.get('id'))
    if (!await dayTripInTrip(db, dayTripId, id))
      return notFound(locals.locale, `daytrip-${form.get('id')}`, 'errors.dayTripNotFound')
    await deleteDayTrip(db, runner(locals), dayTripId)
  },
  addPin: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    const dayTripId = Number(form.get('dayTripId'))
    const scope = `newPin-${form.get('dayTripId')}`
    const base = await dayTripBase(db, dayTripId, runner(locals))
    if (base?.tripId !== id)
      return notFound(locals.locale, scope, 'errors.dayTripNotFound')
    const values = fields(form, PIN_FIELDS)
    const added = await attempt(locals.locale, scope, values, () => addDayTripPinCommand(db, runner(locals), dayTripId, values))
    return added.ok
      ? { scope, saved: true }
      : added.failure
  },
  updatePin: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    const pinId = Number(form.get('id'))
    const scope = `pin-${form.get('id')}`
    if (!await pinInTrip(db, pinId, id))
      return notFound(locals.locale, scope, 'errors.pinNotFound')
    const values = fields(form, PIN_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updateDayTripPinCommand(db, runner(locals), pinId, values))
    return updated.ok
      ? { scope, saved: true }
      : updated.failure
  },
  movePin: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    const pinId = Number(form.get('id'))
    if (!await pinInTrip(db, pinId, id))
      return notFound(locals.locale, `pin-${form.get('id')}`, 'errors.pinNotFound')
    const direction = form.get('direction')
    if (direction === 'up' || direction === 'down')
      await moveDayTripPinCommand(db, runner(locals), pinId, direction)
  },
  deletePin: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    const pinId = Number(form.get('id'))
    if (!await pinInTrip(db, pinId, id))
      return notFound(locals.locale, `pin-${form.get('id')}`, 'errors.pinNotFound')
    await deleteDayTripPinCommand(db, runner(locals), pinId)
  },
  // Puts one of my guests on the trip, or changes what they are on it
  setMember: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    const userId = Number(form.get('userId'))
    const scope = form.has('change')
      ? `member-${form.get('userId')}`
      : 'newMember'
    if (!await setMember(db, runner(locals), id, userId, form.get('kind')))
      return notFound(locals.locale, scope, 'errors.guestNotFound')

    return { scope, saved: true }
  },
  removeMember: async ({ request, params, locals }) => {
    const id = await tripId(params, locals)
    const form = await request.formData()
    if (!await removeMember(db, runner(locals), id, Number(form.get('userId'))))
      return notFound(locals.locale, `member-${form.get('userId')}`, 'errors.memberNotFound')
  },
}
