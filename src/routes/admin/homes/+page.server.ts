import type { Locale } from '#lib/i18n/index.ts'
import type { Actions, PageServerLoad } from './$types'
import { fail } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { today } from '#lib/itinerary.ts'
import { createHomeCommand, updateHomeCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { attempt, fields } from '#lib/server/form.ts'
import { deleteHome, homeOn, listHomes } from '#lib/server/homes.ts'

const HOME_FIELDS = [
  'name',
  'country',
  'lat',
  'lng',
  'since',
] as const

export const load: PageServerLoad = () => {
  return {
    homes: listHomes(db),
    currentId: homeOn(db, today())?.id ?? null,
  }
}

function notFound(locale: Locale, scope: string) {
  return fail(404, {
    scope,
    error: createT(locale)('errors.homeNotFound'),
  })
}

export const actions: Actions = {
  create: async ({ request, locals }) => {
    const values = fields(await request.formData(), HOME_FIELDS)
    const created = await attempt(locals.locale, 'newHome', values, () => createHomeCommand(db, values))
    if (!created.ok)
      return created.failure

    return { scope: 'newHome', saved: true, geocodeFailed: created.result.geocodeFailed }
  },
  update: async ({ request, locals }) => {
    const form = await request.formData()
    const scope = `home-${form.get('id')}`
    const values = fields(form, HOME_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updateHomeCommand(db, Number(form.get('id')), values))
    if (!updated.ok)
      return updated.failure

    return updated.result.home
      ? { scope, saved: true, geocodeFailed: updated.result.geocodeFailed }
      : notFound(locals.locale, scope)
  },
  delete: async ({ request, locals }) => {
    const form = await request.formData()
    if (!deleteHome(db, Number(form.get('id'))))
      return notFound(locals.locale, `home-${form.get('id')}`)
  },
}
