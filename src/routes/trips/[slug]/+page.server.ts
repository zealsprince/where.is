import type { PageServerLoad } from './$types'
import { error } from '@sveltejs/kit'
import { and, asc, eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { db } from '#lib/server/db/index.ts'
import { journalEntries, stops, trips } from '#lib/server/db/schema.ts'
import { renderMarkdown } from '#lib/server/markdown.ts'
import { photosForTrip } from '#lib/server/photos.ts'
import { tripVisibleTo } from '#lib/server/visibility.ts'

export const load: PageServerLoad = ({ params, locals }) => {
  const trip = db.select().from(trips).where(and(eq(trips.slug, params.slug), tripVisibleTo(locals.user))).get()
  if (!trip)
    error(404, createT(locals.locale)('errors.tripNotFound'))

  const entries = db.select({
    id: journalEntries.id,
    date: journalEntries.date,
    title: journalEntries.title,
    body: journalEntries.body,
    stopName: stops.name,
  })
    .from(journalEntries)
    .leftJoin(stops, eq(stops.id, journalEntries.stopId))
    .where(eq(journalEntries.tripId, trip.id))
    .orderBy(asc(journalEntries.date), asc(journalEntries.id))
    .all()

  return {
    trip,
    stops: db.select().from(stops).where(eq(stops.tripId, trip.id)).orderBy(asc(stops.position)).all(),
    entries: entries.map(({ body, ...entry }) => ({
      ...entry,
      html: renderMarkdown(body),
    })),
    photos: photosForTrip(db, trip.id),
  }
}
