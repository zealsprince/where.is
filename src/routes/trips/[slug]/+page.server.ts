import type { Locale } from '#lib/i18n/index.ts'
import type { Trip, User } from '#lib/server/db/schema.ts'
import type { Actions, PageServerLoad } from './$types'
import { error, fail } from '@sveltejs/kit'
import { and, asc, eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { currentStop, today, tripPhase } from '#lib/itinerary.ts'
import { PHOTO_FIELDS, STOP_FIELDS } from '#lib/server/api.ts'
import { signedIn } from '#lib/server/auth/guard.ts'
import { addJournalEntryCommand, addPhotosCommand, addStopCommand, setStretchCommand, updateStopCommand, updateTripCommand } from '#lib/server/commands.ts'
import { dayTripsForTrip, stopInTrip } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { journalEntries, photos, stops, trips } from '#lib/server/db/schema.ts'
import { attempt, fields } from '#lib/server/form.ts'
import { listHomes, namedHome, placedHome } from '#lib/server/homes.ts'
import { drawableLeg, legsOf } from '#lib/server/legs.ts'
import { renderMarkdown } from '#lib/server/markdown.ts'
import { assignEntryPhotos, deletePhoto, photoInTrip, photosForTrip, updatePhoto } from '#lib/server/photos.ts'
import { storage } from '#lib/server/storage/index.ts'
import { follow, followsEverything, isFollowing, unfollow } from '#lib/server/subscriptions.ts'
import { deleteJournalEntry, deleteStop, moveStop, updateJournalEntry } from '#lib/server/trips.ts'
import { tripVisibleTo } from '#lib/server/visibility.ts'
import { parseLadder } from '#lib/stations.ts'

async function visibleTrip(slug: string, user: User | null, locale: Locale) {
  const [trip] = await db.select().from(trips).where(and(eq(trips.slug, slug), tripVisibleTo(user)))
  if (!trip)
    error(404, createT(locale)('errors.tripNotFound'))
  return trip
}

async function followFor(user: User | null, tripId: number) {
  if (!user)
    return 'anonymous'
  if (user.role === 'owner')
    return 'owner'
  if (await followsEverything(db, user.id))
    return 'everything'
  return await isFollowing(db, user.id, tripId)
    ? 'following'
    : 'none'
}

export const load: PageServerLoad = async ({ params, locals }) => {
  const trip = await visibleTrip(params.slug, locals.user, locals.locale)

  const entries = await db.select({
    id: journalEntries.id,
    date: journalEntries.date,
    title: journalEntries.title,
    body: journalEntries.body,
    stopId: journalEntries.stopId,
  })
    .from(journalEntries)
    .where(eq(journalEntries.tripId, trip.id))
    .orderBy(asc(journalEntries.date), asc(journalEntries.id))

  const owner = locals.user?.role === 'owner'
  const legs = await legsOf(db, [trip.id])
  const itinerary = await db.select().from(stops).where(eq(stops.tripId, trip.id)).orderBy(asc(stops.position))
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
    dayTrips: await dayTripsForTrip(db, trip.id),
    // The Markdown itself only goes to me, for editing in place
    entries: entries.map(({ body, ...entry }) => ({
      ...entry,
      html: renderMarkdown(body),
      body: owner
        ? body
        : null,
    })),
    owner,
    photos: await photosForTrip(db, trip.id, locals.user),
    now: now.toISOString(),
    follow: await followFor(locals.user, trip.id),
    legs: legs
      .filter(leg => locals.user || leg.segment === 'arrive')
      .map(drawableLeg),
    // Every leg in full, names and labels and all, only for me to edit
    legRows: owner
      ? legs
      : [],
    // Where the way out starts and the way home ends when I haven't said otherwise
    homeEnds: owner
      ? await homeEnds(trip)
      : null,
    // Where it left from and came back to, for the dashed legs. Home only ever goes to signed-in readers
    home: locals.user
      ? await tripHome(trip, day)
      : null,
  }
}

async function homeEnds(trip: { startDate: string, endDate: string | null }) {
  const moves = await listHomes(db)
  return {
    from: namedHome(moves, trip.startDate),
    to: namedHome(moves, trip.endDate ?? trip.startDate),
  }
}

async function tripHome(trip: { id: number, startDate: string, endDate: string | null, mode: Trip['mode'] }, day: string) {
  const moves = await listHomes(db)
  return {
    tripId: trip.id,
    from: placedHome(moves, trip.startDate),
    to: trip.endDate && trip.endDate < day
      ? placedHome(moves, trip.endDate)
      : null,
    mode: trip.mode ?? undefined,
  }
}

// Editing on the page is mine alone. Anyone else gets a 403, whatever they post
async function ownedTrip(params: { slug: string }, locals: App.Locals) {
  if (locals.user?.role !== 'owner')
    error(403, createT(locals.locale)('errors.forbidden'))
  return visibleTrip(params.slug, locals.user, locals.locale)
}

async function ownEntry(tripId: number, id: number) {
  return (await db.select().from(journalEntries).where(and(eq(journalEntries.id, id), eq(journalEntries.tripId, tripId))))[0]
}

