import type { Actions, PageServerLoad } from './$types'
import { error, fail } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { createApiKey, listApiKeys, revokeApiKey } from '#lib/server/auth/apikeys.ts'
import { db } from '#lib/server/db/index.ts'

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.user)
    error(404, createT(locals.locale)('errors.notFound'))

  return {
    keys: await listApiKeys(db, locals.user.id),
  }
}

export const actions: Actions = {
  create: async ({ request, locals }) => {
    const t = createT(locals.locale)
    if (!locals.user)
      error(404, t('errors.notFound'))

    const form = await request.formData()
    const name = String(form.get('name') ?? '').trim()
    if (!name) {
      return fail(400, {
        name,
        error: t('errors.nameRequired'),
      })
    }

    const { key } = await createApiKey(db, locals.user.id, name)
    return { key }
  },
  revoke: async ({ request, locals }) => {
    if (!locals.user)
      error(404, createT(locals.locale)('errors.notFound'))

    const form = await request.formData()
    await revokeApiKey(db, Number(form.get('id')), locals.user.id)
  },
}
