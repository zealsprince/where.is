import type { Locale } from '#lib/i18n/index.ts'
import type { Trip, User } from '#lib/server/db/schema.ts'
import type { LngLat } from '#lib/server/legs.ts'
import type { Actions, PageServerLoad } from './$types'
import { resolve } from '$app/paths'
import { error, fail, redirect } from '@sveltejs/kit'
import { and, asc, eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { currentStop, today, tripPhase } from '#lib/itinerary.ts'
import { LEG_FIELDS, PHOTO_FIELDS, STOP_FIELDS } from '#lib/server/api.ts'
import { addJournalEntryCommand, addLegCommand, addStopCommand, dragLegCommand, setStationsCommand, updateLegCommand, updateStopCommand, updateTripCommand } from '#lib/server/commands.ts'
import { dayTripsForTrip, stopInTrip } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { journalEntries, photos, stops, trips } from '#lib/server/db/schema.ts'
import { attempt, fields } from '#lib/server/form.ts'
import { listHomes, placedHome } from '#lib/server/homes.ts'
import { deleteLeg, drawableLeg, legInTrip, legsOf, moveLeg } from '#lib/server/legs.ts'
import { renderMarkdown } from '#lib/server/markdown.ts'
import { assignEntryPhotos, photoInTrip, photosForTrip, updatePhoto } from '#lib/server/photos.ts'
import { visiblePings } from '#lib/server/pings.ts'
import { follow, followsEverything, isFollowing, unfollow } from '#lib/server/subscriptions.ts'
import { deleteJournalEntry, deleteStop, moveStop, updateJournalEntry } from '#lib/server/trips.ts'
import { tripVisibleTo } from '#lib/server/visibility.ts'

// The map sends a leg's route as JSON. Only the shape is checked here, the leg checks every coordinate
function dragged(value: FormDataEntryValue | null): { from: LngLat, to: LngLat, via: unknown } | null {
  try {
    const { from, to, via } = JSON.parse(String(value))
    return Array.isArray(from) && from.length === 2 && Array.isArray(to) && to.length === 2
      ? { from: from as LngLat, to: to as LngLat, via }
      : null
  }
  catch {
    return null
  }
}

function visibleTrip(slug: string, user: User | null, locale: Locale) {
  const trip = db.select().from(trips).where(and(eq(trips.slug, slug), tripVisibleTo(user))).get()
  if (!trip)
    error(404, createT(locale)('errors.tripNotFound'))
  return trip
}

function followFor(user: User | null, tripId: number) {
  if (!user)
    return 'anonymous'
  if (user.role === 'owner')
    return 'owner'
  if (followsEverything(db, user.id))
    return 'everything'
  return isFollowing(db, user.id, tripId)
    ? 'following'
    : 'none'
}

export const load: PageServerLoad = ({ params, locals }) => {
  const trip = visibleTrip(params.slug, locals.user, locals.locale)

  const entries = db.select({
    id: journalEntries.id,
    date: journalEntries.date,
    title: journalEntries.title,
    body: journalEntries.body,
    stopId: journalEntries.stopId,
  })
    .from(journalEntries)
    .where(eq(journalEntries.tripId, trip.id))
    .orderBy(asc(journalEntries.date), asc(journalEntries.id))
    .all()

  const owner = locals.user?.role === 'owner'
  const legs = legsOf(db, [trip.id])
  const itinerary = db.select().from(stops).where(eq(stops.tripId, trip.id)).orderBy(asc(stops.position)).all()
  const now = new Date()
  const day = today(now)
  const phase = tripPhase(trip, day, itinerary)

  return {
    trip,
    phase,
    stops: itinerary,
    // Only while the trip is underway, a stop with no departure would otherwise hold me there for good
    hereId: phase === 'now'
      ? currentStop(itinerary, day)?.id ?? null
      : null,
    dayTrips: dayTripsForTrip(db, trip.id),
    // The Markdown itself only goes to me, for editing in place
    entries: entries.map(({ body, ...entry }) => ({
      ...entry,
      html: renderMarkdown(body),
      body: owner
        ? body
        : null,
    })),
    owner,
    photos: photosForTrip(db, trip.id, locals.user),
    checkIns: visiblePings(db, locals.user, { tripId: trip.id }),
    now: now.toISOString(),
    follow: followFor(locals.user, trip.id),
    legs: legs
      .filter(leg => locals.user || leg.segment === 'arrive')
      .map(drawableLeg),
    // Every leg in full, names and labels and all, only for me to edit
    legRows: owner
      ? legs
      : [],
    // Where it left from and came back to, for the dashed legs. Home only ever goes to signed-in readers
    home: locals.user
      ? tripHome(trip, day)
      : null,
  }
}

function tripHome(trip: { id: number, startDate: string, endDate: string | null, mode: Trip['mode'] }, day: string) {
  const moves = listHomes(db)
  return {
    tripId: trip.id,
    from: placedHome(moves, trip.startDate),
    to: trip.endDate && trip.endDate < day
      ? placedHome(moves, trip.endDate)
      : null,
    mode: trip.mode ?? undefined,
  }
}

function guest(locals: App.Locals) {
  if (!locals.user)
    redirect(303, resolve('/login'))
  return locals.user
}

// Editing on the page is mine alone. Anyone else gets a 403, whatever they post
function ownedTrip(params: { slug: string }, locals: App.Locals) {
  if (locals.user?.role !== 'owner')
    error(403, createT(locals.locale)('errors.forbidden'))
  return visibleTrip(params.slug, locals.user, locals.locale)
}

function ownEntry(tripId: number, id: number) {
  return db.select().from(journalEntries).where(and(eq(journalEntries.id, id), eq(journalEntries.tripId, tripId))).get()
}

const TRIP_EDITS = [
  'title',
  'summary',
  'startDate',
  'endDate',
  'mode',
] as const
const ENTRY_EDITS = ['date', 'title', 'stopId', 'body'] as const

// Only a form that showed the photo picker says which photos go with the entry, so one without it can't clear them
function pickedPhotos(form: FormData) {
  return form.has('photos')
    ? form.getAll('photoIds').map(Number).filter(Number.isInteger)
    : null
}

export const actions: Actions = {
  // A save replaces every field, so what the page doesn't edit goes back as it is
  saveTrip: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const values = fields(await request.formData(), TRIP_EDITS)
    const saved = await attempt(locals.locale, 'trip', values, () => updateTripCommand(db, trip.id, {
      ...values,
      visibility: trip.visibility,
      ink: trip.ink,
      stamp: trip.stamp,
    }))
    if (!saved.ok)
      return saved.failure
    return { scope: 'trip', saved: true }
  },
  addEntry: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const form = await request.formData()
    const values = fields(form, ENTRY_EDITS)
    const added = await attempt(locals.locale, 'newEntry', values, () => addJournalEntryCommand(db, trip.id, values))
    if (!added.ok)
      return added.failure

    const picked = pickedPhotos(form)
    if (picked)
      assignEntryPhotos(db, trip.id, added.result.id, picked)
    return { scope: 'newEntry', saved: true }
  },
  updateEntry: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const form = await request.formData()
    const entry = ownEntry(trip.id, Number(form.get('id')))
    const scope = `entry-${form.get('id')}`
    if (!entry) {
      return fail(404, {
        scope,
        error: createT(locals.locale)('errors.entryNotFound'),
      })
    }

    const values = fields(form, ENTRY_EDITS)
    const updated = await attempt(locals.locale, scope, values, () => updateJournalEntry(db, entry.id, values))
    if (!updated.ok)
      return updated.failure

    const picked = pickedPhotos(form)
    if (picked)
      assignEntryPhotos(db, trip.id, entry.id, picked)
    return { scope, saved: true }
  },
  deleteEntry: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const form = await request.formData()
    const entry = ownEntry(trip.id, Number(form.get('id')))
    if (entry)
      deleteJournalEntry(db, entry.id)
  },
  addStop: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const values = fields(await request.formData(), STOP_FIELDS)
    const added = await attempt(locals.locale, 'newStop', values, () => addStopCommand(db, trip.id, values))
    if (!added.ok)
      return added.failure
    return { scope: 'newStop', saved: true, geocodeFailed: added.result.geocodeFailed }
  },
  updateStop: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    const scope = `stop-${form.get('id')}`
    if (!stopInTrip(db, id, trip.id)) {
      return fail(404, {
        scope,
        error: createT(locals.locale)('errors.stopNotFound'),
      })
    }

    const values = fields(form, STOP_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updateStopCommand(db, id, values))
    if (!updated.ok)
      return updated.failure
    return { scope, saved: true, geocodeFailed: updated.result.geocodeFailed }
  },
  moveStop: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    const direction = form.get('direction')
    if (stopInTrip(db, id, trip.id) && (direction === 'up' || direction === 'down'))
      moveStop(db, id, direction)
  },
  deleteStop: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    if (stopInTrip(db, id, trip.id))
      deleteStop(db, id)
  },
  addLeg: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const form = await request.formData()
    const scope = `newLeg-${form.get('stretch')}`
    const values = fields(form, LEG_FIELDS)
    const added = await attempt(locals.locale, scope, values, () => addLegCommand(db, trip.id, values))
    if (!added.ok)
      return added.failure
    return { scope, saved: true }
  },
  updateLeg: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    const scope = `leg-${form.get('id')}`
    if (!legInTrip(db, id, trip.id)) {
      return fail(404, {
        scope,
        error: createT(locals.locale)('errors.legNotFound'),
      })
    }

    const values = fields(form, LEG_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updateLegCommand(db, id, values))
    if (!updated.ok)
      return updated.failure
    return { scope, saved: true }
  },
  // The ends and bends of a leg as I left them on the map, routed again along the roads
  dragLeg: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    const scope = `drag-${form.get('id')}`
    const t = createT(locals.locale)
    if (!legInTrip(db, id, trip.id)) {
      return fail(404, {
        scope,
        error: t('errors.legNotFound'),
      })
    }

    const drag = dragged(form.get('route'))
    if (!drag) {
      return fail(400, {
        scope,
        error: t('errors.invalidCoordinates'),
      })
    }

    const moved = await attempt(locals.locale, scope, {}, () => dragLegCommand(db, id, drag))
    if (!moved.ok)
      return moved.failure
    return { scope, saved: true }
  },
  moveLeg: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    const direction = form.get('direction')
    if (legInTrip(db, id, trip.id) && (direction === 'up' || direction === 'down'))
      moveLeg(db, id, direction)
  },
  deleteLeg: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    if (legInTrip(db, id, trip.id))
      deleteLeg(db, id)
  },
  setStations: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const form = await request.formData()
    const stopId = Number(form.get('stopId'))
    const scope = `stations-${form.get('stopId')}`
    const values = fields(form, ['stations', 'mode'] as const)
    const saved = await attempt(locals.locale, scope, values, () => setStationsCommand(db, trip.id, stopId, values))
    if (!saved.ok)
      return saved.failure
    return { scope, saved: true }
  },
  // Only who can see the photo changes. updatePhoto sets every field, so the caption, stop and entry go back as they were
  photoVisibility: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    const scope = `photo-${form.get('id')}`
    const photo = db.select().from(photos).where(and(eq(photos.id, id), eq(photos.tripId, trip.id))).get()
    if (!photo) {
      return fail(404, {
        scope,
        error: createT(locals.locale)('errors.photoNotFound'),
      })
    }

    const values = fields(form, ['visibility'] as const)
    const updated = await attempt(locals.locale, scope, values, () => updatePhoto(db, photo.id, {
      caption: photo.caption,
      stopId: photo.stopId,
      entryId: photo.entryId,
      visibility: values.visibility,
    }))
    if (!updated.ok)
      return updated.failure
    return { scope, saved: true }
  },
  // Everything written on the back of a print in the viewer at once: caption, stop, entry and who sees it
  updatePhoto: async ({ request, params, locals }) => {
    const trip = ownedTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    const scope = `photo-${form.get('id')}`
    if (!photoInTrip(db, id, trip.id)) {
      return fail(404, {
        scope,
        error: createT(locals.locale)('errors.photoNotFound'),
      })
    }

    const values = fields(form, PHOTO_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updatePhoto(db, id, values))
    if (!updated.ok)
      return updated.failure
    return { scope, saved: true }
  },
  follow: ({ params, locals }) => {
    const user = guest(locals)
    const trip = visibleTrip(params.slug, user, locals.locale)
    if (user.role !== 'owner')
      follow(db, user.id, trip.id)
  },
  unfollow: ({ params, locals }) => {
    const user = guest(locals)
    const trip = visibleTrip(params.slug, user, locals.locale)
    unfollow(db, user.id, trip.id)
  },
}
