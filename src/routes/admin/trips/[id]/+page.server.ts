import type { Locale } from '#lib/i18n/index.ts'
import type { Actions, PageServerLoad } from './$types'
import { resolve } from '$app/paths'
import { error, fail, redirect } from '@sveltejs/kit'
import { asc, eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { db } from '#lib/server/db/index.ts'
import { journalEntries, stops, trips } from '#lib/server/db/schema.ts'
import { attempt, fields } from '#lib/server/form.ts'
import { geocode } from '#lib/server/geocode.ts'
import {
  addJournalEntry,
  addStop,
  deleteJournalEntry,
  deleteStop,
  deleteTrip,
  moveStop,
  updateJournalEntry,
  updateStop,
  updateTrip,
} from '#lib/server/trips.ts'

const TRIP_FIELDS = [
  'title',
  'slug',
  'summary',
  'startDate',
  'endDate',
  'visibility',
] as const
const STOP_FIELDS = [
  'name',
  'country',
  'lat',
  'lng',
  'arriveOn',
  'departOn',
  'note',
] as const
const ENTRY_FIELDS = ['date', 'title', 'stopId', 'body'] as const

function tripId(params: { id: string }, locale: Locale) {
  const id = Number(params.id)
  const trip = Number.isInteger(id)
    ? db.select({ id: trips.id }).from(trips).where(eq(trips.id, id)).get()
    : undefined
  if (!trip)
    error(404, createT(locale)('errors.tripNotFound'))
  return trip.id
}

function notFound(locale: Locale, scope: string, key: 'errors.stopNotFound' | 'errors.entryNotFound') {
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
  }
}

export const actions: Actions = {
  saveTrip: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
    const values = fields(await request.formData(), TRIP_FIELDS)
    const saved = attempt(locals.locale, 'trip', values, () => updateTrip(db, id, values))
    return saved.ok
      ? { scope: 'trip', saved: true }
      : saved.failure
  },
  deleteTrip: ({ params, locals }) => {
    deleteTrip(db, tripId(params, locals.locale))
    redirect(303, resolve('/admin/trips'))
  },
  addStop: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
    const values = fields(await request.formData(), STOP_FIELDS)

    let geocodeFailed = false
    if (values.name.trim() && !values.lat.trim() && !values.lng.trim()) {
      const place = await geocode([values.name, values.country].map(part => part.trim()).filter(Boolean).join(', '))
      if (place) {
        values.lat = String(place.lat)
        values.lng = String(place.lng)
        if (!values.country.trim())
          values.country = place.country ?? ''
      }
      else {
        geocodeFailed = true
      }
    }

    const added = attempt(locals.locale, 'newStop', values, () => addStop(db, id, values))
    return added.ok
      ? { scope: 'newStop', saved: true, geocodeFailed }
      : added.failure
  },
  updateStop: async ({ request, params, locals }) => {
    tripId(params, locals.locale)
    const form = await request.formData()
    const scope = `stop-${form.get('id')}`
    const values = fields(form, STOP_FIELDS)
    const updated = attempt(locals.locale, scope, values, () => updateStop(db, Number(form.get('id')), values))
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
  addEntry: async ({ request, params, locals }) => {
    const id = tripId(params, locals.locale)
    const values = fields(await request.formData(), ENTRY_FIELDS)
    const added = attempt(locals.locale, 'newEntry', values, () => addJournalEntry(db, id, values))
    return added.ok
      ? { scope: 'newEntry', saved: true }
      : added.failure
  },
  updateEntry: async ({ request, params, locals }) => {
    tripId(params, locals.locale)
    const form = await request.formData()
    const scope = `entry-${form.get('id')}`
    const values = fields(form, ENTRY_FIELDS)
    const updated = attempt(locals.locale, scope, values, () => updateJournalEntry(db, Number(form.get('id')), values))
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
}
