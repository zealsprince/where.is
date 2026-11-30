import type { Actions, PageServerLoad } from './$types'
import { fail } from '@sveltejs/kit'
import { desc } from 'drizzle-orm'
import { localInput } from '#lib/datetime.ts'
import { createT } from '#lib/i18n/index.ts'
import { today, tripPhase } from '#lib/itinerary.ts'
import { createPingCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { stops, trips } from '#lib/server/db/schema.ts'
import { attempt, fields } from '#lib/server/form.ts'
import { deletePing, listPings, updatePing } from '#lib/server/pings.ts'

const PING_FIELDS = [
  'place',
  'country',
  'lat',
  'lng',
  'note',
  'pingedAt',
  'utcOffset',
  'tripId',
  'visibility',
] as const

export const load: PageServerLoad = () => {
  const all = db.select({
    id: trips.id,
    title: trips.title,
    startDate: trips.startDate,
    endDate: trips.endDate,
  }).from(trips).orderBy(desc(trips.startDate)).all()
  const dated = db.select({ tripId: stops.tripId, arriveOn: stops.arriveOn, departOn: stops.departOn }).from(stops).all()
  const day = today()

  return {
    // The server's wall clock covers the first paint, then the page swaps in the browser's from pingedAtIso
    pings: listPings(db).map(ping => ({
      ...ping,
      pingedAt: localInput(ping.pingedAt),
      pingedAtIso: ping.pingedAt,
    })),
    trips: all.map(({ id, title }) => ({ id, title })),
    // A check-in during a trip belongs to it, so the new form starts on that trip
    underway: all.find(trip => tripPhase(trip, day, dated.filter(stop => stop.tripId === trip.id)) === 'now')?.id ?? null,
  }
}

export const actions: Actions = {
  create: async ({ request, locals }) => {
    const values = fields(await request.formData(), PING_FIELDS)
    const created = await attempt(locals.locale, 'newPing', values, () => createPingCommand(db, values))
    if (!created.ok)
      return created.failure
    return { scope: 'newPing', saved: true }
  },
  update: async ({ request, locals }) => {
    const form = await request.formData()
    const scope = `ping-${form.get('id')}`
    const values = fields(form, PING_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updatePing(db, Number(form.get('id')), values))
    if (!updated.ok)
      return updated.failure
    return updated.result
      ? { scope, saved: true }
      : fail(404, {
          scope,
          error: createT(locals.locale)('errors.pingNotFound'),
        })
  },
  delete: async ({ request, locals }) => {
    const form = await request.formData()
    if (!deletePing(db, Number(form.get('id')))) {
      return fail(404, {
        scope: `ping-${form.get('id')}`,
        error: createT(locals.locale)('errors.pingNotFound'),
      })
    }
  },
}