const TRIP_EDITS = [
  'title',
  'summary',
  'startDate',
  'endDate',
  'mode',
  'visibility',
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
    const trip = await ownedTrip(params, locals)
    const values = fields(await request.formData(), TRIP_EDITS)
    const saved = await attempt(locals.locale, 'trip', values, () => updateTripCommand(db, trip.id, {
      ...values,
      ink: trip.ink,
      stamp: trip.stamp,
    }))
    if (!saved.ok)
      return saved.failure
    return { scope: 'trip', saved: true }
  },
  addEntry: async ({ request, params, locals }) => {
    const trip = await ownedTrip(params, locals)
    const form = await request.formData()
    const values = fields(form, ENTRY_EDITS)
    const added = await attempt(locals.locale, 'newEntry', values, () => addJournalEntryCommand(db, trip.id, values))
    if (!added.ok)
      return added.failure

    const picked = pickedPhotos(form)
    if (picked)
      await assignEntryPhotos(db, trip.id, added.result.id, picked)
    return { scope: 'newEntry', saved: true }
  },
  updateEntry: async ({ request, params, locals }) => {
    const trip = await ownedTrip(params, locals)
    const form = await request.formData()
    const entry = await ownEntry(trip.id, Number(form.get('id')))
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
      await assignEntryPhotos(db, trip.id, entry.id, picked)
    return { scope, saved: true }
  },
  deleteEntry: async ({ request, params, locals }) => {
    const trip = await ownedTrip(params, locals)
    const form = await request.formData()
    const entry = await ownEntry(trip.id, Number(form.get('id')))
    if (entry)
      await deleteJournalEntry(db, entry.id)
  },
  addStop: async ({ request, params, locals }) => {
    const trip = await ownedTrip(params, locals)
    const values = fields(await request.formData(), STOP_FIELDS)
    const added = await attempt(locals.locale, 'newStop', values, () => addStopCommand(db, trip.id, values))
    if (!added.ok)
      return added.failure
    return { scope: 'newStop', saved: true, geocodeFailed: added.result.geocodeFailed }
  },
  updateStop: async ({ request, params, locals }) => {
    const trip = await ownedTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    const scope = `stop-${form.get('id')}`
    if (!await stopInTrip(db, id, trip.id)) {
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
    const trip = await ownedTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    const direction = form.get('direction')
    if (await stopInTrip(db, id, trip.id) && (direction === 'up' || direction === 'down'))
      await moveStop(db, id, direction)
  },
  deleteStop: async ({ request, params, locals }) => {
    const trip = await ownedTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    if (await stopInTrip(db, id, trip.id))
      await deleteStop(db, id)
  },
  // A stretch of travel as the route ladder left it, the places in order and a leg between each pair
  setStretch: async ({ request, params, locals }) => {
    const trip = await ownedTrip(params, locals)
    const form = await request.formData()
    const scope = `stretch-${form.get('stretch')}`
    const ladder = parseLadder(form.get('ladder'))
    if (!ladder) {
      return fail(400, {
        scope,
        error: createT(locals.locale)('errors.invalidStretch'),
      })
    }

    const input = {
      ...fields(form, ['segment', 'stopId'] as const),
      ...ladder,
    }
    const saved = await attempt(locals.locale, scope, {}, () => setStretchCommand(db, trip.id, input))
    if (!saved.ok)
      return saved.failure
    return { scope, saved: true }
  },
  // Only who can see the photo changes. updatePhoto sets every field, so the caption, stop and entry go back as they were
  photoVisibility: async ({ request, params, locals }) => {
    const trip = await ownedTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    const scope = `photo-${form.get('id')}`
    const [photo] = await db.select().from(photos).where(and(eq(photos.id, id), eq(photos.tripId, trip.id)))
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
    const trip = await ownedTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    const scope = `photo-${form.get('id')}`
    if (!await photoInTrip(db, id, trip.id)) {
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
  // Photos dropped straight onto the page, onto a stop and an entry when the form says which
  addPhotos: async ({ request, params, locals }) => {
    const trip = await ownedTrip(params, locals)
    const t = createT(locals.locale)
    const form = await request.formData()
    const files = form.getAll('photos').filter((file): file is File => file instanceof File && file.size > 0)
    if (!files.length) {
      return fail(400, {
        scope: 'newPhotos',
        error: t('errors.photosRequired'),
      })
    }

    const { added, failures } = await addPhotosCommand(db, storage, trip.id, files, {
      stopId: String(form.get('stopId') ?? ''),
      entryId: String(form.get('entryId') ?? ''),
      visibility: String(form.get('visibility') ?? ''),
    })
    return {
      scope: 'newPhotos',
      added,
      failures: failures.map(({ name, key }) => ({
        name,
        error: t(key),
      })),
    }
  },
  deletePhoto: async ({ request, params, locals }) => {
    const trip = await ownedTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    if (!await photoInTrip(db, id, trip.id) || !await deletePhoto(db, storage, id)) {
      return fail(404, {
        scope: `photo-${form.get('id')}`,
        error: createT(locals.locale)('errors.photoNotFound'),
      })
    }
    return { scope: `photo-${form.get('id')}`, deleted: true }
  },
  follow: async ({ params, locals }) => {
    const user = signedIn(locals)
    const trip = await visibleTrip(params.slug, user, locals.locale)
    if (user.role !== 'owner')
      await follow(db, user.id, trip.id)
  },
  unfollow: async ({ params, locals }) => {
    const user = signedIn(locals)
    const trip = await visibleTrip(params.slug, user, locals.locale)
    await unfollow(db, user.id, trip.id)
  },
}
