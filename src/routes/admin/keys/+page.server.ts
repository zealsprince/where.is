import type { Actions, PageServerLoad } from './$types'
import { fail } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { createApiKey, listApiKeys, revokeApiKey } from '#lib/server/auth/apikeys.ts'
import { admin } from '#lib/server/auth/guard.ts'
import { db } from '#lib/server/db/index.ts'

export const load: PageServerLoad = async ({ locals }) => {
  return {
    keys: await listApiKeys(db, admin(locals).id),
  }
}

export const actions: Actions = {
  create: async ({ request, locals }) => {
    const t = createT(locals.locale)
    const user = admin(locals)

    const form = await request.formData()
    const name = String(form.get('name') ?? '').trim()
    if (!name) {
      return fail(400, {
        name,
        error: t('errors.nameRequired'),
      })
    }

    const { key } = await createApiKey(db, user.id, name)
    return { key }
  },
  revoke: async ({ request, locals }) => {
    const user = admin(locals)

    const form = await request.formData()
    await revokeApiKey(db, user, Number(form.get('id')))
  },
}
