import type { Actions, PageServerLoad } from './$types'
import { fail } from '@sveltejs/kit'
import { desc } from 'drizzle-orm'
import { createT, DEFAULT_LOCALE } from '#lib/i18n/index.ts'
import { approveRequest, denyRequest, forgetRequest } from '#lib/server/auth/requests.ts'
import { db } from '#lib/server/db/index.ts'
import { accessRequests } from '#lib/server/db/schema.ts'
import { sendLoginLink } from '#lib/server/email.ts'

export const load: PageServerLoad = async () => {
  const all = await db.select().from(accessRequests).orderBy(desc(accessRequests.createdAt))
  return {
    pending: all.filter(request => request.status === 'pending'),
    approved: all.filter(request => request.status === 'approved'),
    denied: all.filter(request => request.status === 'denied'),
    now: new Date().toISOString(),
  }
}

export const actions: Actions = {
  approve: async ({ request, locals }) => {
    const t = createT(locals.locale)
    const form = await request.formData()
    const user = await approveRequest(db, Number(form.get('id')))
    if (!user) {
      return fail(404, {
        error: t('errors.requestNotFound'),
      })
    }

    const { error } = await sendLoginLink(db, user.email, user.locale ?? DEFAULT_LOCALE, true)
    if (error) {
      return fail(502, {
        error: t('errors.emailFailed', { email: user.email, error: error.message }),
      })
    }
    return { approved: user.email }
  },
  deny: async ({ request }) => {
    const form = await request.formData()
    await denyRequest(db, Number(form.get('id')))
  },
  forget: async ({ request }) => {
    const form = await request.formData()
    await forgetRequest(db, Number(form.get('id')))
  },
}
