import type { Actions, PageServerLoad } from './$types'
import { today } from '#lib/itinerary.ts'
import { admin } from '#lib/server/auth/guard.ts'
import { createHomeCommand, updateHomeCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { attempt, fields, notFound } from '#lib/server/form.ts'
import { deleteHome, homeOn, listHomes } from '#lib/server/homes.ts'

const HOME_FIELDS = [
  'name',
  'country',
  'lat',
  'lng',
  'since',
] as const

export const load: PageServerLoad = async ({ locals }) => {
  const user = admin(locals)

  return {
    homes: await listHomes(db, user.id),
    currentId: (await homeOn(db, user.id, today()))?.id ?? null,
  }
}

export const actions: Actions = {
  create: async ({ request, locals }) => {
    const values = fields(await request.formData(), HOME_FIELDS)
    const created = await attempt(locals.locale, 'newHome', values, () => createHomeCommand(db, admin(locals), values))
    if (!created.ok)
      return created.failure

    return { scope: 'newHome', saved: true, geocodeFailed: created.result.geocodeFailed }
  },
  update: async ({ request, locals }) => {
    const form = await request.formData()
    const scope = `home-${form.get('id')}`
    const values = fields(form, HOME_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updateHomeCommand(db, admin(locals), Number(form.get('id')), values))
    if (!updated.ok)
      return updated.failure

    return updated.result.home
      ? { scope, saved: true, geocodeFailed: updated.result.geocodeFailed }
      : notFound(locals.locale, scope, 'errors.homeNotFound')
  },
  delete: async ({ request, locals }) => {
    const form = await request.formData()
    if (!await deleteHome(db, admin(locals), Number(form.get('id'))))
      return notFound(locals.locale, `home-${form.get('id')}`, 'errors.homeNotFound')
  },
}
