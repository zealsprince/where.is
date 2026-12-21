import type { ActionFailure } from '@sveltejs/kit'
import type { Locale } from '#lib/i18n/index.ts'
import type { Trip } from '#lib/server/db/schema.ts'
import type { Viewer } from '#lib/server/policy.ts'
import type { Actions, PageServerLoad } from './$types'
import { resolve } from '$app/paths'
import { error, fail, redirect } from '@sveltejs/kit'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { currentStop, today, tripPhase } from '#lib/itinerary.ts'
import { PHOTO_DETAIL_FIELDS, PHOTO_FIELDS, STOP_FIELDS } from '#lib/server/api.ts'
import { signedIn } from '#lib/server/auth/guard.ts'
import { addJournalEntryCommand, addPhotosCommand, addStopCommand, setStretchCommand, updateStopCommand, updateTripCommand } from '#lib/server/commands.ts'
import { dayTripsForTrip, stopInTrip } from '#lib/server/daytrips.ts'
import { db } from '#lib/server/db/index.ts'
import { journalEntries, photos, stops, trips, users } from '#lib/server/db/schema.ts'
import { attempt, fields, placement } from '#lib/server/form.ts'
import { listHomes, namedHome, placedHome } from '#lib/server/homes.ts'
import { drawableLeg, legsOf } from '#lib/server/legs.ts'
import { renderMarkdown } from '#lib/server/markdown.ts'
import { namesOn } from '#lib/server/members.ts'
import { assignEntryPhotos, deletePhoto, photosForTrip, placePhotos, updatePhoto } from '#lib/server/photos.ts'
import { canContributeTo, canEditAdditions, canEditTrip, canSeeHomesOf, canSeeNames, legsShownTo, tripsReadableBy } from '#lib/server/policy.ts'
import { inSpace, movedSpaceParam, spaceOf, spaceShown } from '#lib/server/spaces.ts'
import { storage } from '#lib/server/storage/index.ts'
import { follow, followsEverything, isFollowing, unfollow } from '#lib/server/subscriptions.ts'
import { deleteJournalEntry, deleteStop, moveStop, updateJournalEntry } from '#lib/server/trips.ts'
import { parseLadder } from '#lib/stations.ts'

interface TripParams {
  space?: string
  slug: string
}

// A trip of this space that this reader may see. A slug is one owner's, so /trips/x is only ever my x and
// /@sam/trips/x only Sam's. One in another space reads the same as one that isn't there, with nothing to send a reader on
async function visibleTripIn(params: TripParams, user: Viewer, locale: Locale) {
  const space = await spaceOf(db, params.space)
  const [trip] = space
    ? await db.select()
        .from(trips)
        .where(and(eq(trips.slug, params.slug), inSpace(space, trips.ownerId), tripsReadableBy(user)))
        // Mine is every site owner's, and only one is ever made. Should a second share a slug, the first owner's wins
        .orderBy(asc(trips.ownerId))
        .limit(1)
    : []
  if (!space || !trip)
    error(404, createT(locale)('errors.tripNotFound'))
  return { trip, space }
}

async function visibleTrip(params: TripParams, user: Viewer, locale: Locale) {
  return (await visibleTripIn(params, user, locale)).trip
}

async function followFor(user: Viewer, trip: Trip) {
  if (!user)
    return 'anonymous'
  if (await canEditTrip(db, user, trip))
    return 'owner'
  if (await followsEverything(db, user.id, trip.ownerId))
    return 'everything'
  return await isFollowing(db, user.id, trip.id)
    ? 'following'
    : 'none'
}

