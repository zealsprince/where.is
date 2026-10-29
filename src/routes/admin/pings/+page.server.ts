import type { Actions, PageServerLoad } from './$types'
import { fail } from '@sveltejs/kit'
import { desc } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { createPingCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { trips } from '#lib/server/db/schema.ts'
import { attempt, fields } from '#lib/server/form.ts'
import { deletePing, listPings, localInput, updatePing } from '#lib/server/pings.ts'

const PING_FIELDS = [
  'place',
  'country',
  'lat',
  'lng',
  'note',
  'pingedAt',
  'tripId',
  'visibility',
] as const

export const load: PageServerLoad = () => {
  return {
    pings: listPings(db).map(ping => ({
      ...ping,
      pingedAt: localInput(ping.pingedAt),
    })),
    trips: db.select({ id: trips.id, title: trips.title }).from(trips).orderBy(desc(trips.startDate)).all(),
    now: localInput(new Date().toISOString()),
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