export const load: PageServerLoad = async ({ params, locals, url }) => {
  // My trips moved with my space once the root became the landing. An old link to one is sent on, whoever follows it:
  // the trip page there asks the policy as this one would have. Temporary, since my handle can change again and a
  // browser holds on to a permanent one
  const moved = params.space
    ? undefined
    : await movedSpaceParam(db)
  if (moved)
    redirect(302, `${resolve('/[[space=space]]/trips/[slug]', { space: moved, slug: params.slug })}${url.search}`)

  const { trip, space } = await visibleTripIn(params, locals.user, locals.locale)

  const entries = await db.select({
    id: journalEntries.id,
    date: journalEntries.date,
    title: journalEntries.title,
    body: journalEntries.body,
    stopId: journalEntries.stopId,
    addedBy: journalEntries.addedBy,
  })
    .from(journalEntries)
    .where(eq(journalEntries.tripId, trip.id))
    .orderBy(asc(journalEntries.date), asc(journalEntries.id))

  // The trip's own settings are its owner's. Adding to it is for them and its editors, and changing an entry or photo
  // is for whoever the policy says of each one
  const owner = await canEditTrip(db, locals.user, trip)
  const contributes = await canContributeTo(db, locals.user, trip)
  const editable = await canEditAdditions(db, locals.user, trip)
  const shots = await photosForTrip(db, trip.id, locals.user)
  const by = await addedBy(locals.user, trip, [
    ...entries,
    ...shots,
  ])

  // The legs out from home and back say where home is. Whoever may not see it, an editor or co-owner included, gets the
  // way out and back without the legs that touch it, and no home to start or end them at
  const seesHome = await canSeeHomesOf(db, locals.user, trip.ownerId)
  const legs = await legsShownTo(db, locals.user, [trip], await legsOf(db, [trip.id]))
  const itinerary = await db.select().from(stops).where(eq(stops.tripId, trip.id)).orderBy(asc(stops.position))
  const now = new Date()
  const day = today(now)
  const phase = tripPhase(trip, day, itinerary)

  return {
    trip,
    space: spaceShown(space),
    phase,
    stops: itinerary,
    // Only while the trip is underway, a stop with no departure would otherwise hold me there for good
    hereId: phase === 'now'
      ? currentStop(itinerary, day)?.id ?? null
      : null,
    dayTrips: await dayTripsForTrip(db, trip.id),
    // The Markdown itself only goes to whoever may edit the entry in place
    entries: entries.map(({ body, addedBy, ...entry }) => ({
      ...entry,
      // Someone else's Markdown is shown to me signed in on my own page, so only mine goes out as raw HTML
      html: renderMarkdown(body, { trusted: addedBy === null || addedBy === trip.ownerId }),
      body: editable({ addedBy })
        ? body
        : null,
      editable: editable({ addedBy }),
      by: by(addedBy),
    })),
    owner,
    contributes,
    members: (await namesOn(db, locals.user, trip.id)).map(({ name, kind }) => ({ name, kind })),
    photos: shots.map(({ addedBy, ...photo }) => ({
      ...photo,
      editable: editable({ addedBy }),
      by: by(addedBy),
    })),
    now: now.toISOString(),
    follow: await followFor(locals.user, trip),
    legs: legs.map(drawableLeg),
    // Every leg in full, names and labels and all, only for whoever edits them
    legRows: contributes
      ? legs
      : [],
    // Where the way out starts and the way home ends when I haven't said otherwise
    homeEnds: contributes && seesHome
      ? await homeEnds(trip)
      : null,
    // Where it left from and came back to, for the dashed legs. Home only ever goes to signed-in readers
    home: seesHome
      ? await tripHome(trip, day)
      : null,
  }
}

// Whose an entry or photo is, when it isn't the trip's owner's. A name, so only for a signed-in reader, and nobody else
// gets so much as the id
async function addedBy(viewer: Viewer, trip: Pick<Trip, 'ownerId'>, rows: { addedBy: number | null }[]) {
  const ids = [
    ...new Set(rows.flatMap(row => row.addedBy !== null && row.addedBy !== trip.ownerId
      ? [row.addedBy]
      : [])),
  ]
  if (!canSeeNames(viewer) || !ids.length)
    return () => null

  const names = new Map((await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids)))
    .map(user => [user.id, user.name]))
  return (id: number | null) => id !== null && names.has(id)
    ? { name: names.get(id) ?? null }
    : null
}

async function homeEnds(trip: { ownerId: number, startDate: string, endDate: string | null }) {
  const moves = await listHomes(db, trip.ownerId)
  return {
    from: namedHome(moves, trip.startDate),
    to: namedHome(moves, trip.endDate ?? trip.startDate),
  }
}

async function tripHome(trip: { id: number, ownerId: number, startDate: string, endDate: string | null, mode: Trip['mode'] }, day: string) {
  const moves = await listHomes(db, trip.ownerId)
  return {
    tripId: trip.id,
    from: placedHome(moves, trip.startDate),
    to: trip.endDate && trip.endDate < day
      ? placedHome(moves, trip.endDate)
      : null,
    mode: trip.mode ?? undefined,
  }
}

// Editing on the page is for whoever the policy lets add to the trip, and the trip's own settings for whoever it lets
// edit those. A reader who can see it but not change it gets a 403, whatever they post. One who can't see it gets the
// same 404 as for a trip that isn't there
async function writableTrip(params: TripParams, locals: App.Locals, may: (on: typeof db, user: Viewer, trip: Trip) => Promise<boolean> = canContributeTo) {
  const trip = await visibleTrip(params, locals.user, locals.locale)
  if (!locals.user || !await may(db, locals.user, trip))
    error(403, createT(locals.locale)('errors.forbidden'))
  return { trip, user: locals.user }
}

// An entry or photo of this trip that the actor may change. Someone else's on it reads the same as one that isn't there
async function changeable<Row extends { addedBy: number | null }>(trip: Trip, user: Viewer, row: Row | undefined) {
  return row && (await canEditAdditions(db, user, trip))(row)
    ? row
    : undefined
}

async function ownEntry(trip: Trip, user: Viewer, id: number) {
  return changeable(trip, user, (await db.select().from(journalEntries).where(and(eq(journalEntries.id, id), eq(journalEntries.tripId, trip.id))))[0])
}

async function ownPhoto(trip: Trip, user: Viewer, id: number) {
  return changeable(trip, user, (await db.select().from(photos).where(and(eq(photos.id, id), eq(photos.tripId, trip.id))))[0])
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

// A failed entry save hands back the photos that were ticked along with the rest of what was typed
function withPicks<Data extends Record<string, unknown>>(failure: ActionFailure<Data>, form: FormData) {
  return fail(failure.status, {
    ...failure.data,
    photoIds: pickedPhotos(form),
  })
}

export const actions: Actions = {
  // A save replaces every field, so what the page doesn't edit goes back as it is
  saveTrip: async ({ request, params, locals }) => {
    const { trip, user } = await writableTrip(params, locals, canEditTrip)
    const values = fields(await request.formData(), TRIP_EDITS)
    const saved = await attempt(locals.locale, 'trip', values, () => updateTripCommand(db, user, trip.id, {
      ...values,
      ink: trip.ink,
      stamp: trip.stamp,
    }))
    if (!saved.ok)
      return saved.failure
    return { scope: 'trip', saved: true }
  },
  addEntry: async ({ request, params, locals }) => {
    const { trip, user } = await writableTrip(params, locals)
    const form = await request.formData()
    const values = fields(form, ENTRY_EDITS)
    const added = await attempt(locals.locale, 'newEntry', values, () => addJournalEntryCommand(db, user, trip.id, values))
    if (!added.ok)
      return withPicks(added.failure, form)

    const picked = pickedPhotos(form)
    if (picked && added.result)
      await assignEntryPhotos(db, user, trip.id, added.result.id, picked)
    return { scope: 'newEntry', saved: true }
  },
  updateEntry: async ({ request, params, locals }) => {
    const { trip, user } = await writableTrip(params, locals)
    const form = await request.formData()
    const entry = await ownEntry(trip, user, Number(form.get('id')))
    const scope = `entry-${form.get('id')}`
    if (!entry) {
      return fail(404, {
        scope,
        error: createT(locals.locale)('errors.entryNotFound'),
      })
    }

    const values = fields(form, ENTRY_EDITS)
    const updated = await attempt(locals.locale, scope, values, () => updateJournalEntry(db, user, entry.id, values))
    if (!updated.ok)
      return withPicks(updated.failure, form)

    const picked = pickedPhotos(form)
    if (picked)
      await assignEntryPhotos(db, user, trip.id, entry.id, picked)
    return { scope, saved: true }
  },
  deleteEntry: async ({ request, params, locals }) => {
    const { trip, user } = await writableTrip(params, locals)
    const form = await request.formData()
    const entry = await ownEntry(trip, user, Number(form.get('id')))
    if (entry)
      await deleteJournalEntry(db, user, entry.id)
  },
  addStop: async ({ request, params, locals }) => {
    const { trip, user } = await writableTrip(params, locals)
    const values = fields(await request.formData(), STOP_FIELDS)
    const added = await attempt(locals.locale, 'newStop', values, () => addStopCommand(db, user, trip.id, values))
    if (!added.ok)
      return added.failure
    return { scope: 'newStop', saved: true, geocodeFailed: added.result.geocodeFailed }
  },
  updateStop: async ({ request, params, locals }) => {
    const { trip, user } = await writableTrip(params, locals)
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
    const updated = await attempt(locals.locale, scope, values, () => updateStopCommand(db, user, id, values))
    if (!updated.ok)
      return updated.failure
    return { scope, saved: true, geocodeFailed: updated.result.geocodeFailed }
  },
  moveStop: async ({ request, params, locals }) => {
    const { trip, user } = await writableTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    const direction = form.get('direction')
    if (await stopInTrip(db, id, trip.id) && (direction === 'up' || direction === 'down'))
      await moveStop(db, user, id, direction)
  },
  deleteStop: async ({ request, params, locals }) => {
    const { trip, user } = await writableTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    if (await stopInTrip(db, id, trip.id))
      await deleteStop(db, user, id)
  },
  // A stretch of travel as the route ladder left it, the places in order and a leg between each pair
  setStretch: async ({ request, params, locals }) => {
    const { trip, user } = await writableTrip(params, locals)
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
      ...fields(form, ['segment', 'stopId', 'dayTripId'] as const),
      ...ladder,
    }
    const saved = await attempt(locals.locale, scope, {}, () => setStretchCommand(db, user, trip.id, input))
    if (!saved.ok)
      return saved.failure
    return { scope, saved: true }
  },
  // Only who can see the photo changes. updatePhoto sets every field, so the caption, stop and entry go back as they were
  photoVisibility: async ({ request, params, locals }) => {
    const { trip, user } = await writableTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    const scope = `photo-${form.get('id')}`
    const photo = await ownPhoto(trip, user, id)
    if (!photo) {
      return fail(404, {
        scope,
        error: createT(locals.locale)('errors.photoNotFound'),
      })
    }

    const values = fields(form, ['visibility'] as const)
    const updated = await attempt(locals.locale, scope, values, () => updatePhoto(db, user, photo.id, {
      caption: photo.caption,
      stopId: photo.stopId,
      entryId: photo.entryId,
      visibility: values.visibility,
    }))
    if (!updated.ok)
      return updated.failure
    return { scope, saved: true }
  },
  // Everything written on the back of a print in the viewer at once: caption, stop, entry, who sees it, and what the
  // camera said when the form showed that too
  updatePhoto: async ({ request, params, locals }) => {
    const { trip, user } = await writableTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    const scope = `photo-${form.get('id')}`
    if (!await ownPhoto(trip, user, id)) {
      return fail(404, {
        scope,
        error: createT(locals.locale)('errors.photoNotFound'),
      })
    }

    const values = fields(form, [
      ...PHOTO_FIELDS,
      ...PHOTO_DETAIL_FIELDS,
    ])
    const details = form.has('clear')
      ? values
      : undefined
    const updated = await attempt(locals.locale, scope, values, () => updatePhoto(db, user, id, values, details))
    if (!updated.ok)
      return updated.failure
    return { scope, saved: true }
  },
  // Photos dropped straight onto the page, onto a stop and an entry when the form says which
  addPhotos: async ({ request, params, locals }) => {
    const { trip, user } = await writableTrip(params, locals)
    const t = createT(locals.locale)
    const form = await request.formData()
    const files = form.getAll('photos').filter((file): file is File => file instanceof File && file.size > 0)
    if (!files.length) {
      return fail(400, {
        scope: 'newPhotos',
        error: t('errors.photosRequired'),
        metadata: String(form.get('metadata') ?? ''),
      })
    }

    const uploaded = await addPhotosCommand(db, user, storage, trip.id, files, {
      stopId: String(form.get('stopId') ?? ''),
      entryId: String(form.get('entryId') ?? ''),
      visibility: String(form.get('visibility') ?? ''),
      metadata: String(form.get('metadata') ?? ''),
    }, { before: placement(form).before })
    if (!uploaded)
      error(404, t('errors.tripNotFound'))

    const { added, failures } = uploaded
    return {
      scope: 'newPhotos',
      metadata: String(form.get('metadata') ?? ''),
      added,
      failures: failures.map(({ name, key }) => ({
        name,
        error: t(key),
      })),
    }
  },
  // A print dragged to another spot on the wall, maybe onto another entry's run or an entry's card
  placePhotos: async ({ request, params, locals }) => {
    const { trip, user } = await writableTrip(params, locals)
    const form = await request.formData()
    const ids = form.getAll('id').map(Number)
    const scope = `photo-${ids[0]}`
    const placed = await attempt(locals.locale, scope, {}, () => placePhotos(db, user, trip.id, ids, placement(form)))
    if (!placed.ok)
      return placed.failure
    return placed.result
      ? { scope, placed: true }
      : fail(404, {
          scope,
          error: createT(locals.locale)('errors.photoNotFound'),
        })
  },
  deletePhoto: async ({ request, params, locals }) => {
    const { trip, user } = await writableTrip(params, locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    if (!await ownPhoto(trip, user, id) || !await deletePhoto(db, user, storage, id)) {
      return fail(404, {
        scope: `photo-${form.get('id')}`,
        error: createT(locals.locale)('errors.photoNotFound'),
      })
    }
    return { scope: `photo-${form.get('id')}`, deleted: true }
  },
  follow: async ({ params, locals }) => {
    const user = signedIn(locals)
    const trip = await visibleTrip(params, user, locals.locale)
    if (!await canEditTrip(db, user, trip))
      await follow(db, user.id, trip.id)
  },
  unfollow: async ({ params, locals }) => {
    const user = signedIn(locals)
    const trip = await visibleTrip(params, user, locals.locale)
    await unfollow(db, user.id, trip.id)
  },
}
